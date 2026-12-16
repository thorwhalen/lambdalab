import { deviceDocKey } from 'enlace-store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePlatform, fakeStorage } from './fake-platform';
import { APP, DOC_KEY, OLD_KEY } from './progress-doc';
import { createProgressKeeper, type LessonsChange } from './progress-keeper';

const PLACE = deviceDocKey(APP, DOC_KEY);
const solved = (best: number) => ({ best, attempts: 1, solvedAt: 1 });
const lesson = (levelReached: number, ids: string[] = []) => ({
  levelReached,
  solved: Object.fromEntries(ids.map((id) => [id, solved(5)])),
  seen: [],
});
/** Solve one puzzle of the lesson "venn". */
const solve =
  (id: string): LessonsChange =>
  (lessons) => {
    const venn = lessons.venn ?? lesson(1);
    return { ...lessons, venn: { ...venn, solved: { ...venn.solved, [id]: solved(5) } } };
  };
const solvedIn = (value: unknown) =>
  Object.keys((value as { lessons: Record<string, { solved: object }> } | undefined)?.lessons.venn?.solved ?? {});

function page(setup: { user?: string | null; storage?: ReturnType<typeof fakeStorage>; platform?: ReturnType<typeof fakePlatform> } = {}) {
  const platform = setup.platform ?? fakePlatform();
  if (setup.user !== undefined) platform.user = setup.user;
  const storage = setup.storage ?? fakeStorage();
  const keeper = createProgressKeeper({ fetch: platform.fetch, storage, retryMs: 20 });
  return { platform, storage, keeper, onDevice: () => JSON.parse(storage.getItem(PLACE) ?? 'null')?.value };
}
const quiet = () => new Promise((done) => setTimeout(done, 5));

afterEach(() => vi.restoreAllMocks());

describe('a visitor', () => {
  it('keeps progress on the device, at once, and finds it again', async () => {
    const { keeper, platform, storage, onDevice } = page();
    await keeper.open();
    expect(keeper.get()).toMatchObject({ where: 'device', canSignIn: true, unsaved: false, offer: false });
    keeper.act(solve('p1'));
    expect(solvedIn(onDevice())).toEqual(['p1']); // before any await: the page may close now
    keeper.act(solve('p2'));
    await quiet();
    expect(solvedIn(onDevice())).toEqual(['p1', 'p2']);
    expect(platform.saves).toEqual([]);

    const again = page({ storage }).keeper;
    await again.open();
    expect(solvedIn(again.get())).toEqual(['p1', 'p2']);
  });

  it('with no platform behind the page, is offered no sign-in and shown no trouble', async () => {
    const html = async () => new Response('<!doctype html>', { status: 200 });
    const missing = async () => new Response('Not found', { status: 404 });
    const nothing = async () => Promise.reject(new TypeError('Failed to fetch'));
    for (const fetch of [html, missing, nothing]) {
      const keeper = createProgressKeeper({ fetch, storage: fakeStorage() });
      await keeper.open();
      keeper.act(solve('p1'));
      await quiet();
      expect(keeper.get()).toMatchObject({ where: 'device', canSignIn: false, unsaved: false });
      expect(solvedIn(keeper.get())).toEqual(['p1']);
    }
  });

  it('finds the progress of an earlier version, and a reset is not undone by it', async () => {
    const old = JSON.stringify({ state: { nickname: 'Ada', lessons: { venn: lesson(2, ['p1']) } }, version: 0 });
    const { keeper, storage } = page({ storage: fakeStorage({ [OLD_KEY]: old }) });
    await keeper.open();
    expect(solvedIn(keeper.get())).toEqual(['p1']);
    keeper.act(() => ({}));
    await quiet();
    const again = page({ storage }).keeper;
    await again.open();
    expect(again.get().lessons).toEqual({});
  });

  it('a damaged copy in the browser is not called a newer version, and is not written over', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { keeper, storage } = page({ storage: fakeStorage({ [PLACE]: '{"value":{"lessons":' }) });
    await keeper.open();
    keeper.act(solve('p1'));
    await quiet();
    expect(keeper.get()).toMatchObject({ where: 'device', damaged: true, outdated: false });
    expect(storage.getItem(PLACE)).toBe('{"value":{"lessons":');
  });

  it('in a browser that keeps nothing, goes on with what is in memory and says so', async () => {
    const storage = fakeStorage();
    storage.setItem = () => { throw new Error('QuotaExceeded'); };
    const { keeper } = page({ storage });
    await keeper.open();
    keeper.act(solve('p1'));
    expect(solvedIn(keeper.get())).toEqual(['p1']); // at once: the next rung is counted from it
    keeper.act(solve('p2'));
    await quiet();
    expect(solvedIn(keeper.get())).toEqual(['p1', 'p2']);
    expect(keeper.get()).toMatchObject({ where: 'device', unsaved: true });
  });
});

describe('a signed-in person', () => {
  it('keeps progress in the account, never on the device, by a save that outlives the page', async () => {
    const { keeper, platform, storage } = page({ user: 'ada' });
    await keeper.open();
    keeper.act(solve('p1'));
    expect(solvedIn(keeper.get())).toEqual(['p1']); // shown before it is saved
    await quiet();
    expect(solvedIn(platform.of('ada'))).toEqual(['p1']);
    expect(platform.saves.every((s) => s.keepalive)).toBe(true);
    expect(keeper.get()).toMatchObject({ where: 'account', unsaved: false });
    expect(storage.all.size).toBe(0);
  });

  it('keeps what was done before the platform answered', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    platform.put('ada', { lessons: { venn: lesson(3, ['p0']) } });
    const opening = keeper.open();
    keeper.act(solve('p1'));
    expect(solvedIn(keeper.get())).toEqual(['p1']);
    await opening;
    expect(solvedIn(platform.of('ada')).sort()).toEqual(['p0', 'p1']);
    expect(keeper.get().lessons.venn?.levelReached).toBe(3);
  });

  it('does not undo what another device saved meanwhile, and shows it', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.put('ada', { lessons: { venn: lesson(2, ['elsewhere']) }, newer: true });
    keeper.act(solve('here'));
    await quiet();
    expect(solvedIn(platform.of('ada')).sort()).toEqual(['elsewhere', 'here']);
    expect(platform.of('ada')).toMatchObject({ newer: true });
    expect(solvedIn(keeper.get()).sort()).toEqual(['elsewhere', 'here']);
  });

  it('keeps a solve on screen when the save fails, and saves it later by itself, once', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.broken = 503;
    keeper.act(solve('p1'));
    keeper.act(solve('p2'));
    await quiet();
    expect(solvedIn(keeper.get())).toEqual(['p1', 'p2']);
    expect(keeper.get().unsaved).toBe(true);
    platform.broken = null;
    await vi.waitFor(() => expect(keeper.get().unsaved).toBe(false));
    expect(solvedIn(platform.of('ada'))).toEqual(['p1', 'p2']);
    expect(platform.saves).toHaveLength(1);
  });

  it('a solve and the rung it opens leave as one save, so closing the page at once loses neither', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.silent = true;
    keeper.act(solve('p3'));
    keeper.act((lessons) => ({ ...lessons, venn: { ...lessons.venn!, levelReached: 2 } }));
    await quiet();
    expect(platform.saves).toHaveLength(1);
    expect(platform.of('ada')).toMatchObject({ lessons: { venn: { levelReached: 2, solved: { p3: { best: 5 } } } } });
  });

  it('says that a save is on its way until it is confirmed', async () => {
    const { keeper } = page({ user: 'ada' });
    await keeper.open();
    expect(keeper.get()).toMatchObject({ ready: true, saving: false });
    keeper.act(solve('p1'));
    expect(keeper.get().saving).toBe(true);
    await quiet();
    expect(keeper.get()).toMatchObject({ saving: false, unsaved: false });
  });

  it('when the platform fails from the start, nothing done is lost, and nothing is put on the device', async () => {
    const { keeper, platform, storage } = page({ user: 'ada' });
    platform.broken = 503;
    await keeper.open();
    keeper.act(solve('p1'));
    expect(keeper.get()).toMatchObject({ where: null, ready: false, unsaved: true });
    expect(solvedIn(keeper.get())).toEqual(['p1']);
    platform.broken = null;
    await vi.waitFor(() => expect(solvedIn(platform.of('ada'))).toEqual(['p1']));
    expect(storage.all.size).toBe(0);
  });

  it('is shown nothing to overwrite when a newer page saved something unreadable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { keeper, platform } = page({ user: 'ada' });
    platform.put('ada', { lessons: 'in another shape' });
    await keeper.open();
    keeper.act(solve('p1'));
    await quiet();
    expect(keeper.get()).toMatchObject({ outdated: true, damaged: false, ready: false });
    expect(platform.saves).toEqual([]);
  });
});

describe('signing in with progress on the device', () => {
  const visited = async () => {
    const p = page();
    await p.keeper.open();
    p.keeper.act(solve('p1'));
    await quiet();
    return { platform: p.platform, storage: p.storage };
  };

  it('asks first; adding it saves it to the account and clears the device', async () => {
    const { keeper, platform, storage } = page({ ...(await visited()), user: 'ada' });
    platform.put('ada', { lessons: { venn: lesson(2, ['p0']) } });
    await keeper.open();
    expect(keeper.get().offer).toBe(true);
    expect(solvedIn(keeper.get())).toEqual(['p0']);
    expect(platform.saves).toEqual([]);
    const adding = keeper.addToAccount();
    expect(keeper.get().offer).toBe(true); // the question stays until the answer is saved
    expect(await adding).toBe(true);
    expect(solvedIn(platform.of('ada')).sort()).toEqual(['p0', 'p1']);
    expect(keeper.get().offer).toBe(false);
    expect(storage.getItem(PLACE)).toBeNull();
  });

  it('"Not now" leaves the account alone, keeps the device copy, and does not ask this account again', async () => {
    const { keeper, platform, storage } = page({ ...(await visited()), user: 'ada' });
    await keeper.open();
    keeper.notNow();
    expect(keeper.get().offer).toBe(false);
    expect(platform.saves).toEqual([]);
    const again = page({ platform, storage }).keeper;
    await again.open();
    expect(again.get().offer).toBe(false);
    const other = page({ platform, storage, user: 'bob' }).keeper;
    await other.open();
    expect(other.get().offer).toBe(true);
  });

  it('old progress is offered to the first account only, not again to the next one', async () => {
    const old = JSON.stringify({ state: { nickname: 'Ada', lessons: { venn: lesson(2, ['p1']) } }, version: 0 });
    const { keeper, platform, storage } = page({ storage: fakeStorage({ [OLD_KEY]: old }), user: 'ada' });
    await keeper.open();
    expect(keeper.get().offer).toBe(true);
    expect(await keeper.addToAccount()).toBe(true);
    expect(JSON.stringify(platform.of('ada'))).not.toContain('Ada');
    const other = page({ platform, storage, user: 'bob' }).keeper;
    await other.open();
    expect(other.get()).toMatchObject({ offer: false, lessons: {} });
  });
});

describe('somebody else at the same page', () => {
  it('a refresh after another sign-in shows their progress, drops what waited, and says so', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    platform.put('bob', { lessons: { venn: lesson(2, ['bobs']) } });
    await keeper.open();
    const left = vi.fn();
    keeper.onLeave(left);
    platform.broken = 503;
    keeper.act(solve('adas'));
    await quiet();
    expect(keeper.get().unsaved).toBe(true);
    platform.broken = null;
    platform.user = 'bob';
    await keeper.refresh();
    expect(solvedIn(keeper.get())).toEqual(['bobs']);
    expect(solvedIn(platform.of('bob'))).toEqual(['bobs']);
    expect(left).toHaveBeenCalledOnce();
  });

  it('a save of the last person that never ends does not hold up the next one’s', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.silent = true;
    keeper.act(solve('adas'));
    await quiet();
    platform.silent = false;
    platform.user = 'bob';
    await keeper.refresh();
    keeper.act(solve('bobs'));
    await quiet();
    expect(solvedIn(platform.of('bob'))).toEqual(['bobs']);
    expect(keeper.get()).toMatchObject({ saving: false, unsaved: false });
  });

  it('after a sign-out the device copy is back, without the account’s progress', async () => {
    const { keeper, platform, storage } = page({ user: 'ada' });
    await keeper.open();
    keeper.act(solve('adas'));
    await quiet();
    platform.user = null;
    await keeper.refresh();
    expect(keeper.get()).toMatchObject({ where: 'device', lessons: {} });
    expect(storage.getItem(PLACE)).toBeNull();
  });

  it('signing out waits for the save on its way, then leaves nothing of theirs in the browser', async () => {
    const { keeper, platform, storage } = page({ user: 'ada' });
    await keeper.open();
    const { visit } = keeper.get();
    keeper.act(solve('p1'));
    keeper.act(solve('p2')); // waits behind the first
    expect(await keeper.signOut()).toBe('done');
    expect(solvedIn(platform.of('ada'))).toEqual(['p1', 'p2']);
    expect(keeper.get()).toMatchObject({ where: 'device', lessons: {}, unsaved: false, canSignIn: true });
    expect(keeper.get().visit).not.toBe(visit);
    expect(storage.all.size).toBe(0);
  });

  it('a sign-out that would lose progress is not done unless insisted on; one that fails says so', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.stuck = true;
    expect(await keeper.signOut()).toBe('failed');
    expect(keeper.get().where).toBe('account');
    platform.stuck = false;
    platform.broken = 503;
    keeper.act(solve('p1'));
    expect(await keeper.signOut()).toBe('unsaved');
    expect(platform.user).toBe('ada');
    expect(solvedIn(keeper.get())).toEqual(['p1']);
    expect(await keeper.signOut({ force: true })).toBe('done');
    expect(platform.user).toBeNull();
    expect(keeper.get().lessons).toEqual({});
  });

  it('a save refused because the sign-in ended is said once, until somebody signs in again', async () => {
    const { keeper, platform, storage } = page({ user: 'ada' });
    await keeper.open();
    platform.user = null;
    keeper.act(solve('p1'));
    await quiet();
    expect(keeper.get()).toMatchObject({ where: 'device', ready: true, signedOut: true, unsaved: false, lessons: {} });
    const { visit } = keeper.get();
    keeper.act(solve('p2')); // goes on as a visitor
    await keeper.refresh();
    await quiet();
    expect(solvedIn(keeper.get())).toEqual(['p2']);
    expect(keeper.get()).toMatchObject({ signedOut: true, visit }); // the page is not started over a second time
    expect(JSON.parse(storage.getItem(PLACE)!).value.lessons.venn.solved).toHaveProperty('p2');
    platform.user = 'ada';
    await keeper.refresh();
    expect(keeper.get()).toMatchObject({ where: 'account', signedOut: false, offer: true });
  });

  it('signing out on purpose, or with nothing waiting, is not announced as a loss', async () => {
    const { keeper, platform } = page({ user: 'ada' });
    await keeper.open();
    platform.broken = 503;
    keeper.act(solve('p1'));
    await quiet();
    expect(await keeper.signOut({ force: true })).toBe('done');
    expect(keeper.get().signedOut).toBe(false);
    platform.broken = null;
    platform.user = 'ada';
    await keeper.refresh();
    platform.user = null;
    await keeper.refresh();
    expect(keeper.get()).toMatchObject({ where: 'device', signedOut: false });
  });

  it('a refresh for the same person keeps everything, and is not a departure', async () => {
    const { keeper } = page({ user: 'ada' });
    await keeper.open();
    keeper.act(solve('p1'));
    const left = vi.fn();
    keeper.onLeave(left);
    await keeper.refresh();
    expect(solvedIn(keeper.get())).toEqual(['p1']);
    expect(left).not.toHaveBeenCalled();
  });
});
