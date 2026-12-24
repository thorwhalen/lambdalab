/**
 * Which level a lesson shows.
 *
 * A lesson opens at the learner's frontier, the newest level they reached. From then on the level
 * is theirs to change: a solve that reaches the next level must not swap the puzzle they have just
 * solved for another one. It says that the next level is there, and they go when they want.
 *
 * `null` means not settled yet: the saved progress, which tells the frontier, is still on its way.
 */
export const levelOnScreen = (settled: number | null, reached: number, ready: boolean): number | null =>
  settled ?? (ready ? reached : null);
