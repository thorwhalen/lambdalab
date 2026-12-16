/**
 * One quiet line that says where progress is kept, shown next to the progress itself.
 *
 * It is also where a browser's progress is offered to the account after a sign-in. That is
 * asked, never done silently: a shared computer may hold somebody else's progress.
 */
import { useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { keeper } from '../core/progress';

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

export function ProgressNotice({ className = '' }: { className?: string }) {
  const { where, unsaved, outdated, offer, canSignIn } = useSyncExternalStore(keeper.subscribe, keeper.get);

  let said: ReactNode;
  if (outdated) {
    said = (
      <>
        Your progress was saved by a newer version of this page.{' '}
        <button type="button" className={ACTION} onClick={() => window.location.reload()}>
          Reload
        </button>
      </>
    );
  } else if (unsaved && where === 'device') {
    said = 'This browser is not keeping your progress: it will be gone when you close the page.';
  } else if (unsaved) {
    said = (
      <>
        Your progress could not be read or saved just now. Keep this page open, or{' '}
        <button type="button" className={ACTION} onClick={() => void keeper.refresh()}>
          try again
        </button>
        .
      </>
    );
  } else if (offer) {
    said = <HandOver />;
  } else if (where === 'account') {
    said = 'Saved to your account';
  } else if (where === 'device') {
    said = (
      <>
        Your progress is kept in this browser only.
        {canSignIn && (
          <>
            {' '}
            Have an account?{' '}
            <a
              href={signInHref()}
              // The address may have changed since this line was drawn.
              onClick={(e: MouseEvent<HTMLAnchorElement>) => (e.currentTarget.href = signInHref())}
              className={ACTION}
            >
              Sign in
            </a>
          </>
        )}
      </>
    );
  }

  return (
    <div role="status" className={`text-sm leading-relaxed text-ink-400 ${said ? className : ''}`}>
      {said}
      {where === 'account' && (
        // Under the two buttons of the hand-over it is a line of its own.
        <span className={offer ? 'mt-2 block' : undefined}>
          {offer ? '' : outdated || unsaved ? ' ' : ' · '}
          <SignOut />
        </span>
      )}
    </div>
  );
}
