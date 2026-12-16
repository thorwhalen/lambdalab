/**
 * One quiet line that says where progress is kept, shown next to the progress itself.
 *
 * It is also where a browser's progress is offered to the account after a sign-in. That is
 * asked, never done silently: a shared computer may hold somebody else's progress.
 */
import { useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { keeper } from '../core/progress';
import type { Kept } from '../core/progress-keeper';

/** The platform's sign-in page, which comes back to the address on screen afterwards. */
const signInHref = () =>
  `/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`;

const ACTION = 'cursor-pointer text-ink-200 underline underline-offset-4 transition hover:text-white';

function Choice({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="min-h-11 cursor-pointer rounded-lg border border-ink-600 bg-ink-800 px-4 text-sm font-medium text-ink-200
        transition hover:bg-ink-700 active:bg-ink-600 disabled:cursor-wait disabled:opacity-60"
    >
      {children}
    </button>
  );
}

/** "Progress was kept in this browser. Add it to your account?" */
function HandOver() {
  const [state, setState] = useState<'asking' | 'adding' | 'failed'>('asking');
  const add = async () => {
    setState('adding');
    // On success the offer is gone, and this component with it.
    if (!(await keeper.addToAccount())) setState('failed');
  };
  return (
    <>
      <p className="text-ink-200">Progress was kept in this browser. Add it to your account?</p>
      {state === 'failed' && <p className="mt-1">It could not be added. It is still in this browser.</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Choice onClick={() => void add()} disabled={state === 'adding'}>
          {state === 'adding' ? 'Adding…' : state === 'failed' ? 'Try again' : 'Add it'}
        </Choice>
        <Choice onClick={keeper.notNow} disabled={state === 'adding'}>
          Not now
        </Choice>
      </div>
    </>
  );
}

/** "Sign out", always there for a signed-in person: the computer may be shared. */
function SignOut() {
  const [state, setState] = useState<'idle' | 'leaving' | 'unsaved' | 'failed'>('idle');
  const leave = async (force: boolean) => {
    setState('leaving');
    const result = await keeper.signOut({ force });
    setState(result === 'done' ? 'idle' : result);
  };
  return (
    <>
      {state === 'unsaved' && 'Some progress may not be saved yet, and signing out would lose it. '}
      {state === 'failed' && 'You are still signed in: that did not work. '}
      <button type="button" className={`${ACTION} disabled:cursor-wait disabled:opacity-60`} disabled={state === 'leaving'} onClick={() => void leave(state === 'unsaved')}>
        {state === 'leaving' ? 'Signing out…' : state === 'unsaved' ? 'Sign out anyway' : state === 'failed' ? 'Try again' : 'Sign out'}
      </button>
    </>
  );
}

function SignIn() {
  return (
    <a
      href={signInHref()}
      // The address may have changed since this line was drawn.
      onClick={(e: MouseEvent<HTMLAnchorElement>) => (e.currentTarget.href = signInHref())}
      className={ACTION}
    >
      Sign in
    </a>
  );
}

/** What somebody must be told, or asked; `null`: nothing. */
function matterOf(kept: Kept): ReactNode {
  const { where, unsaved, signedOut, outdated, damaged, offer, canSignIn } = kept;
  if (outdated) {
    return (
      <>
        Your progress was saved by a newer version of this page.{' '}
        <button type="button" className={ACTION} onClick={() => window.location.reload()}>
          Reload
        </button>
      </>
    );
  }
  if (signedOut && where === 'device') {
    return (
      <>
        You were signed out. Your last change was not saved. <SignIn />
      </>
    );
  }
  if (damaged) {
    return (
      <>
        The progress kept in this browser is damaged and cannot be read. What you do now will be gone when you
        close the page.{canSignIn && <> <SignIn /> to keep new progress in an account.</>}
      </>
    );
  }
  if (unsaved && where === 'device') {
    return 'This browser is not keeping your progress: it will be gone when you close the page.';
  }
  if (unsaved) {
    return (
      <>
        {where === null
          ? 'Your progress could not be read just now. It is not lost.'
          : 'Your progress could not be read or saved just now.'}{' '}
        Keep this page open, or{' '}
        <button type="button" className={ACTION} onClick={() => void keeper.refresh()}>
          try again
        </button>
        .
      </>
    );
  }
  return offer ? <HandOver /> : null;
}

/** Where progress is kept, when all is well. */
function placeOf({ where, saving, canSignIn }: Kept): ReactNode {
  if (where === null) return 'Your progress is still on its way.';
  if (where === 'account') return saving ? 'Saving to your account…' : 'Saved to your account';
  return (
    <>
      Your progress is kept in this browser only.{canSignIn && <> Have an account? <SignIn /></>}
    </>
  );
}

/** Where progress is kept, as the keeper last said. */
export const useKept = (): Kept => useSyncExternalStore(keeper.subscribe, keeper.get);

export function ProgressNotice({ className = '' }: { className?: string }) {
  const kept = useKept();
  const matter = matterOf(kept);
  return (
    <div className={`text-sm leading-relaxed text-ink-400 ${className}`}>
      {/* Read aloud when it appears. The line below is not: it changes with every save. */}
      <div role="status">{matter}</div>
      {!matter && placeOf(kept)}
      {kept.where === 'account' && (
        // Under a matter it is a line of its own.
        <span className={matter ? 'mt-2 block' : undefined}>
          {!matter && ' · '}
          <SignOut />
        </span>
      )}
    </div>
  );
}
