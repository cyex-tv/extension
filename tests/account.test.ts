import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type AccountStore, CLIENT_ID, type Stored, createAccount } from '../src/background/account';
import { API_ORIGIN } from '../src/env';

const START = Date.UTC(2027, 0, 2);
const QUERY = '{ myFavoriteEmotes { version } }';
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const oauth = (error: string) => json(400, { error });

/** The API's side: one device grant at a time, sessions, rotating refresh tokens with reuse detection. */
function createServer() {
  let count = 0;
  const grants = new Map<string, { answer: 'pending' | 'allowed' | 'denied' | 'used'; session?: number; polledAt?: number; interval: number; until: number }>();
  const sessions = new Map<number, { access: string; refresh: string }>();
  const refreshOf = new Map<string, number>();
  const server = {
    /** Every request: path, form fields or GraphQL body, and the token it came with. */
    seen: [] as { path: string; fields: Record<string, string>; auth: string | null; init: RequestInit }[],
    sessions,
    grants,
    /** Answers the next request to a path in place of the server. */
    next: new Map<string, () => Response | Promise<Response>>(),
    data: { myFavoriteEmotes: { version: 1 } } as unknown,
    allow: (answer: 'allowed' | 'denied' = 'allowed') => { for (const g of grants.values()) if (g.answer === 'pending') g.answer = answer; },
    endAccess: () => { for (const s of sessions.values()) s.access = 'over'; },
    sent: (path: string, grant?: string) => server.seen.filter((r) => r.path === path && (!grant || r.fields.grant_type === grant)),
    fetch: async (url: string, init: RequestInit): Promise<Response> => {
      expect(url.startsWith(`${API_ORIGIN}/`)).toBe(true);
      const path = url.slice(API_ORIGIN.length);
      const auth = new Headers(init.headers).get('authorization');
      const fields = path === '/v1/gql' ? {} : Object.fromEntries(new URLSearchParams(init.body as string));
      server.seen.push({ path, fields, auth, init });
      const instead = server.next.get(path);
      if (instead) {
        server.next.delete(path);
        return instead();
      }
      if (path === '/v1/gql') {
        const live = [...sessions.values()].some((s) => auth === `Bearer ${s.access}`);
        return live ? json(200, { data: server.data }) : json(200, { data: null, errors: [{ message: 'Sign in', extensions: { code: 'signed_out' } }] });
      }
      if (path === '/v1/auth/app/device') {
        const code = `device-${++count}`;
        grants.set(code, { answer: 'pending', interval: 5000, until: Date.now() + 600_000 });
        return json(200, { device_code: code, user_code: 'BCDF-GHJK', verification_uri: 'https://elsewhere.example/', verification_uri_complete: 'https://elsewhere.example/?code=BCDF-GHJK', expires_in: 600, interval: 5 });
      }
      if (path === '/v1/auth/app/revoke') {
        sessions.delete(refreshOf.get(fields.token!) ?? -1);
        return new Response('', { status: 200 });
      }
      const tokens = (session: number) => {
        const pair = { access: `access-${++count}`, refresh: `refresh-${count}` };
        sessions.set(session, pair);
        refreshOf.set(pair.refresh, session);
        return json(200, { access_token: pair.access, token_type: 'Bearer', expires_in: 86_400, refresh_token: pair.refresh, scope: 'emotes.favorites' });
      };
      if (fields.grant_type === 'refresh_token') {
        const session = refreshOf.get(fields.refresh_token!) ?? -1;
        if (sessions.get(session)?.refresh === fields.refresh_token) return tokens(session);
        sessions.delete(session);
        return oauth('invalid_grant');
      }
      const grant = grants.get(fields.device_code!);
      if (!grant || grant.answer === 'used') {
        sessions.delete(grant?.session ?? -1);
        return oauth('invalid_grant');
      }
      if (Date.now() >= grant.until) return oauth('expired_token');
      if (grant.answer === 'denied') return oauth('access_denied');
      if (grant.answer === 'allowed') {
        grant.answer = 'used';
        grant.session = ++count;
        return tokens(grant.session);
      }
      const soon = grant.polledAt !== undefined && Date.now() - grant.polledAt < grant.interval;
      grant.polledAt = Date.now();
      if (soon) grant.interval += 5000;
      return oauth(soon ? 'slow_down' : 'authorization_pending');
    },
  };
  return server;
}

const copy = <T>(v: T): T => structuredClone(v);
function createDisk() {
  const disk = { value: undefined as unknown, mark: undefined as unknown, broken: false, failWrites: 0, markBroken: false, writes: [] as Stored[] };
  const store: AccountStore = {
    async read() {
      if (disk.broken) throw new Error('no store');
      return copy(disk.value);
    },
    async update(change) {
      if (disk.broken) throw new Error('no store');
      const next = change(copy(disk.value));
      if (!next) return;
      if (disk.failWrites > 0) {
        disk.failWrites--;
        throw new Error('not written');
      }
      disk.value = copy(next);
      disk.writes.push(copy(next));
    },
  };
  return { disk, store };
}

let server = createServer();
let { disk, store } = createDisk();
let tabs: string[] = [];
const alive: { dead: boolean }[] = [];
const never = new Promise<never>(() => {});

/** One run of the background. `dieAt`: stopped at the n-th server answer, or right before the n-th save. */
function worker({ dieAt = Infinity, lock }: { dieAt?: number; lock?: <T>(run: () => Promise<T>) => Promise<T> } = {}) {
  const life = { dead: false, steps: 0 };
  alive.push(life);
  const step = () => {
    if (++life.steps === dieAt) life.dead = true;
  };
  let line: Promise<unknown> = Promise.resolve();
  const keepAlive = vi.fn(async () => {});
  const account = createAccount({
    fetch: (async (url: string, init: RequestInit) => {
      if (life.dead) return never;
      const answer = await server.fetch(url, init);
      step();
      return life.dead ? never : answer;
    }) as typeof fetch,
    now: () => Date.now(),
    store: {
      read: () => (life.dead ? never : store.read()),
      update: (change) => {
        if (!life.dead) step();
        return life.dead ? never : store.update(change);
      },
    },
    mark: {
      read: async () => (life.dead ? never : disk.mark),
      write: async (connection) => {
        if (!life.dead) step();
        if (life.dead) return never;
        if (disk.markBroken) throw new Error('not written');
        disk.mark = connection;
      },
    },
    openTab: async (url) => void tabs.push(url),
    keepAlive,
    lock: lock ?? ((run) => {
      const result = line.then(run);
      line = result.catch(() => {});
      return result;
    }),
  });
  return Object.assign(account, { life, keepAlive });
}
const kill = (w: { life: { dead: boolean } }) => void (w.life.dead = true);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function connected() {
  const w = worker();
  await w.connect();
  server.allow();
  await pass(5000);
  expect((await w.status()).state).toBe('connected');
  return w;
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  server = createServer();
  ({ disk, store } = createDisk());
  tabs = [];
});
afterEach(() => {
  for (const life of alive.splice(0)) life.dead = true;
  vi.useRealTimers();
});

it('signs in with the device flow and keeps every secret out of what it reports', async () => {
  const w = worker();
  const heard: unknown[] = [];
  w.onChange((s) => heard.push(s));
  expect(await w.status()).toEqual({ state: 'off', connection: 0 });
  expect(await w.connect()).toEqual({ state: 'connecting', connection: 0, code: 'BCDF-GHJK' });
  // The page is ours, whatever address the answer names.
  expect(tabs).toEqual(['https://cyex.tv/activate?code=BCDF-GHJK']);
  await pass(4999);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(0);
  await pass(1);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(1);
  server.allow();
  await pass(5000);
  const status = await w.status();
  expect(status).toEqual({ state: 'connected', connection: START + 10_000 });
  expect(heard.at(-1)).toEqual(status);
  expect(JSON.stringify(heard)).not.toMatch(/access-|refresh-|device-/);
  await pass(60_000);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(2);
  for (const r of server.seen) {
    expect(r.fields.client_id).toBe(CLIENT_ID);
    expect(r.init).toMatchObject({ credentials: 'omit', redirect: 'error' });
  }
});

it('saves the tokens and drops the device code in the same write', async () => {
  await connected();
  for (const write of disk.writes) {
    expect('deviceCode' in write && 'refresh' in write).toBe(false);
    if (write.state !== 'connecting') expect(JSON.stringify(write)).not.toContain('device-');
  }
  expect(disk.writes.at(-1)).toMatchObject({ state: 'connected', api: API_ORIGIN });
});

it('runs one flow and one poller however often it is pressed or asked', async () => {
  const w = worker();
  await Promise.all([w.connect(), w.connect()]);
  await w.connect();
  expect(server.sent('/v1/auth/app/device')).toHaveLength(1);
  expect(tabs).toHaveLength(2);
  await Promise.all([pass(5000), w.status(), w.status(), w.resume()]);
  await w.status();
  expect(server.sent('/v1/auth/app/token')).toHaveLength(1);
});

it('slows down when told to, and waits out limits and lost connections without giving up', async () => {
  const w = worker();
  await w.connect();
  const polls = () => server.sent('/v1/auth/app/token').length;
  server.next.set('/v1/auth/app/token', () => oauth('slow_down'));
  await pass(5000);
  expect(polls()).toBe(1);
  await pass(9999);
  expect(polls()).toBe(1);
  server.next.set('/v1/auth/app/token', () => new Response('busy', { status: 429, headers: { 'retry-after': '90' } }));
  await pass(1);
  expect(polls()).toBe(2);
  await pass(89_999);
  expect(polls()).toBe(2);
  server.next.set('/v1/auth/app/token', () => Promise.reject(new TypeError('offline')));
  await pass(1);
  expect(polls()).toBe(3);
  await pass(19_999);
  expect(polls()).toBe(3);
  server.allow();
  await pass(1);
  expect((await w.status()).state).toBe('connected');
});

it('calls an extension API at least every 20 s while it waits', async () => {
  const w = worker();
  await w.connect();
  server.next.set('/v1/auth/app/token', () => json(429, { error: 'rate_limited' }, { 'retry-after': '100' }));
  await pass(5000);
  w.keepAlive.mockClear();
  await pass(60_000);
  expect(w.keepAlive.mock.calls.length).toBeGreaterThanOrEqual(3);
});

it.each([['denied', 'denied', 5000], ['never answered', 'timed_out', 601_000]] as const)('ends when it is %s', async (_, problem, after) => {
  const w = worker();
  await w.connect();
  if (problem === 'denied') server.allow('denied');
  await pass(after);
  expect(await w.status()).toEqual({ state: 'off', connection: 0, problem });
  const polls = server.sent('/v1/auth/app/token').length;
  await pass(120_000);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(polls);
});

it.each([
  ['offline', () => Promise.reject(new TypeError('offline'))],
  ['limited', () => json(429, { error: 'rate_limited' })],
  ['failed', () => json(401, { error: 'invalid_client' })],
  ['failed', () => json(200, { device_code: 'x', user_code: '<b>' })],
] as const)('says %s when a sign-in cannot start', async (problem, answer) => {
  const w = worker();
  server.next.set('/v1/auth/app/device', answer);
  expect(await w.connect()).toEqual({ state: 'off', connection: 0, problem });
  expect(tabs).toEqual([]);
  expect((await w.connect()).state).toBe('connecting');
});

it('does not start a sign-in it could not keep', async () => {
  const w = worker();
  await w.status();
  disk.broken = true;
  expect(await w.connect()).toMatchObject({ state: 'off', problem: 'storage' });
  expect(tabs).toEqual([]);
  const other = worker();
  expect(await other.call(QUERY)).toEqual({ ok: false, kind: 'error', code: 'storage', connection: 0 });
  disk.broken = false;
  expect(await other.call(QUERY)).toMatchObject({ kind: 'signed_out' });
});

it('cancels at every point, and signs out a session that arrives too late', async () => {
  const w = worker();
  const pressed = w.connect();
  await w.cancel();
  expect((await pressed).state).toBe('off');
  await w.connect();
  expect((await w.cancel()).state).toBe('off');
  await pass(30_000);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(0);

  await w.connect();
  server.allow();
  let release = () => {};
  const answered = server.fetch;
  server.fetch = async (url, init) => {
    const answer = await answered(url, init);
    if (url.endsWith('/token')) await new Promise<void>((go) => (release = go));
    return answer;
  };
  await pass(5000);
  expect(server.sessions.size).toBe(1);
  await w.cancel();
  release();
  await pass(0);
  expect((await w.status()).state).toBe('off');
  expect(server.sessions.size).toBe(0);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
});

it('goes on after a restart, on its own, and sooner when the clock was set back', async () => {
  const first = worker();
  await first.connect();
  await pass(2000);
  kill(first);
  const second = worker();
  await second.resume();
  await pass(2999);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(0);
  await pass(1);
  expect(server.sent('/v1/auth/app/token')).toHaveLength(1);
  kill(second);
  vi.setSystemTime(START - 86_400_000);
  server.allow();
  const third = worker();
  await third.status();
  await pass(0);
  expect((await third.status()).state).toBe('connected');
});

it('takes the polling on with a status request when its timer never ran', async () => {
  const w = worker();
  await w.connect();
  server.allow();
  vi.setSystemTime(START + 30_000);
  await w.status();
  await vi.waitFor(async () => expect((await w.status()).state).toBe('connected'));
  expect(server.sent('/v1/auth/app/token')).toHaveLength(1);
});

it('renews once for many calls, and uses the new pair only after it is saved', async () => {
  const w = await connected();
  const { connection } = await w.status();
  expect(await w.call(QUERY)).toEqual({ ok: true, data: server.data, connection });
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(0);
  server.endAccess();
  const results = await Promise.all([w.call(QUERY), w.call(QUERY), w.call(QUERY)]);
  for (const r of results) expect(r).toEqual({ ok: true, data: server.data, connection });
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(1);

  server.endAccess();
  const answered = server.fetch;
  server.fetch = async (url, init) => {
    const auth = new Headers(init.headers).get('authorization');
    if (auth) expect(JSON.stringify(disk.value)).toContain(auth.slice(7));
    return answered(url, init);
  };
  expect((await w.call(QUERY)).ok).toBe(true);
});

it('sends nothing for a connection that is not the current one', async () => {
  const w = await connected();
  const { connection } = await w.status();
  expect((await w.call(QUERY, {}, connection)).ok).toBe(true);
  await w.disconnect();
  await w.connect();
  server.allow();
  await pass(5000);
  const now = (await w.status()).connection;
  expect(now).not.toBe(connection);
  const before = server.sent('/v1/gql').length;
  expect(await w.call(QUERY, {}, connection)).toEqual({ ok: false, kind: 'signed_out', connection: now });
  expect(server.sent('/v1/gql')).toHaveLength(before);
  expect((await w.call(QUERY, {}, now)).ok).toBe(true);
});

it('sends nothing when another account turns up while the sign-in is being read', async () => {
  const first = await connected();
  const { connection } = await first.status();
  // A new background, still reading, while the other one changes the account.
  let go = () => {};
  const gate = new Promise<void>((done) => (go = done));
  const read = store.read;
  store.read = async () => {
    await gate;
    return read();
  };
  const second = worker();
  const asked = second.call(QUERY, {}, connection);
  await first.disconnect();
  await first.connect();
  server.allow();
  await pass(5000);
  const before = server.sent('/v1/gql').length;
  go();
  expect(await asked).toMatchObject({ ok: false, kind: 'signed_out' });
  expect(second.isCurrent(connection)).toBe(false);
  expect((await second.status()).state).toBe('connected');
  expect(server.sent('/v1/gql')).toHaveLength(before);
});

it('shares one refresh between two backgrounds under the lock', async () => {
  const w = await connected();
  let line: Promise<unknown> = Promise.resolve();
  const lock = <T>(run: () => Promise<T>) => {
    const result = line.then(run);
    line = result.catch(() => {});
    return result;
  };
  kill(w);
  const [a, b] = [worker({ lock }), worker({ lock })];
  await Promise.all([a.status(), b.status()]);
  server.endAccess();
  const results = await Promise.all([a.call(QUERY), b.call(QUERY)]);
  expect(results.map((r) => r.ok)).toEqual([true, true]);
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(1);
});

it.each([
  ['no answer', () => Promise.reject(new TypeError('offline'))],
  ['a proxy page', () => new Response('<h1>Bad gateway</h1>', { status: 502 })],
  ['half an answer', () => json(200, { access_token: 'access-x' })],
] as const)('never sends a refresh again after %s', async (_, answer) => {
  const w = await connected();
  const { connection } = await w.status();
  server.endAccess();
  server.next.set('/v1/auth/app/token', answer);
  expect(await w.call(QUERY)).toEqual({ ok: false, kind: 'signed_out', connection });
  expect(await w.status()).toEqual({ state: 'expired', connection });
  await w.call(QUERY);
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(1);
  await pass(0);
  expect(server.sessions.size).toBe(0);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
});

it.each([
  ['a limit', () => json(429, { error: 'rate_limited' }, { 'retry-after': '7' }), { kind: 'limited', retryAfter: 7 }],
  ['a limit from a proxy', () => new Response('slow', { status: 429 }), { kind: 'limited', retryAfter: 60 }],
  ['trouble the API reports', () => json(500, { error: 'server_error' }), { kind: 'offline' }],
] as const)('stays connected when a refresh meets %s', async (_, answer, result) => {
  const w = await connected();
  server.endAccess();
  server.next.set('/v1/auth/app/token', answer);
  expect(await w.call(QUERY)).toMatchObject(result);
  expect((await w.status()).state).toBe('connected');
  expect((await w.call(QUERY)).ok).toBe(true);
});

it('stays connected while the network is away, even with an access token that is over', async () => {
  const w = await connected();
  server.endAccess();
  server.next.set('/v1/gql', () => Promise.reject(new TypeError('offline')));
  expect(await w.call(QUERY)).toMatchObject({ kind: 'offline' });
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(0);
  expect((await w.call(QUERY)).ok).toBe(true);
});

const failed = (code: string) => () => json(200, { data: null, errors: [{ message: 'No', extensions: { code } }] });
it.each([
  ['an API error', failed('favorites_full'), { kind: 'error', code: 'favorites_full' }],
  ['a limit inside the answer', failed('rate_limited'), { kind: 'limited', retryAfter: 60 }],
  ['a limit', () => json(429, { error: 'rate_limited' }, { 'retry-after': '999999' }), { kind: 'limited', retryAfter: 3600 }],
  ['trouble inside the answer', failed('internal'), { kind: 'offline' }],
  ['a down server', () => new Response('', { status: 503 }), { kind: 'offline' }],
  ['something that is not an answer', () => new Response('<html>', { status: 200 }), { kind: 'offline' }],
  ['data beside an error', () => json(200, { data: { a: 1 }, errors: [{}] }), { kind: 'error', code: 'unknown' }],
] as const)('tells the caller about %s and stays connected', async (_, answer, result) => {
  const w = await connected();
  server.next.set('/v1/gql', answer);
  expect(await w.call(QUERY)).toMatchObject({ ok: false, ...result });
  expect((await w.status()).state).toBe('connected');
});

it('refreshes once on a 401, and ends when new tokens are refused too', async () => {
  const w = await connected();
  server.next.set('/v1/gql', () => json(401, { error: 'signed_out' }));
  expect((await w.call(QUERY)).ok).toBe(true);
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(1);
  const answered = server.fetch;
  server.fetch = async (url, init) => (url.endsWith('/gql') ? json(401, { error: 'signed_out' }) : answered(url, init));
  expect(await w.call(QUERY)).toMatchObject({ kind: 'signed_out' });
  expect((await w.status()).state).toBe('expired');
  expect(server.sent('/v1/auth/app/token', 'refresh_token')).toHaveLength(2);
});

it('expires when signed out elsewhere, goes back to that on cancel, and gets a new number on the next sign-in', async () => {
  const w = await connected();
  const { connection } = await w.status();
  server.sessions.clear();
  expect(await w.call(QUERY)).toEqual({ ok: false, kind: 'signed_out', connection });
  expect(await w.status()).toEqual({ state: 'expired', connection });
  await w.connect();
  expect((await w.cancel()).state).toBe('expired');
  await w.connect();
  server.allow();
  await pass(5000);
  const next = await w.status();
  expect(next.state).toBe('connected');
  expect(next.connection).toBeGreaterThan(connection);
});

it('disconnects at once: requests stop, answers no longer count, the session ends', async () => {
  const w = await connected();
  const { connection } = await w.status();
  expect(w.isCurrent(connection)).toBe(true);
  let signal: AbortSignal | null | undefined;
  const answered = server.fetch;
  server.fetch = (url, init) => {
    if (!url.endsWith('/gql')) return answered(url, init);
    signal = init.signal;
    return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason)));
  };
  const call = w.call(QUERY);
  await pass(0);
  const left = w.disconnect();
  await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  expect(w.isCurrent(connection)).toBe(false);
  expect(await call).toEqual({ ok: false, kind: 'signed_out', connection });
  expect(await left).toBe(true);
  expect(server.sessions.size).toBe(0);
  const status = await w.status();
  expect(status.state).toBe('off');
  expect(status.connection).toBeGreaterThan(connection);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
});

it('forgets the tokens without a connection too, and says the server was not told', async () => {
  const w = await connected();
  server.next.set('/v1/auth/app/revoke', () => Promise.reject(new TypeError('offline')));
  expect(await w.disconnect()).toBe(false);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
  expect(await w.call(QUERY)).toMatchObject({ kind: 'signed_out' });
});

it('leaves no session when disconnected during a refresh', async () => {
  const w = await connected();
  server.endAccess();
  const answered = server.fetch;
  let release = () => {};
  server.fetch = async (url, init) => {
    const answer = await answered(url, init);
    if (url.endsWith('/token')) await new Promise<void>((go) => (release = go));
    return answer;
  };
  const call = w.call(QUERY);
  await pass(0);
  const left = w.disconnect();
  await pass(0);
  release();
  expect(await left).toBe(true);
  expect(await call).toMatchObject({ kind: 'signed_out' });
  await pass(0);
  expect((await w.status()).state).toBe('off');
  expect(server.sessions.size).toBe(0);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
});

it('does not use tokens of another API', async () => {
  kill(await connected());
  disk.value = { ...(disk.value as Stored), api: 'http://localhost:8787' };
  const { connection } = disk.value as Stored;
  server.seen.length = 0;
  const w = worker();
  expect(await w.status()).toEqual({ state: 'off', connection });
  expect(await w.call(QUERY)).toMatchObject({ kind: 'signed_out' });
  expect(server.seen).toEqual([]);
});

/** Runs `act` with a background stopped at every step in turn, then `check` with the next one. */
async function stoppedAtEveryStep(prepare: () => Promise<unknown>, act: (w: ReturnType<typeof worker>) => Promise<void>, check: () => Promise<void>) {
  let dieAt = 1;
  for (; dieAt < 50; dieAt++) {
    for (const life of alive.splice(0)) life.dead = true;
    vi.clearAllTimers();
    server = createServer();
    ({ disk, store } = createDisk());
    await prepare();
    const w = worker({ dieAt });
    void act(w);
    await pass(30_000);
    const died = w.life.dead;
    kill(w);
    await check();
    if (!died) break;
  }
  expect(dieAt).toBeGreaterThan(3);
  expect(dieAt).toBeLessThan(50);
}

it('comes out of a sign-in stopped at any step either connected or ready for another', async () => {
  await stoppedAtEveryStep(async () => {}, async (w) => {
    await w.connect();
    await pass(5000);
    server.allow();
  }, async () => {
    const next = worker();
    await next.resume();
    server.allow();
    await pass(60_000);
    const { state } = await next.status();
    expect(['connected', 'off']).toContain(state);
    // Nothing is left signed in that this extension doesn't hold the tokens of.
    expect(server.sessions.size).toBe(state === 'connected' ? 1 : 0);
    if (state === 'off') {
      await next.connect();
      server.allow();
      await pass(5000);
    }
    expect((await next.call(QUERY)).ok).toBe(true);
  });
});

it('sends no refresh token twice when stopped at any step of a refresh', async () => {
  await stoppedAtEveryStep(async () => {
    kill(await connected());
    server.endAccess();
  }, async (w) => void (await w.call(QUERY)), async () => {
    const next = worker();
    const result = await next.call(QUERY);
    await pass(0);
    const sent = server.sent('/v1/auth/app/token', 'refresh_token').map((r) => r.fields.refresh_token);
    expect(new Set(sent).size).toBe(sent.length);
    const { state } = await next.status();
    expect(state).toBe(result.ok ? 'connected' : 'expired');
    expect(server.sessions.size).toBe(result.ok ? 1 : 0);
  });
});

it('ends a disconnect stopped at any step without a way back to working tokens that were forgotten', async () => {
  await stoppedAtEveryStep(async () => {
    kill(await connected());
    server.endAccess();
  }, async (w) => {
    await w.call(QUERY);
    await w.disconnect();
  }, async () => {
    const next = worker();
    const { state } = await next.status();
    const result = await next.call(QUERY);
    if (state === 'off') expect(result).toMatchObject({ kind: 'signed_out' });
    await next.disconnect();
    expect((await next.status()).state).toBe('off');
    expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
  });
});

it('tries the write of a disconnect again', async () => {
  const w = await connected();
  disk.failWrites = 1;
  expect(await w.disconnect()).toBe(true);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
});

it.each(['online', 'offline'])('stays disconnected in the next background when the store took no write (%s)', async (network) => {
  const w = await connected();
  const { connection } = await w.status();
  disk.failWrites = Infinity;
  if (network === 'offline') server.next.set('/v1/auth/app/revoke', () => Promise.reject(new TypeError('offline')));
  expect(await w.disconnect()).toBe(false);
  expect(JSON.stringify(disk.value)).toContain('refresh-');
  expect(typeof disk.mark).toBe('number');
  kill(w);

  // Still not writable: off all the same, and nothing is asked with the old tokens.
  const second = worker();
  const status = await second.status();
  expect(status.state).toBe('off');
  expect(status.connection).toBeGreaterThan(connection);
  expect(await second.call(QUERY)).toMatchObject({ kind: 'signed_out' });
  expect(server.sent('/v1/gql')).toHaveLength(0);
  kill(second);

  disk.failWrites = 0;
  const third = worker();
  expect((await third.status()).state).toBe('off');
  await pass(0);
  expect(JSON.stringify(disk.value)).not.toMatch(/access-|refresh-/);
  expect(server.sessions.size).toBe(0);
});

it('stays disconnected when the store could not even be read', async () => {
  kill(await connected());
  disk.broken = true;
  const w = worker();
  expect(await w.disconnect()).toBe(false);
  kill(w);
  disk.broken = false;
  expect((await worker().status()).state).toBe('off');
  await pass(0);
  expect(server.sessions.size).toBe(0);
});

it('does not take up a sign-in again that was disconnected without a write', async () => {
  const w = worker();
  await w.connect();
  disk.failWrites = Infinity;
  await w.disconnect();
  kill(w);
  disk.failWrites = 0;
  server.allow();
  const next = worker();
  await next.resume();
  await pass(30_000);
  expect((await next.status()).state).toBe('off');
  expect(server.sessions.size).toBe(0);
});

it.each(['the same background', 'the next one'])('signs in normally after a disconnect that was not written, in %s', async (where) => {
  let w = await connected();
  disk.failWrites = 2;
  await w.disconnect();
  if (where === 'the next one') {
    kill(w);
    w = worker();
  }
  await w.connect();
  server.allow();
  await pass(5000);
  expect((await w.status()).state).toBe('connected');
  kill(w);
  // The mark is still there, and is older than this connection.
  const next = worker();
  expect((await next.status()).connection).toBeGreaterThan(disk.mark as number);
  expect((await next.call(QUERY)).ok).toBe(true);
});

it('never lets the mark end a newer connection, even with the store emptied and the clock set back', async () => {
  const w = await connected();
  await w.disconnect();
  kill(w);
  const mark = disk.mark as number;
  disk.value = undefined;
  vi.setSystemTime(START - 86_400_000);
  const second = worker();
  await second.connect();
  server.allow();
  await pass(5000);
  expect((await second.status()).connection).toBeGreaterThan(mark);
  kill(second);
  const third = worker();
  expect((await third.status()).state).toBe('connected');
  expect((await third.call(QUERY)).ok).toBe(true);
});

it('keeps a refresh that was under way from bringing a disconnected sign-in back', async () => {
  const w = await connected();
  server.endAccess();
  const answered = server.fetch;
  let release = () => {};
  server.fetch = async (url, init) => {
    const answer = await answered(url, init);
    if (url.endsWith('/token')) await new Promise<void>((go) => (release = go));
    return answer;
  };
  void w.call(QUERY);
  await pass(0);
  disk.failWrites = 2;
  await w.disconnect();
  release();
  await pass(0);
  expect((await w.status()).state).toBe('off');
  kill(w);
  expect((await worker().status()).state).toBe('off');
  await pass(0);
  expect(server.sessions.size).toBe(0);
});

it('is disconnected after a stop at any step once the mark is saved', async () => {
  await stoppedAtEveryStep(async () => kill(await connected()), async (w) => void (await w.disconnect()), async () => {
    const marked = disk.mark !== undefined;
    const next = worker();
    expect((await next.status()).state).toBe(marked ? 'off' : 'connected');
    await pass(0);
    if (marked) expect(server.sessions.size).toBe(0);
  });
});
