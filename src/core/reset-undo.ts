/**
 * A reset acts at once and offers one Undo that puts the progress back exactly as it was
 * (undo-toast decides how long the offer stays), instead of a "This cannot be undone" confirm:
 * it can be undone, so asking first only slows the person down. The toast may stay a long
 * time, so Undo keeps any progress made after the reset (`mergeLessons`).
 */
import { advise, getUndoOffers, offerUndo } from 'undo-toast';
import { keeper, type Undo } from './progress';

// After a sign-in or a sign-out somebody else's progress is on screen: Undo would put the
// progress removed from the first one into the second.
keeper.onLeave(() => getUndoOffers().close());

/**
 * Run a reset with one Undo. `message` is what the toast says ("Progress in “Lists” reset"). A reset
 * that did nothing (the saved progress is not on screen yet) returns `null`, and nothing is said.
 */
export function resetWithUndo(reset: () => Undo | null, message: string, after?: () => void): void {
  const putBack = reset();
  if (!putBack) return;
  after?.();
  offerUndo({
    message,
    advice: advise('delete-work'),
    undo: () => {
      putBack();
      return true;
    },
  });
}
