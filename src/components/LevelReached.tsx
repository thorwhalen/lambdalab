/**
 * Under a solve: the next level, when the learner has reached it, and the way there. It is there
 * after every solve, not only the one that reached it: they may want one more puzzle first.
 */
import type { Level } from '../core/types';
import type { Onward } from './LessonShell';
import { Button } from './ui';

/** The lesson's own colour, as whole class names so that Tailwind finds them. */
const TONES = {
  lam: { box: 'border-lam-500/50 bg-lam-500/12', title: 'text-lam-400' },
  mach: { box: 'border-mach-500/50 bg-mach-500/12', title: 'text-mach-400' },
};

export function LevelReached({
  unlocked,
  onward,
  ladder,
  tone,
}: {
  /** The level this very solve reached, if it did. It may be behind the one on screen. */
  unlocked: number | null;
  onward: Onward | null;
  ladder: readonly Level[];
  tone: keyof typeof TONES;
}) {
  const level = onward?.level ?? unlocked;
  if (level === null) return null;
  return (
    <div role="status" className={`mt-3 rounded-xl border p-3 text-sm ${TONES[tone].box}`}>
      <b className={TONES[tone].title}>
        Level {level} {level === unlocked ? 'reached' : 'is open'}
      </b>{' '}
      — <span className="text-ink-300">{ladder[level - 1].goal}</span>
      {onward && (
        <Button className="mt-2 block" onClick={onward.go}>
          Go to level {level} →
        </Button>
      )}
    </div>
  );
}
