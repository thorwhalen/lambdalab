/**
 * Coming back to the page. While it was out of view the learner may have signed in, signed out,
 * or gone on with the lessons on another device, so the keeper asks again who is there and what
 * they have. A browser announces a return in several ways, and which ones it uses depends on how
 * the page was left: another tab, another window, or Back to a page it had kept whole.
 */
import type { ProgressKeeper } from './progress-keeper';

/** A visitor's progress is in this browser: being quick to notice a sign-in is all there is to gain. */
const VISITOR_PAUSE_MS = 30_000;

export interface Surroundings {
  window: Pick<EventTarget, 'addEventListener'>;
  document: Pick<EventTarget, 'addEventListener'> & { readonly visibilityState: string };
  /** Milliseconds, from any start. */
  now: () => number;
}

export function refreshOnReturn(
  keeper: Pick<ProgressKeeper, 'get' | 'refresh'>,
  { window, document, now }: Surroundings = { window: globalThis, document: globalThis.document, now: () => performance.now() },
): void {
  let askedAt = now();
  const ask = () => {
    askedAt = now();
    void keeper.refresh(); // one question at a time, however many events say the same thing
  };
  const back = () => {
    if (document.visibilityState !== 'visible') return;
    if (keeper.get().where !== 'device' || now() - askedAt > VISITOR_PAUSE_MS) ask();
  };
  window.addEventListener('online', ask);
  window.addEventListener('focus', back);
  // Kept whole by the browser, the page comes back as it was left, whoever is signed in by now.
  window.addEventListener('pageshow', (event) => ((event as PageTransitionEvent).persisted ? ask() : undefined));
  document.addEventListener('visibilitychange', back);
}
