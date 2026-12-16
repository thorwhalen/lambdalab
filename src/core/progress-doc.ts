/**
 * The document that holds a learner's progress: its shape, how two copies become one, and how
 * progress saved by earlier versions of this page is brought into it. Pure: no network, no store.
 *
 * Every object is loose (`passthrough`): a field written by a newer page passes through an older
 * one and is saved back untouched. The nickname is NOT in here. It is shown in public on the
 * leaderboards, so it stays on the device and is never tied to an account.
 */
import { type DeviceStorage, deviceDocKey } from 'enlace-store';
import { z } from 'zod';
import type { LessonProgress, Progress, PuzzleRecord } from './types';

/** The app's name on the platform, and the document's key in its per-user store. */
export const APP = 'lambdalab';
export const DOC_KEY = 'progress';

/** Where versions before accounts kept everything, nickname included. Read, never written. */
export const OLD_KEY = 'lambdalab.progress.v1';
/** Says that the old progress was carried over, so that it is done once (see `carryOver`). */
export const CARRIED_KEY = 'lambdalab.progress.v1.carried';

export type Lessons = Progress['lessons'];
export interface ProgressDocument {
  lessons: Lessons;
}

const Puzzle = z.object({ best: z.number(), attempts: z.number(), solvedAt: z.number() }).passthrough();
const Lesson = z
  .object({
    levelReached: z.number().default(1),
    solved: z.record(Puzzle).default({}),
    seen: z.array(z.string()).default([]),
  })
  .passthrough();

/** `parse({})` is the empty document. */
export const ProgressDocument: z.ZodType<ProgressDocument, z.ZodTypeDef, unknown> = z
  .object({ lessons: z.record(Lesson).default({}) })
  .passthrough();

/**
 * Put `before` under `now`: a puzzle solved on both sides keeps the better score and the first
 * solve time, a lesson keeps its higher rung and every section seen.
 *
 * `attempts` says how to count tries: `sum` when the two sides are different tries (the Undo of
 * a reset), `max` when they may be the same ones (two copies of one document).
 */
export function mergeLessons(before: Lessons, now: Lessons, attempts: 'sum' | 'max' = 'sum'): Lessons {
  const out: Lessons = { ...before };
  for (const [id, cur] of Object.entries(now)) {
    const old = before[id];
    if (!old) {
      out[id] = cur;
      continue;
    }
    const solved: Record<string, PuzzleRecord> = { ...old.solved };
    for (const [pid, rec] of Object.entries(cur.solved)) {
      const prev = old.solved[pid];
      solved[pid] = prev
        ? {
            ...prev,
            ...rec,
            best: Math.max(prev.best, rec.best),
            attempts: attempts === 'sum' ? prev.attempts + rec.attempts : Math.max(prev.attempts, rec.attempts),
            solvedAt: Math.min(prev.solvedAt, rec.solvedAt),
          }
        : rec;
    }
    out[id] = {
      ...old,
      ...cur,
      levelReached: Math.max(old.levelReached, cur.levelReached),
      solved,
      // `now` first: merging a copy that brings nothing new must leave the order alone.
      seen: [...new Set([...cur.seen, ...old.seen])],
    };
  }
  return out;
}

const holdsSomething = (l: LessonProgress) =>
  l.levelReached > 1 || l.seen.length > 0 || Object.keys(l.solved).length > 0;

/**
 * The account's document with this browser's put into it. Nothing solved, opened or read is lost
 * on either side, and merging the same copy twice changes nothing.
 */
export function mergeProgress(account: ProgressDocument, device: ProgressDocument): ProgressDocument {
  const brought = Object.fromEntries(Object.entries(device.lessons).filter(([, l]) => holdsSomething(l)));
  return { ...device, ...account, lessons: mergeLessons(brought, account.lessons, 'max') };
}

/** The entries of `entries` that `read` can make sense of. */
function readable<T>(entries: unknown, read: (entry: unknown) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, entry] of Object.entries(entries ?? {})) {
    const value = read(entry);
    if (value !== undefined) out[id] = value;
  }
  return out;
}

/** One lesson as an earlier version saved it. A part that cannot be read is left out, not the rest with it. */
function readOldLesson(raw: unknown): LessonProgress | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const { levelReached, solved, seen } = raw as Record<string, unknown>;
  return Lesson.parse({
    ...raw,
    levelReached: z.number().catch(1).parse(levelReached),
    solved: readable(solved, (record) => Puzzle.safeParse(record).data),
    seen: Array.isArray(seen) ? seen.filter((id) => typeof id === 'string') : [],
  });
}

/** What an earlier version saved (zustand's `{state, version}` envelope), or `null`. */
export function readOld(storage: Pick<DeviceStorage, 'getItem'>): { nickname: string | null; lessons: Lessons } | null {
  try {
    const { state } = JSON.parse(storage.getItem(OLD_KEY) ?? 'null') as { state: Record<string, unknown> };
    const { nickname } = state;
    return { nickname: typeof nickname === 'string' ? nickname : null, lessons: readable(state.lessons, readOldLesson) };
  } catch {
    return null;
  }
}

/**
 * Bring progress saved by an earlier version into the document's place on this device, once.
 * The old entry is left as it is.
 *
 * Once, and said so under `CARRIED_KEY`: the device copy goes away when it is added to an
 * account, and without the mark the next visit would bring the old progress back, to be offered
 * to whoever uses the browser next.
 */
export function carryOver(storage: DeviceStorage): void {
  if (storage.getItem(CARRIED_KEY) !== null) return;
  const old = readOld(storage);
  if (!old) return;
  const place = deviceDocKey(APP, DOC_KEY);
  if (storage.getItem(place) === null && Object.keys(old.lessons).length > 0) {
    storage.setItem(place, JSON.stringify({ value: { lessons: old.lessons } }));
  }
  storage.setItem(CARRIED_KEY, '1');
}
