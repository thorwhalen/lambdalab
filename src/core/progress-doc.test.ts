import { deviceDocKey } from 'enlace-store';
import { describe, expect, it } from 'vitest';
import { fakeStorage } from './fake-platform';
import { APP, CARRIED_KEY, carryOver, DOC_KEY, mergeProgress, OLD_KEY, ProgressDocument, readOld } from './progress-doc';

const PLACE = deviceDocKey(APP, DOC_KEY);
const solve = (best: number, attempts = 1, solvedAt = 100) => ({ best, attempts, solvedAt });
const lesson = (levelReached: number, solved = {}, seen: string[] = []) => ({ levelReached, solved, seen });
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(deepFreeze);
  return value;
};

describe('the document', () => {
  it('is empty by default, and keeps fields written by a newer page at every level', () => {
    expect(ProgressDocument.parse({})).toEqual({ lessons: {} });
    const newer = {
      streak: 3,
      lessons: { venn: { ...lesson(2, { p1: { ...solve(5), hint: true } }), note: 'x' } },
    };
    expect(ProgressDocument.parse(newer)).toEqual(newer);
  });
});

describe('merging a browser copy into the account', () => {
  const account = deepFreeze({
    theme: 'account',
    lessons: { venn: lesson(3, { p1: solve(10, 4, 200), p2: solve(3, 1, 50) }, ['b', 'a']) },
  });
  const device = deepFreeze({
    theme: 'device',
    extra: 1,
    lessons: {
      venn: lesson(2, { p1: solve(12, 2, 100), p3: solve(7) }, ['a', 'c']),
      regex: lesson(4, { r1: solve(1) }),
      untouched: lesson(1),
    },
  });
  const merged = mergeProgress(account, device);

  it('loses no solve, no rung and no section, and takes the larger count of attempts, not the sum', () => {
    expect(merged.lessons.venn).toEqual(
      lesson(3, { p1: solve(12, 4, 100), p2: solve(3, 1, 50), p3: solve(7) }, ['b', 'a', 'c']),
    );
    expect(merged.lessons.regex).toEqual(lesson(4, { r1: solve(1) }));
  });

  it('keeps the fields it does not know, and leaves out a lesson that holds nothing', () => {
    expect(merged).toMatchObject({ theme: 'account', extra: 1 });
    expect(Object.keys(merged.lessons).sort()).toEqual(['regex', 'venn']);
  });

  it('is repeatable, and changes nothing when the account has it all', () => {
    expect(mergeProgress(merged, device)).toEqual(merged);
    expect(mergeProgress(account, account)).toEqual(account);
  });
});

describe('progress saved by an earlier version', () => {
  // As that version wrote it (copied from a browser).
  const OLD =
    '{"state":{"nickname":"Ada","lessons":{"automata-regex":{"levelReached":1,"solved":{"golf-g-cat":{"best":100,"attempts":1,"solvedAt":1797354601779},"golf-g-ing":{"best":100,"attempts":1,"solvedAt":1797354601876},"golf-g-oo":{"best":100,"attempts":1,"solvedAt":1797354601945}},"seen":[]}}},"version":0}';

  it('becomes the copy on this device, without the nickname, and the old entry is left alone', () => {
    const storage = fakeStorage({ [OLD_KEY]: OLD });
    carryOver(storage);
    const { value } = JSON.parse(storage.getItem(PLACE)!) as { value: unknown };
    expect(value).toEqual({ lessons: JSON.parse(OLD).state.lessons });
    expect(Object.keys(JSON.parse(OLD).state.lessons).length).toBeGreaterThan(0);
    expect(storage.getItem(PLACE)).not.toContain('Ada');
    expect(storage.getItem(OLD_KEY)).toBe(OLD);
    expect(readOld(storage)?.nickname).toBe('Ada');
  });

  it('is carried over once: not again after the device copy has gone into an account', () => {
    const storage = fakeStorage({ [OLD_KEY]: OLD });
    carryOver(storage);
    storage.removeItem(PLACE);
    carryOver(storage);
    expect(storage.getItem(PLACE)).toBeNull();
  });

  it('never replaces what this version has already saved', () => {
    const storage = fakeStorage({ [OLD_KEY]: OLD, [PLACE]: '{"value":{"lessons":{}}}' });
    carryOver(storage);
    expect(storage.getItem(PLACE)).toBe('{"value":{"lessons":{}}}');
  });

  it('leaves alone a browser with nothing old, or with something it cannot read', () => {
    for (const old of [undefined, 'not json', '{"state":null}']) {
      const storage = fakeStorage(old === undefined ? {} : { [OLD_KEY]: old });
      const before = new Map(storage.all);
      carryOver(storage);
      expect(storage.all).toEqual(before);
    }
  });

  it('one damaged record takes nothing else with it, and the rest is carried over once', () => {
    const good = { best: 5, attempts: 1, solvedAt: 1 };
    const lessons = {
      venn: { levelReached: 3, solved: { p1: good }, seen: ['a', 7] },
      regex: { levelReached: 2, solved: { q1: { best: null, attempts: 1, solvedAt: 1 }, q2: good }, seen: [] },
      lists: { levelReached: null, solved: { r1: good } },
      broken: 5,
    };
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ state: { nickname: 'Ada', lessons }, version: 0 }) });
    expect(readOld(storage)?.nickname).toBe('Ada');
    carryOver(storage);
    expect(JSON.parse(storage.getItem(PLACE)!).value.lessons).toEqual({
      venn: { levelReached: 3, solved: { p1: good }, seen: ['a'] },
      regex: { levelReached: 2, solved: { q2: good }, seen: [] },
      lists: { levelReached: 1, solved: { r1: good }, seen: [] },
    });
    expect(storage.getItem(CARRIED_KEY)).not.toBeNull();
  });

  it('tries again next time when the browser had no room', () => {
    const storage = fakeStorage({ [OLD_KEY]: OLD });
    const full = { ...storage, setItem: () => { throw new Error('full'); } };
    expect(() => carryOver(full)).toThrow('full');
    expect(storage.getItem(CARRIED_KEY)).toBeNull();
    carryOver(storage);
    expect(storage.getItem(PLACE)).not.toBeNull();
  });
});
