import { describe, expect, it } from 'vitest';
import { levelOnScreen } from './level-on-screen';

describe('levelOnScreen', () => {
  it('waits for the saved progress, then settles on the frontier', () => {
    expect(levelOnScreen(null, 1, false)).toBeNull();
    expect(levelOnScreen(null, 4, true)).toBe(4);
  });
  it('stays when a solve reaches the next level, and on a level the learner chose', () => {
    const opened = levelOnScreen(null, 1, true);
    expect(levelOnScreen(opened, 2, true)).toBe(1);
    expect(levelOnScreen(3, 7, true)).toBe(3);
  });
});
