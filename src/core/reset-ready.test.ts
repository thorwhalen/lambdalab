/** A reset and the saved progress, when the two are not level: a slow platform, a second tab. */
import { deviceDocKey } from 'enlace-store';
import { getUndoOffers } from 'undo-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePlatform, fakeStorage } from './fake-platform';
import { APP, DOC_KEY } from './progress-doc';

const PLACE = deviceDocKey(APP, DOC_KEY);
const rec = { best: 5, attempts: 1, solvedAt: 1 };
const LESSONS = { venn: { levelReached: 3, solved: { p1: rec, p2: rec }, seen: ['a'] } };
const ELSEWHERE = { ...LESSONS, lists: { levelReached: 2, solved: { q: rec }, seen: [] } };

/** The page's own store and keeper, over a platform and a browser of this test's. */
async function page(user: string | null) {
  const platform = fakePlatform();
  const storage = fakeStorage(user ? {} : { [PLACE]: JSON.stringify({ value: { lessons: LESSONS } }) });
  platform.user = user;
  if (user) platform.put(user, { lessons: LESSONS });
  vi.stubGlobal('fetch', platform.fetch);
  vi.stubGlobal('localStorage', storage);
  vi.resetModules();
  const { keeper, useProgress } = await import('./progress');
  const { resetWithUndo } = await import('./reset-undo');
  const saved = () =>
    (user ? platform.of(user) : JSON.parse(storage.getItem(PLACE)!).value) as { lessons: Record<string, unknown> };
  const eraseAll = () => resetWithUndo(() => useProgress.getState().resetAll(), 'All your progress erased');
  return { platform, storage, keeper, useProgress, resetWithUndo, saved, eraseAll };
}
const quiet = () => new Promise((done) => setTimeout(done, 10));

beforeEach(() => getUndoOffers().close());
afterEach(() => vi.unstubAllGlobals());

describe('before the saved progress is on screen', () => {
  for (const user of [null, 'ada']) {
    it(`a reset does nothing (${user ? 'signed in' : 'a visitor'}), while a solve is kept and added`, async () => {
      const { platform, keeper, useProgress, saved, eraseAll } = await page(user);
      platform.broken = 503;
      await keeper.open();
      expect(keeper.get().ready).toBe(false);
      eraseAll();
      expect(useProgress.getState().resetLesson('venn')).toBeNull();
      expect(getUndoOffers().current()).toBeFalsy();
      useProgress.getState().recordSolve('venn', 'p3', 7);
      platform.broken = null;
      await keeper.refresh();
      await quiet();
      expect(keeper.get().ready).toBe(true);
      expect(saved()).toMatchObject({ lessons: { venn: { levelReached: 3, solved: { p1: rec, p2: rec, p3: { best: 7 } } } } });
    });
  }
});

describe('Undo gives back what the reset removed, not what the screen showed', () => {
  it('a visitor: a lesson done in another tab meanwhile', async () => {
    const { keeper, storage, saved, eraseAll } = await page(null);
    await keeper.open();
    storage.setItem(PLACE, JSON.stringify({ value: { lessons: ELSEWHERE } }));
    eraseAll();
    expect(saved().lessons).toEqual({});
    await getUndoOffers().undo();
    expect(saved().lessons).toEqual(ELSEWHERE);
  });

  it('signed in: a lesson done on another device meanwhile', async () => {
    const { keeper, platform, saved, eraseAll } = await page('ada');
    await keeper.open();
    platform.put('ada', { lessons: ELSEWHERE });
    eraseAll();
    await quiet();
    expect(saved().lessons).toEqual({});
    await getUndoOffers().undo();
    await quiet();
    expect(saved().lessons).toEqual(ELSEWHERE);
  });

  it('signed in: a reset that could not be saved yet, then Undo', async () => {
    const { keeper, platform, useProgress, saved, eraseAll } = await page('ada');
    await keeper.open();
    platform.broken = 503;
    eraseAll();
    await quiet();
    expect(useProgress.getState().lessons).toEqual({});
    platform.broken = null;
    await getUndoOffers().undo();
    await keeper.refresh();
    await quiet();
    expect(saved().lessons).toEqual(LESSONS);
  });
});
