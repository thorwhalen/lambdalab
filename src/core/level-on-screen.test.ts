import { describe, expect, it } from 'vitest';
import { begin, follow, goToLevel, openAt, type Known } from './level-on-screen';

const now = (reached: number, attempts: number, loaded: boolean): Known => ({ reached, attempts, loaded });

describe('the level on screen', () => {
  it('opens at the frontier, and stays when a solve reaches the next level', () => {
    const shown = openAt(now(3, 9, true));
    expect(follow(shown, now(4, 10, true)).level).toBe(3);
    expect(follow(goToLevel(shown, 4), now(4, 10, true)).level).toBe(4);
  });

  it('moves to the frontier when the saved progress comes and nothing was done yet', () => {
    const shown = openAt(now(1, 0, false));
    expect(follow(shown, now(1, 0, false))).toBe(shown);
    expect(follow(shown, now(4, 12, true)).level).toBe(4);
  });

  it('stays, once the learner has begun, when the saved progress comes late or never', () => {
    const begun = follow(openAt(now(1, 0, false)), now(1, 1, false));
    expect(follow(begun, now(2, 3, false)).level).toBe(1);
    expect(follow(begun, now(4, 15, true)).level).toBe(1);
    const touched = begin(openAt(now(1, 0, false))); // half a machine drawn, nothing solved
    expect(follow(touched, now(4, 12, true)).level).toBe(1);
    expect(begin(touched)).toBe(touched);
    const chosen = goToLevel(openAt(now(1, 0, false)), 2);
    expect(follow(chosen, now(4, 12, true)).level).toBe(2);
  });
});
