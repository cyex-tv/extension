// The extension's own sign-in to cyex.tv, for syncing favorites: the device flow (RFC 8628), the
// tokens it ends in, and the calls made with them. Only the background uses this. Tokens and the
// device code stay in its IndexedDB: they are in no message, no extension storage and no log.
import { API_ORIGIN, LOCAL_API } from '../env';
import { ext } from '../ext';
import { WEBSITE } from '../public-links';
import { readCapped } from './preview';

export type AccountState = 'off' | 'connecting' | 'connected' | 'expired';
/** Why the last sign-in didn't work out. `storage`: the browser wouldn't keep the sign-in. */
export type Problem = 'denied' | 'timed_out' | 'offline' | 'limited' | 'failed' | 'storage';
/** Safe to send to the extension's pages: holds no token and no device code. */
export type Status = {
  state: AccountState;
  /** Grows with every finished sign-in and every disconnect. Stays the same when one expires. */
  connection: number;
  /** While connecting: the code the page shows, to compare. */
  code?: string;
  problem?: Problem;
};
type Failure =
  /** No connection, no answer in time, or the server can't answer now: back off and try again. */
  | { ok: false; kind: 'offline' }
  /** Not connected, or not any more; `status()` says which. */
  | { ok: false; kind: 'signed_out' }
  /** Try again after `retryAfter` seconds. */
  | { ok: false; kind: 'limited'; retryAfter: number }
  /** The server said no: an API error code such as `favorites_full`. `storage`: the browser's store failed. */
  | { ok: false; kind: 'error'; code: string };
/** `connection`: the one the call was made for. Check it with `isCurrent` right before using the answer. */
export type CallResult<T> = ({ ok: true; data: T } | Failure) & { connection: number };

/** `rev` grows with every write, so a change made from an outdated value is refused. */
type Base = { api: string; rev: number; connection: number };
type Connecting = Base & {
  state: 'connecting';
  /** Where giving up goes back to. */
  from: 'off' | 'expired';
  deviceCode: string;
  code: string;
  url: string;
  intervalMs: number;
  startedAt: number;
  lifeMs: number;
  /** When the last poll was sent (at first: when the codes came). */
  polledAt: number;
};
type Connected = Base & {
  state: 'connected';
  access: string;
  refresh: string;
  /** The refresh token was sent and nothing was saved since, so it may be used up. */
  renewing?: boolean;
};
type Resting = Base & { state: 'off' | 'expired'; problem?: Problem };
export type Stored = Connecting | Connected | Resting;

/** Where the sign-in is kept: one value, read and replaced in one transaction. */
export type AccountStore = {
  read(): Promise<unknown>;
  /** Saves what `change` makes of the stored value; undefined leaves it. */
  update(change: (value: unknown) => Stored | undefined): Promise<void>;
};
/**
 * Kept apart from the store, so a disconnect holds when the store can't be written: only the
 * connection number up to which everything stored counts as off.
 */
export type OffMark = { read(): Promise<unknown>; write(connection: number): Promise<void> };
export type AccountDeps = {
  fetch: typeof fetch;
  now: () => number;
  store: AccountStore;
  /** Left out: only the store remembers a disconnect. */
  mark?: OffMark;
  openTab: (url: string) => Promise<unknown>;
  /** Any extension API call: it keeps the background from being stopped between two polls. */
  keepAlive: () => Promise<unknown>;
  /** Runs one at a time across everything of this extension. */
  lock: <T>(run: () => Promise<T>) => Promise<T>;
};

export const CLIENT_ID = 'cyextv-extension';
const SCOPE = 'emotes.favorites';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const TIMEOUT_MS = 10_000;
const ANSWER_MAX_BYTES = 1024 * 1024;
/** Browsers stop an idle background after 30 s. */
const AWAKE_MS = 20_000;
const MAX_INTERVAL_MS = 60_000;
const MAX_WAIT_MS = 5 * 60_000;
const SLOW_DOWN_MS = 5000;

const OFFLINE: Failure = { ok: false, kind: 'offline' };
const SIGNED_OUT: Failure = { ok: false, kind: 'signed_out' };
const NO_STORE: Failure = { ok: false, kind: 'error', code: 'storage' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isToken = (v: unknown): v is string => typeof v === 'string' && /^[\x21-\x7e]{1,512}$/.test(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const within = (v: unknown, fallback: number, min: number, max: number) =>
  Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

/** The stored value; off when there is none, it is damaged, or it belongs to another API. */
function parse(v: unknown): Stored {
  const raw = isRecord(v) ? v : {};
  const base: Base = { api: API_ORIGIN, rev: isCount(raw.rev) ? raw.rev : 0, connection: isCount(raw.connection) ? raw.connection : 0 };
  if (raw.api === API_ORIGIN) {
    if (raw.state === 'connected' && isToken(raw.access) && isToken(raw.refresh)) return { ...(raw as Connected), ...base };
    if (raw.state === 'connecting' && isToken(raw.deviceCode) && typeof raw.code === 'string' && typeof raw.url === 'string' &&
        [raw.intervalMs, raw.startedAt, raw.lifeMs, raw.polledAt].every(Number.isFinite)) return { ...(raw as Connecting), ...base };
    if (raw.state === 'off' || raw.state === 'expired') return { ...base, state: raw.state, problem: raw.problem as Problem | undefined };
  }
  return { ...base, state: 'off' };
}

/** The page to confirm on. Built here, so an answer can't send the person anywhere else. */
function activateUrl(code: string, answered: unknown): string {
  let site = WEBSITE;
  if (LOCAL_API && typeof answered === 'string' && URL.canParse(answered)) {
    const url = new URL(answered);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') site = url.origin;
  }
  return `${site}/activate?code=${encodeURIComponent(code)}`;
}

const form = (fields: Record<string, string>) => new URLSearchParams({ client_id: CLIENT_ID, ...fields });

type Reply = { status: number; body: Record<string, unknown>; retryAfter: number } | null;

function tokensOf(answer: Reply): Pick<Connected, 'access' | 'refresh'> | null {
  const { access_token: access, refresh_token: refresh } = answer?.status === 200 ? answer.body : {};
  return isToken(access) && isToken(refresh) ? { access, refresh } : null;
}

function failureOf(answer: Reply): Failure {
  if (!answer || answer.status >= 500) return OFFLINE;
  if (answer.status === 429) return { ok: false, kind: 'limited', retryAfter: answer.retryAfter };
  return typeof answer.body.error === 'string' ? { ok: false, kind: 'error', code: answer.body.error } : OFFLINE;
}

export function createAccount(deps: AccountDeps) {
  let current = parse(undefined);
  let offUpTo = -1;
  let loading: Promise<boolean> | null = null;
  let starting: { abort: AbortController; result: Promise<Status> } | null = null;
  let renewing: Promise<Connected | Failure> | null = null;
  /** Ends every request made for the connection when it is given up. */
  let requests = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  let due = 0;
  let backoffMs = 0;
  const listeners = new Set<(status: Status) => void>();
  let told = '';

  /** Past the stored one, and past any from before the store was emptied. */
  const nextConnection = (last: number) => Math.max(last + 1, Math.floor(deps.now()));
  const offNow = (rev: number): Resting => ({ api: API_ORIGIN, rev, connection: offUpTo + 1, state: 'off' });
  /** The stored value as it counts: off when it was disconnected, whatever it still holds. */
  const settle = (value: unknown): Stored => {
    const found = parse(value);
    return found.connection <= offUpTo ? offNow(found.rev) : found;
  };
  const isCurrent = (connection: number) => current.state === 'connected' && current.connection === connection;

  function view(): Status {
    const { connection } = current;
    if (current.state === 'connecting') return { state: 'connecting', connection, code: current.code };
    if (starting) return { state: 'connecting', connection };
    if (current.state === 'connected' || !current.problem) return { state: current.state, connection };
    return { state: current.state, connection, problem: current.problem };
  }

  function tell() {
    const status = view();
    const text = JSON.stringify(status);
    if (text === told) return;
    told = text;
    for (const listener of listeners) {
      try {
        listener(status);
      } catch {
        // One listener's trouble isn't the sign-in's.
      }
    }
  }

  /** False when the store or the mark can't be read; the next caller tries again. */
  function load(): Promise<boolean> {
    loading ??= Promise.all([deps.store.read(), deps.mark?.read()]).then(async ([value, mark]) => {
      if (isCount(mark)) offUpTo = Math.max(offUpTo, mark);
      const found = parse(value);
      current = settle(value);
      told = JSON.stringify(view());
      if (current.state === 'connecting') armSaved(current);
      // A disconnect that couldn't be finished: erase what it left, and end its session.
      if (found.state !== 'off' && current.state === 'off') {
        await move(current, current);
        if (found.state === 'connected') void revoke(found.refresh);
      }
      return true;
    }).catch(() => {
      loading = null;
      return false;
    });
    return loading;
  }

  /** Saves `to` if `from` is still what is stored. `lost`: it wasn't, and `current` is what was found. */
  async function move<T extends Stored>(from: Stored, to: T): Promise<T | 'lost' | 'failed'> {
    const next = { ...to, rev: from.rev + 1 };
    let found: Stored = from;
    let lost = false;
    try {
      await deps.store.update((value) => {
        found = settle(value);
        lost = found.rev !== from.rev || from.connection <= offUpTo;
        return lost ? undefined : next;
      });
    } catch {
      return 'failed';
    }
    const latest = lost ? found : next;
    if (latest.rev > current.rev) current = latest;
    tell();
    return lost ? 'lost' : next;
  }

  /** Ends at `state` without tokens; for this background also when it can't be saved. */
  async function rest(from: Stored, state: 'off' | 'expired', problem?: Problem) {
    const { api, rev, connection } = from;
    const to: Resting = { api, rev, connection, state, problem };
    if ((await move(from, to)) === 'failed' && current.rev === rev) {
      current = to;
      tell();
    }
  }

  /** Null when no whole answer came. */
  async function post(path: string, body: URLSearchParams | string, { access, abort }: { access?: string; abort?: AbortSignal } = {}): Promise<Reply> {
    try {
      const headers: Record<string, string> = {
        accept: 'application/json',
        'content-type': typeof body === 'string' ? 'application/json' : 'application/x-www-form-urlencoded',
      };
      if (access) headers.authorization = `Bearer ${access}`;
      const late = AbortSignal.timeout(TIMEOUT_MS);
      const res = await deps.fetch(API_ORIGIN + path, {
        method: 'POST', headers, body: body.toString(), credentials: 'omit', redirect: 'error', cache: 'no-store',
        referrerPolicy: 'no-referrer', signal: abort ? AbortSignal.any([late, abort]) : late,
      });
      const { bytes, cut } = await readCapped(res, ANSWER_MAX_BYTES);
      if (cut) return null;
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        // Sign-out answers without a body; elsewhere a missing field says it.
      }
      const wait = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      return { status: res.status, body: isRecord(json) ? json : {}, retryAfter: within(wait, 60, 1, 3600) };
    } catch {
      return null;
    }
  }

  /** Signs the session out on the server; a used refresh token still names it. */
  const revoke = async (token: string) => (await post('/v1/auth/app/revoke', form({ token })))?.status === 200;

  async function start(from: Resting, abort: AbortSignal): Promise<void> {
    const answer = await post('/v1/auth/app/device', form({ scope: SCOPE }), { abort });
    if (abort.aborted) return;
    const body = answer?.status === 200 ? answer.body : {};
    const code = body.user_code;
    if (!isToken(body.device_code) || typeof code !== 'string' || !/^[A-Z]{4}-[A-Z]{4}$/.test(code)) {
      const kind = answer?.status === 200 ? 'error' : failureOf(answer).kind;
      await rest(from, from.state, kind === 'offline' || kind === 'limited' ? kind : 'failed');
      return;
    }
    const now = deps.now();
    const pending = await move<Connecting>(from, {
      api: from.api, rev: from.rev, connection: from.connection, state: 'connecting', from: from.state,
      deviceCode: body.device_code, code, url: activateUrl(code, body.verification_uri_complete),
      intervalMs: within(body.interval, 5, 1, 60) * 1000, startedAt: now, lifeMs: within(body.expires_in, 600, 1, 1800) * 1000, polledAt: now,
    });
    // Without a store there'd be nowhere to keep the tokens.
    if (pending === 'failed') await rest(from, from.state, 'storage');
    if (typeof pending === 'string' || abort.aborted) return;
    backoffMs = 0;
    armSaved(pending);
    await deps.openTab(pending.url).catch(() => {});
  }

  /** A saved time in the future means the clock was set back: then it says nothing. */
  function armSaved(pending: Connecting) {
    const now = deps.now();
    arm(pending.polledAt > now ? 0 : Math.max(0, pending.polledAt + pending.intervalMs - now));
  }

  function arm(waitMs: number) {
    clearTimeout(timer);
    due = deps.now() + Math.min(waitMs, MAX_WAIT_MS);
    tick();
  }

  function tick() {
    const left = due - deps.now();
    timer = setTimeout(() => {
      if (current.state !== 'connecting') return;
      void deps.keepAlive().catch(() => {});
      if (!drive()) tick();
    }, Math.max(0, Math.min(left, AWAKE_MS)));
  }

  /** Polls if it is time to. */
  function drive(): boolean {
    if (current.state !== 'connecting' || polling) return polling;
    const left = due - deps.now();
    if (left > 0 && left <= MAX_WAIT_MS) return false;
    clearTimeout(timer);
    const { deviceCode } = current;
    polling = true;
    void poll(current).catch(() => undefined).then((waitMs) => {
      polling = false;
      if (current.state !== 'connecting') return;
      if (current.deviceCode === deviceCode) arm(waitMs ?? current.intervalMs);
      else armSaved(current);
    });
    return true;
  }

  /** Answers how long to wait before the next one. */
  async function poll(before: Connecting): Promise<number | undefined> {
    const now = deps.now();
    if (now >= before.startedAt + before.lifeMs) {
      await rest(before, before.from, 'timed_out');
      return;
    }
    // Saved first: a background stopped during the request doesn't come back too early.
    const pending = await move(before, { ...before, polledAt: now });
    if (typeof pending === 'string') return;
    const answer = await post('/v1/auth/app/token', form({ grant_type: DEVICE_GRANT, device_code: pending.deviceCode }));
    const tokens = tokensOf(answer);
    if (tokens) {
      const { api, rev } = pending;
      const saved = await move<Connected>(pending, { api, rev, connection: nextConnection(pending.connection), state: 'connected', ...tokens });
      if (typeof saved !== 'string') return;
      if (saved === 'failed') await rest(pending, pending.from, 'storage');
      // Given up meanwhile, or nowhere to keep it: nobody will use this session.
      await revoke(tokens.refresh);
      return;
    }
    const failure = failureOf(answer);
    if (failure.kind === 'limited') return Math.max(failure.retryAfter * 1000, pending.intervalMs);
    if (failure.kind !== 'error') {
      backoffMs = Math.min(MAX_INTERVAL_MS, Math.max(backoffMs, pending.intervalMs) * 2);
      return backoffMs;
    }
    backoffMs = 0;
    if (failure.code === 'authorization_pending') return pending.intervalMs;
    if (failure.code === 'slow_down') {
      const intervalMs = Math.min(MAX_INTERVAL_MS, pending.intervalMs + SLOW_DOWN_MS);
      await move(pending, { ...pending, intervalMs });
      return intervalMs;
    }
    await rest(pending, pending.from, failure.code === 'access_denied' ? 'denied' : failure.code === 'expired_token' ? 'timed_out' : 'failed');
    return;
  }

  /** New tokens in place of `old`'s, which the server has just refused. */
  function renew(old: Connected): Promise<Connected | Failure> {
    renewing ??= deps.lock(() => exchange(old)).catch(() => OFFLINE).finally(() => {
      renewing = null;
    });
    return renewing;
  }

  async function exchange(old: Connected): Promise<Connected | Failure> {
    let seen: Stored;
    try {
      seen = settle(await deps.store.read());
    } catch {
      return NO_STORE;
    }
    if (seen.rev > current.rev) {
      current = seen;
      tell();
    }
    if (seen.state !== 'connected' || seen.connection !== old.connection || !isCurrent(old.connection)) return SIGNED_OUT;
    if (seen.refresh !== old.refresh) return seen;
    const lost = async (from: Connected): Promise<Failure> => {
      await rest(from, 'expired');
      void revoke(from.refresh);
      return SIGNED_OUT;
    };
    // Sent before, and the answer never got here: it may be used up, so it isn't sent again.
    if (seen.renewing) return lost(seen);
    const marked = await move<Connected>(seen, { ...seen, renewing: true });
    if (marked === 'failed') return NO_STORE;
    if (marked === 'lost') return SIGNED_OUT;
    const answer = await post('/v1/auth/app/token', form({ grant_type: 'refresh_token', refresh_token: marked.refresh }), { abort: requests.signal });
    const tokens = tokensOf(answer);
    if (tokens) {
      const saved = await move<Connected>(marked, { ...marked, ...tokens, renewing: false });
      if (typeof saved !== 'string') return saved;
      void revoke(tokens.refresh);
      if (saved === 'failed') await rest(marked, 'expired', 'storage');
      return SIGNED_OUT;
    }
    // Only a limit or the API's own error says that the token wasn't used up.
    if (answer?.status !== 429) {
      if (typeof answer?.body.error !== 'string') return lost(marked);
      if (answer.body.error === 'invalid_grant') {
        await rest(marked, 'expired');
        return SIGNED_OUT;
      }
    }
    await move(marked, { ...marked, renewing: false });
    return failureOf(answer);
  }

  async function send<T>(as: Connected, body: string): Promise<{ ok: true; data: T } | Failure> {
    const answer = await post('/v1/gql', body, { access: as.access, abort: requests.signal });
    if (!isCurrent(as.connection) || answer?.status === 401) return SIGNED_OUT;
    if (answer?.status !== 200) return failureOf(answer);
    const { data, errors } = answer.body;
    if (errors == null) return isRecord(data) ? { ok: true, data: data as T } : OFFLINE;
    const first: unknown = Array.isArray(errors) ? errors[0] : null;
    const extensions = isRecord(first) ? first.extensions : null;
    const code = isRecord(extensions) && typeof extensions.code === 'string' ? extensions.code : 'unknown';
    if (code === 'signed_out') return SIGNED_OUT;
    if (code === 'rate_limited') return { ok: false, kind: 'limited', retryAfter: answer.retryAfter };
    if (code === 'internal' || code === 'unavailable' || code === 'busy') return OFFLINE;
    return { ok: false, kind: 'error', code };
  }

  /**
   * The server's answer says when the access token is over, not a saved time. It also shows that the
   * server can be reached right before the refresh, which can't be sent twice.
   */
  async function run<T>(as: Connected, body: string): Promise<{ ok: true; data: T } | Failure> {
    const first = await send<T>(as, body);
    if (first.ok || first.kind !== 'signed_out' || !isCurrent(as.connection)) return first;
    const fresh = await renew(as);
    if ('ok' in fresh) return fresh;
    const second = await send<T>(fresh, body);
    if (second.ok || second.kind !== 'signed_out' || !isCurrent(as.connection)) return second;
    // Renewed again by another call while this one was on its way: nothing is wrong with the sign-in.
    if (current.state !== 'connected' || current.access !== fresh.access) return OFFLINE;
    await rest(current, 'expired');
    void revoke(fresh.refresh);
    return SIGNED_OUT;
  }

  async function stopStarting() {
    starting?.abort.abort();
    await starting?.result;
  }

  return {
    /** Starts a sign-in and opens its page; while one is under way, opens that page again. */
    async connect(): Promise<Status> {
      if (!(await load())) return { state: 'off', connection: 0, problem: 'storage' };
      if (starting) return starting.result;
      if (current.state === 'connected') return view();
      if (current.state === 'connecting') {
        await deps.openTab(current.url).catch(() => {});
        drive();
        return view();
      }
      const abort = new AbortController();
      const result = start(current, abort.signal).then(() => {
        starting = null;
        tell();
        return view();
      });
      starting = { abort, result };
      tell();
      return result;
    },

    /** Gives up a sign-in under way; a finished one stays. */
    async cancel(): Promise<Status> {
      if (!(await load())) return { state: 'off', connection: 0, problem: 'storage' };
      await stopStarting();
      for (let tries = 0; current.state === 'connecting' && tries < 5; tries++) await rest(current, current.from);
      return view();
    },

    /**
     * Forgets the tokens and signs out on the server. False: forgotten here, but the server or the
     * store didn't confirm it, so cyex.tv may still list the session.
     */
    async disconnect(): Promise<boolean> {
      const loaded = await load();
      await stopStarting();
      let was = current;
      // At once, so nothing that is under way writes for this connection any more.
      offUpTo = nextConnection(was.connection);
      const mark = offUpTo;
      current = offNow(was.rev);
      requests.abort();
      requests = new AbortController();
      tell();
      await deps.mark?.write(mark).catch(() => {});
      // Nothing to read, nothing to sign out: the mark makes the next load finish this.
      if (!loaded) return false;
      let saved = false;
      for (let tries = 0; !saved && tries < 2; tries++) {
        saved = await deps.store.update((value) => {
          was = parse(value);
          return { ...offNow(was.rev + 1), connection: Math.max(mark, was.connection) + 1 };
        }).then(() => true, () => false);
      }
      if (current.state === 'off') current = { ...current, rev: saved ? was.rev + 1 : was.rev };
      return (was.state !== 'connected' || (await revoke(was.refresh))) && saved;
    },

    /** Also takes a sign-in under way a step further. */
    async status(): Promise<Status> {
      if (!(await load())) return { state: 'off', connection: 0, problem: 'storage' };
      drive();
      return view();
    },

    /**
     * Runs a GraphQL query or mutation as the connected account. Never throws. With `expected`, nothing
     * is sent unless that connection is still the current one: the answer is `signed_out` then.
     */
    async call<T>(query: string, variables: Record<string, unknown> = {}, expected?: number): Promise<CallResult<T>> {
      if (!(await load())) return { ...NO_STORE, connection: 0 };
      const { connection } = current;
      if (current.state !== 'connected' || (expected !== undefined && expected !== connection)) return { ...SIGNED_OUT, connection };
      return { ...(await run<T>(current, JSON.stringify({ query, variables }))), connection };
    },

    /** Whether answers for this connection still count. */
    isCurrent,

    /** Goes on with a sign-in that was under way when the background was stopped. */
    async resume(): Promise<void> {
      if (await load()) drive();
    },

    /** Hears every change of `status()`; the answer stops it. */
    onChange(listener: (status: Status) => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const DB = 'cyextv-account';
const TABLE = 'account';
const KEY = 'current';

async function inTable(mode: IDBTransactionMode, run: (table: IDBObjectStore, found: unknown) => void): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => void open.result.createObjectStore(TABLE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      // Strict: what is saved is on the disk before anything is done with it.
      const tx = db.transaction(TABLE, mode, { durability: 'strict' });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const table = tx.objectStore(TABLE);
      const get = table.get(KEY);
      get.onsuccess = () => run(table, get.result);
    });
  } finally {
    db.close();
  }
}

const indexedDbStore: AccountStore = {
  async read() {
    let value: unknown;
    await inTable('readonly', (_, found) => void (value = found));
    return value;
  },
  update: (change) => inTable('readwrite', (table, found) => {
    const next = change(found);
    if (next) table.put(next, KEY);
  }),
};

const MARK_KEY = 'accountOffUpTo';
const localMark: OffMark = {
  read: async () => (await ext().storage.local.get(MARK_KEY))[MARK_KEY],
  write: (connection) => ext().storage.local.set({ [MARK_KEY]: connection }),
};

let shared: ReturnType<typeof createAccount> | undefined;
const account = () => (shared ??= createAccount({
  fetch: (...args) => fetch(...args),
  now: Date.now,
  store: indexedDbStore,
  mark: localMark,
  openTab: (url) => ext().tabs.create({ url }),
  keepAlive: () => ext().tabs.query({ active: true, currentWindow: true }),
  lock: async (run) => await navigator.locks.request('cyextv-account-refresh', run),
}));

export const connect = () => account().connect();
export const cancel = () => account().cancel();
export const disconnect = () => account().disconnect();
export const status = () => account().status();
export const call = <T>(query: string, variables?: Record<string, unknown>, expected?: number) => account().call<T>(query, variables, expected);
export const isCurrent = (connection: number) => account().isCurrent(connection);
export const resume = () => account().resume();
export const onAccountChange = (listener: (status: Status) => void) => account().onChange(listener);
