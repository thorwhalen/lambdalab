/** Test help: a browser's storage and a platform with accounts, both in memory. */
import type { DeviceStorage, FetchLike } from 'enlace-store';

export function fakeStorage(entries: Record<string, string> = {}): DeviceStorage & { all: Map<string, string> } {
  const all = new Map(Object.entries(entries));
  return {
    all,
    getItem: (key) => all.get(key) ?? null,
    setItem: (key, value) => void all.set(key, value),
    removeItem: (key) => void all.delete(key),
  };
}

/** The routes the page uses: who is there, the CSRF token, and one per-user document store. */
export function fakePlatform() {
  const stores = new Map<string, { value: unknown; version: number }>();
  const platform = {
    /** Who is signed in. */
    user: null as string | null,
    /** Answer every request to the store with this status instead. */
    broken: null as number | null,
    /** Never answer a save: the page was closed under it. */
    silent: false,
    /** Refuse to sign anybody out. */
    stuck: false,
    /** Every save that reached the store, with how it was sent. */
    saves: [] as { user: string; value: unknown; keepalive: boolean }[],
    /** What an account holds, as another device would have left it. */
    put(user: string, value: unknown) {
      stores.set(user, { value, version: (stores.get(user)?.version ?? 0) + 1 });
    },
    of: (user: string) => stores.get(user)?.value,
    fetch: (async (url, init) => {
      const reply = (status: number, body: unknown, owner?: string) =>
        new Response(JSON.stringify(body), { status, headers: owner ? { 'X-Store-Owner': owner } : {} });
      const { user } = platform;
      if (url === '/auth/whoami') return reply(200, { user_id: user, email: user && `${user}@example.com` });
      if (url === '/auth/csrf') return reply(200, { csrf: 'token' });
      if (url === '/auth/logout') {
        const allowed = init?.method === 'POST' && (init.headers as Record<string, string>)['X-CSRF-Token'] === 'token';
        if (!allowed || platform.stuck) return reply(403, { detail: 'CSRF check failed' });
        platform.user = null;
        return reply(200, { ok: true });
      }
      if (platform.broken) return reply(platform.broken, { detail: 'broken' });
      if (user === null) return reply(401, { detail: 'Not authenticated' });
      const owner = `tag-of-${user}`;
      const held = stores.get(user);
      const etag = held ? `"${held.version}"` : null;
      if (init?.method !== 'PUT') {
        return held ? reply(200, { value: held.value, etag }, owner) : reply(404, { detail: 'no_key' }, owner);
      }
      const headers = init.headers as Record<string, string>;
      if (headers['X-Expect-Owner'] !== owner) return reply(409, { detail: { code: 'owner_changed' } }, owner);
      const fresh = held ? headers['If-Match'] === etag : headers['If-None-Match'] === '*';
      if (!fresh) return reply(412, { detail: { value: held?.value ?? null, etag } }, owner);
      const { value } = JSON.parse(init.body as string) as { value: unknown };
      platform.put(user, value);
      platform.saves.push({ user, value, keepalive: init.keepalive === true });
      if (platform.silent) return new Promise(() => undefined);
      return reply(200, { etag: `"${stores.get(user)!.version}"` }, owner);
    }) as FetchLike,
  };
  return platform;
}
