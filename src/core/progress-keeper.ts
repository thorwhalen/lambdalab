/**
 * Where progress is kept: in this browser for a visitor, in the account for a signed-in person.
 *
 * `enlace-store`'s `createPersonalDoc` decides which, saves, and offers a browser's copy to an
 * account without ever merging it unasked. This module is the only one that talks to it, and the
 * traffic has one direction, so it cannot loop: an action hands `act` a change (a function
 * `lessons => lessons`), the document takes it, and `subscribe` tells the zustand store
 * (`progress.ts`) what the lessons now are.
 *
 * A change shows at once and waits here, in memory, for as long as it is not saved: before it is
 * known who is there, and after a save that failed (it is tried again). It is dropped only when
 * somebody else's progress comes on screen, since it is not theirs.
 *
 * Until the saved progress is on screen (`ready`), only changes that add to it may be made: a
 * reset would act on something the learner has not seen.
 *
 * With no platform behind the page (local development) there is nobody to ask: progress is kept
 * in the browser and no sign-in is offered.
 */
import { createPersonalDoc, csrfFromEndpoint, type DeviceStorage, type FetchLike } from 'enlace-store';
import { APP, carryOver, DOC_KEY, type Lessons, mergeProgress, ProgressDocument } from './progress-doc';

export type LessonsChange = (lessons: Lessons) => Lessons;

export interface Kept {
  lessons: Lessons;
  /** Where they are kept; `null`: not known (yet, or the platform is failing). */
  where: 'device' | 'account' | null;
  /** The saved progress is on screen and can be changed: a reset knows what it removes. */
  ready: boolean;
  /** A save to the account is on its way. */
  saving: boolean;
  /** Something could not be read or saved. It is tried again by itself. */
  unsaved: boolean;
  /** The sign-in ended under a change that was not saved yet. Said until somebody signs in again. */
  signedOut: boolean;
  /** The account's progress is from a newer version of this page: reload. */
  outdated: boolean;
  /** What this browser holds cannot be read, so nothing is written over it. */
  damaged: boolean;
  /** This browser holds progress that the signed-in account does not have: offer to add it. */
  offer: boolean;
  /** There is a platform behind the page, so signing in is possible. */
  canSignIn: boolean;
  /** Another number once another person's progress is on screen: what the last one typed must go with them. */
  visit: number;
}

export type SignedOut = 'done' | 'unsaved' | 'failed';

export interface KeeperOptions {
  fetch?: FetchLike;
  storage?: DeviceStorage;
  /** How long after a failed save it is tried again. */
  retryMs?: number;
}

/** Browsers let this much be sent by a page that is already closed. */
const KEEPALIVE_MAX_BYTES = 60_000;
/** Who is there must answer within this long, or the page goes on without. */
const WHOAMI_TIMEOUT_MS = 8_000;
/** How long a sign-out waits for a save that is on its way. */
const LAST_SAVE_TIMEOUT_MS = 5_000;

/** A `fetch` whose saves go on when the page closes under them. */
const outliving =
  (http: FetchLike): FetchLike =>
  (url, init) => {
    const small = typeof init?.body === 'string' && new TextEncoder().encode(init.body).length < KEEPALIVE_MAX_BYTES;
    return http(url, small ? { ...init, keepalive: true } : init);
  };

/**
 * Is there a platform, and is it the same person as before? `user` is compared and never shown.
 * A page served without a platform gets HTML, a 404 or nothing back: all mean "no platform".
 */
async function whoIsThere(http: FetchLike): Promise<{ platform: boolean; user?: string | null }> {
  try {
    const res = await http('/auth/whoami', { credentials: 'include', signal: AbortSignal.timeout(WHOAMI_TIMEOUT_MS) });
    const { user_id: user } = (await res.json()) as { user_id?: string | null };
    return res.ok && user !== undefined ? { platform: true, user } : { platform: false };
  } catch {
    return { platform: false };
  }
}

export function createProgressKeeper(options: KeeperOptions = {}) {
  const { storage, retryMs = 15_000 } = options;
  const http = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const csrf = csrfFromEndpoint({ fetch: http });
  const doc = createPersonalDoc({
    app: APP,
    key: DOC_KEY,
    schema: ProgressDocument,
    merge: mergeProgress,
    fetch: outliving(http),
    csrf,
    storage,
  });

  /** Changes not yet handed to the document, in order. */
  let waiting: LessonsChange[] = [];
  let sending = false;
  /** The last load or save failed. */
  let failed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let canSignIn = false;
  let asking: Promise<void> | null = null;
  let user: string | null | undefined;
  /** Counts the documents that came on screen: a change belongs to the one it was made on. */
  let shown = 0;
  let where: Kept['where'] = null;
  let visit = 0;
  let signedOut = false;
  /** The learner asked to sign out: what that drops, they know about. */
  let leaving = false;
  /** This browser's progress is being added to the account. */
  let adding = false;

  const listeners = new Set<() => void>();
  const leaveListeners = new Set<() => void>();

  function view(): Kept {
    const { value, readOnly, deviceCopy, saving } = doc.get();
    if (where !== null) visit = shown; // not before their progress is here
    return {
      lessons: waiting.reduce((lessons, change) => change(lessons), value?.lessons ?? {}),
      where,
      ready: where !== null && !readOnly,
      saving: where === 'account' && (saving || sending || waiting.length > 0),
      unsaved: failed,
      signedOut,
      outdated: readOnly && where === 'account',
      damaged: readOnly && where === 'device',
      offer: adding || deviceCopy !== undefined,
      canSignIn,
      visit,
    };
  }
  let state = view();
  function publish() {
    state = view();
    listeners.forEach((tell) => tell());
  }

  function settle(ok: boolean) {
    failed = !ok;
    clearTimeout(retry);
    // A browser that refuses to keep anything will not change its mind: no use asking again.
    if (failed && where !== 'device') retry = setTimeout(() => void refresh(), retryMs);
  }

  doc.subscribe(() => {
    const now = doc.get().where;
    if (where !== null && now !== where) {
      // Another document is coming on screen: what was still waiting was not made on it.
      shown += 1;
      if (where === 'account' && !leaving && (sending || waiting.length > 0)) signedOut = true;
      // Found out by a save: whoever is there now is already being read, so not a change to come.
      if (!asking && !leaving) user = undefined;
      waiting = [];
      sending = false; // a save still under way is the last person's
      settle(true);
      leaveListeners.forEach((tell) => tell());
    }
    where = now;
    if (where === 'account') signedOut = false;
    publish();
  });

  let sent: Promise<void> = Promise.resolve();
  /** Hand what is waiting to the document, one batch at a time. */
  function send(): Promise<void> {
    if (!sending) sent = sendBatches();
    return sent;
  }
  async function sendBatches(): Promise<void> {
    if (sending || waiting.length === 0 || where === null || doc.get().readOnly) return;
    const batch = waiting;
    const on = shown;
    waiting = [];
    const done = doc.change((d) => ({ ...d, lessons: batch.reduce((lessons, change) => change(lessons), d.lessons) }));
    // On the device it has happened already, or failed: whoever made the change reads it next.
    if (where === 'account') {
      sending = true;
      await done;
      if (on !== shown) return send(); // somebody else is here now: theirs, if any is waiting
      sending = false;
    }
    settle(doc.get().error === null);
    if (failed) waiting = [...batch, ...waiting];
    publish();
    if (!failed) await sendBatches();
  }

  async function ask(): Promise<void> {
    const answer = whoIsThere(http);
    // The first time there is nobody to compare with, so both questions are asked at once.
    const before = user;
    const reset = before !== undefined && ![before, undefined].includes((await answer).user);
    const loading = doc.load({ reset }).then(
      () => true,
      () => false,
    );
    const now = await answer;
    canSignIn = now.platform;
    user = now.user ?? (now.platform ? null : before);
    const loaded = await loading;
    settle(loaded);
    publish();
    if (where === 'account') csrf().catch(() => undefined); // ready, so that a last save is one request
    if (loaded) await send();
  }

  /** Ask who is there and read their progress again, keeping what is not saved yet. */
  function refresh(): Promise<void> {
    asking ??= ask().finally(() => {
      asking = null;
    });
    return asking;
  }

  return {
    /** Read the progress for the first time, after bringing over what earlier versions saved. */
    open(): Promise<void> {
      try {
        carryOver(storage ?? globalThis.localStorage);
      } catch {
        // Storage is blocked or full: the old entry is still there for the next visit.
      }
      return refresh();
    },
    refresh,
    /**
     * Make a change. It may run more than once, each time on the lessons as they then are. A
     * visitor's is on the device when this returns. In an account, the changes made in one go (a
     * solve, and the rung it opens) leave together, as one save.
     */
    act(change: LessonsChange): void {
      waiting = [...waiting, change];
      if (where === 'account') queueMicrotask(() => void send());
      else void send();
      publish();
    },
    /** Add this browser's progress to the account. Resolves to whether it was saved. */
    async addToAccount(): Promise<boolean> {
      adding = true;
      const added = await doc.adoptDeviceCopy();
      adding = false;
      publish();
      return added;
    },
    /** Leave it in the browser, and do not ask this account again. */
    notNow: (): void => doc.dismissDeviceCopy(),
    /**
     * Sign out, once what is on its way is saved. `unsaved`: something could not be, and signing out
     * would lose it, so nothing was done; `force` goes ahead all the same. `failed`: still signed in.
     */
    async signOut({ force = false } = {}): Promise<SignedOut> {
      await Promise.race([send(), new Promise((done) => setTimeout(done, LAST_SAVE_TIMEOUT_MS))]);
      if (!force && (sending || waiting.length > 0)) return 'unsaved';
      try {
        const res = await http('/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': await csrf({ refresh: true }) },
        });
        if (!res.ok) return 'failed';
      } catch {
        return 'failed';
      }
      user = null;
      leaving = true;
      // Signed out from here on, whatever this answers: the account's progress leaves the screen first.
      await doc.load({ reset: true }).then(
        () => settle(true),
        () => settle(false),
      );
      leaving = false;
      publish();
      return 'done';
    },
    get: (): Kept => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Called when the progress on screen stops being the one it was (a sign-in, a sign-out). */
    onLeave(listener: () => void): () => void {
      leaveListeners.add(listener);
      return () => leaveListeners.delete(listener);
    },
  };
}

export type ProgressKeeper = ReturnType<typeof createProgressKeeper>;
