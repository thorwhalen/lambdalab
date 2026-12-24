/**
 * Which level a lesson shows.
 *
 * A lesson opens at the learner's frontier, the newest level they reached. From then on the level
 * is theirs to change: a solve that reaches the next level must not swap the puzzle they have just
 * solved for another one. It says that the next level is there, and they go when they want.
 *
 * The saved progress, which tells the frontier, may come after the lesson is on screen, or never.
 * When it comes, the lesson moves to the frontier only if the learner has done nothing yet:
 * no solve, and no click or typing in the activities.
 */
export interface OnScreen {
  level: number;
  /** The level changes only when the learner says so. */
  settled: boolean;
  /** The attempts on record when the lesson opened: another number means the learner has begun. */
  attempts: number;
}

/** What is known of the learner's progress in the lesson, now. */
export interface Known {
  reached: number;
  attempts: number;
  /** The saved progress is here. */
  loaded: boolean;
}

export const openAt = ({ reached, attempts, loaded }: Known): OnScreen => ({ level: reached, settled: loaded, attempts });

/** The same object when nothing changes. */
export function follow(shown: OnScreen, now: Known): OnScreen {
  if (shown.settled) return shown;
  if (now.loaded) return openAt(now);
  return now.attempts === shown.attempts ? shown : { ...shown, settled: true };
}

/** The learner has begun on the level on screen: progress that comes later must not take it away. */
export const begin = (shown: OnScreen): OnScreen => (shown.settled ? shown : { ...shown, settled: true });

export const goToLevel = (shown: OnScreen, level: number): OnScreen => ({ ...shown, level, settled: true });
