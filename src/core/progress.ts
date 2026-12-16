/**
 * Learner progress — the progressive-disclosure state machine.
 *
 * "What you've unlocked" is a per-lesson integer: `levelReached`. Every activity
 * and every prose section asks the same question — "is my level <= levelReached?"
 * — and shows itself only if so.
 *
 * This store is what the page reads. The lessons in it are a view of one document,
 * kept in this browser for a visitor and in the account for a signed-in person:
 * every action below hands a change to the keeper (`progress-keeper.ts`), which
 * saves it and sets `lessons` here. The nickname is different: it is shown on the
 * public leaderboards, so it stays on the device, under its own key, and is never
 * tied to an account.
 *
 * The one rule that makes this feel good rather than gatey: a rung opens as soon
 * as you have solved `toAdvance` puzzles at the current rung. You are never
 * blocked on a *specific* puzzle, only on *enough* of them. A child stuck on the
 * one puzzle they hate can still move on.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { mergeLessons, readOld } from './progress-doc';
import { createProgressKeeper, type LessonsChange } from './progress-keeper';
import type { LessonProgress, Progress, PuzzleRecord } from './types';

const NICKNAME_KEY = 'lambdalab.nickname.v1';

/** The page's one keeper. Nothing is read until `open()` (see `main.tsx`). */
export const keeper = createProgressKeeper();

/**
 * A stable empty map for "this lesson has no solves yet".
 *
 * Selectors MUST return this rather than a fresh `{}`. zustand v5 compares
 * snapshots by reference, so `useProgress((s) => s.lessons[id]?.solved ?? {})`
 * hands back a new object on every render, the store concludes the state changed,
 * and the component re-renders forever. Frozen so a caller cannot mutate the
 * shared instance and quietly poison every other lesson.
 */
export const NO_SOLVES: Readonly<Record<string, PuzzleRecord>> = Object.freeze({});

const emptyLesson = (): LessonProgress => ({
  levelReached: 1,
  solved: {},
  seen: [],
});

/** The nickname chosen in an earlier version of the page, which kept it with the progress. */
function oldNickname(): string | null {
  try {
    return readOld(localStorage)?.nickname ?? null;
  } catch {
    return null; // storage is blocked
  }
}

/** A change to one lesson, starting from what it holds at that moment. */
const inLesson =
  (id: string, change: (lesson: LessonProgress) => LessonProgress): LessonsChange =>
  (lessons) => ({ ...lessons, [id]: change(lessons[id] ?? emptyLesson()) });

export type Undo = () => void;

/**
 * Remove lessons, and note which as it happens: what is saved may hold more than the screen does
 * (another tab, another device), and the change may run again on a newer copy. So the Undo gives
 * back everything that any of its runs removed.
 */
function remove(isRemoved: (lessonId: string) => boolean): Undo | null {
  if (!keeper.get().ready) return null;
  let removed: Progress['lessons'] = {};
  keeper.act((lessons) => {
    const part = (gone: boolean) => Object.fromEntries(Object.entries(lessons).filter(([id]) => isRemoved(id) === gone));
    removed = mergeLessons(removed, part(true), 'max');
    return part(false);
  });
  return () => keeper.act((now) => mergeLessons(removed, now));
}

interface ProgressStore extends Progress {
  setNickname: (name: string) => void;
  lesson: (lessonId: string) => LessonProgress;
  /**
   * Record a solve. Returns whether this was the learner's first solve of this
   * puzzle (the caller uses it to decide whether to celebrate).
   */
  recordSolve: (lessonId: string, puzzleId: string, score: number) => boolean;
  recordAttempt: (lessonId: string, puzzleId: string) => void;
  /**
   * Count of solved puzzles at a given level, per the puzzle->level map supplied.
   * `sameAs` maps a solve key to what it is a solve OF, so two activities solving
   * the same puzzle count once (default: every key is its own puzzle).
   */
  solvedAtLevel: (
    lessonId: string,
    levelOf: (puzzleId: string) => number,
    level: number,
    sameAs?: (puzzleId: string) => string,
  ) => number;
  /** Unlock the next rung. Idempotent; never goes backwards. */
  advanceTo: (lessonId: string, level: number) => void;
  markSeen: (lessonId: string, sectionId: string) => void;
  /**
   * Forget a lesson, or all of them. Returns its Undo, which brings back what was removed and keeps
   * the progress made since; `null`, and nothing is done, until the saved progress is on screen.
   */
  resetLesson: (lessonId: string) => Undo | null;
  resetAll: () => Undo | null;
  /** Put lessons back exactly as they were. */
  restoreLessons: (lessons: Progress['lessons']) => void;
}

export const useProgress = create<ProgressStore>()(
  persist(
    (set, get) => ({
      nickname: oldNickname(),
      lessons: keeper.get().lessons,

      setNickname: (name) => set({ nickname: name.trim().slice(0, 16) || null }),

      lesson: (lessonId) => get().lessons[lessonId] ?? emptyLesson(),

      recordSolve: (lessonId, puzzleId, score) => {
        const isFirst = get().lesson(lessonId).solved[puzzleId] === undefined;
        const now = Date.now();
        keeper.act(
          inLesson(lessonId, (lesson) => {
            const prior = lesson.solved[puzzleId];
            const record = {
              ...prior,
              best: Math.max(score, prior?.best ?? 0),
              attempts: (prior?.attempts ?? 0) + 1,
              solvedAt: prior?.solvedAt ?? now,
            };
            return { ...lesson, solved: { ...lesson.solved, [puzzleId]: record } };
          }),
        );
        return isFirst;
      },

      recordAttempt: (lessonId, puzzleId) => {
        // Only *solved* puzzles are stored, so an attempt on an unsolved puzzle
        // has nowhere to go — and that is fine. We count attempts to compute the
        // first-try bonus, which only matters once you actually solve it.
        if (!get().lesson(lessonId).solved[puzzleId]) return;
        keeper.act(
          inLesson(lessonId, (lesson) => {
            const prior = lesson.solved[puzzleId];
            if (!prior) return lesson;
            const record = { ...prior, attempts: prior.attempts + 1 };
            return { ...lesson, solved: { ...lesson.solved, [puzzleId]: record } };
          }),
        );
      },

      solvedAtLevel: (lessonId, levelOf, level, sameAs = (id) => id) => {
        const lesson = get().lesson(lessonId);
        return new Set(Object.keys(lesson.solved).filter((id) => levelOf(id) === level).map(sameAs)).size;
      },

      advanceTo: (lessonId, level) => {
        if (level <= get().lesson(lessonId).levelReached) return;
        keeper.act(
          inLesson(lessonId, (lesson) => ({ ...lesson, levelReached: Math.max(level, lesson.levelReached) })),
        );
      },

      markSeen: (lessonId, sectionId) => {
        if (get().lesson(lessonId).seen.includes(sectionId)) return;
        keeper.act(
          inLesson(lessonId, (lesson) => ({ ...lesson, seen: [...new Set([...lesson.seen, sectionId])] })),
        );
      },

      resetLesson: (lessonId) => remove((id) => id === lessonId),
      resetAll: () => remove(() => true),
      restoreLessons: (lessons) => keeper.act(() => lessons),
    }),
    { name: NICKNAME_KEY, partialize: ({ nickname }) => ({ nickname }) },
  ),
);

keeper.subscribe(() => {
  const { lessons } = keeper.get();
  if (lessons !== useProgress.getState().lessons) useProgress.setState({ lessons });
});

/**
 * The advancement check, in one place so every activity behaves identically.
 * Call it after a solve; it opens the next rung when the quota is met and
 * returns the level that was newly unlocked (or null).
 */
export function checkAdvance(
  lessonId: string,
  currentLevel: number,
  toAdvance: number,
  levelOf: (puzzleId: string) => number,
  maxLevel: number,
  sameAs?: (puzzleId: string) => string,
): number | null {
  const store = useProgress.getState();
  const solved = store.solvedAtLevel(lessonId, levelOf, currentLevel, sameAs);
  const reached = store.lesson(lessonId).levelReached;
  if (solved >= toAdvance && reached === currentLevel && currentLevel < maxLevel) {
    store.advanceTo(lessonId, currentLevel + 1);
    return currentLevel + 1;
  }
  return null;
}
