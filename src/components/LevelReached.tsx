/** Said under a solve that reaches the next level: what it is about, and the way there. */
import { Button } from './ui';

/** The lesson's own colour, as whole class names so that Tailwind finds them. */
const TONES = {
  lam: { box: 'border-lam-500/50 bg-lam-500/12', title: 'text-lam-400' },
  mach: { box: 'border-mach-500/50 bg-mach-500/12', title: 'text-mach-400' },
};

export function LevelReached({
  level,
  goal,
  tone,
  onGo,
}: {
  level: number;
  goal: string;
  tone: keyof typeof TONES;
  onGo: (level: number) => void;
}) {
  return (
    <div className={`mt-3 rounded-xl border p-3 text-sm ${TONES[tone].box}`}>
      <b className={TONES[tone].title}>Level {level} reached</b> — <span className="text-ink-300">{goal}</span>
      <Button className="mt-2 block" onClick={() => onGo(level)}>
        Go to level {level} →
      </Button>
    </div>
  );
}
