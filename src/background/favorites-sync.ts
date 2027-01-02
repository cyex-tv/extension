// Keeps this browser's favorites and the connected account's the same. What is shown is always the
// account's last known list, with the changes made here that it doesn't have yet on top, and the keys
// that only this browser can keep. Tabs record each change as its own entry (features/composer/store.ts);
// this file sends them and is the only one that removes them.
import { API_ORIGIN } from '../env';
import { FAVORITES_FOR_KEY, FAVORITES_KEY, FAVORITE_OP, FAVORITE_OP_COUNT_KEY, type FavoriteOp } from '../features/composer/store';
import type { AccountState, CallResult, Status } from './account';

export const SYNC_KEY = 'favoritesSync';
export const BACKUP_KEY = 'favoritesBackup';
/** Most keys the API takes in one call. */
export const BATCH = 200;
/** One read for the menu at most this often. */
export const PULL_EVERY_MS = 60_000;
export const MAX_WAIT_MS = 15 * 60_000;
const SETTLE_MS = 1000;
const FIRST_WAIT_MS = 5000;
const LONGEST_BACKOFF_MS = 5 * 60_000;
/** A run that needs more calls than this goes on a minute later. */
const CALLS_PER_RUN = 40;
/** A pull taking away more than this many, and more than half, leaves a copy to restore from. */
const BIG_LOSS = 20;
const MAX_KEYS = 20_000;

const KEY = /^(?:cyextv:\d{1,64}|(?:7tv|bttv|ffz|twitch|kick):[A-Za-z0-9_-]{1,64})$/;

type Person = { id: string; name: string };
type Answer = Person & { version: number; limit: number };
type List = Answer & { keys: string[] };
type State = {
  origin: string;
  link: AccountState;
  /** The account connection `version`, `blocked` and the waits belong to. */
  conn: number;
  /** Counts the sign-ins started: what is changed before the account is known is marked with it. */
  visit: number;
  owner: Person | null;
  applied: string[];
  /** On in this browser only: keys the API doesn't take. */
  local: string[];
  /** Null until the account of the last connection was read: until then nobody knows who is signed in. */
  version: number | null;
  limit: number;
  /** The account said it is full although its list had room. */
  blocked: boolean;
  /** Entries that are part of `applied` or given up, and may still be stored. */
  done: string[];
  /** Another account than the list's owner is connected: its list, until the person chose. */
  other: List | null;
  pulledAt: number;
  failedAt: number;
  waitMs: number;
  tries: number;
};
type Op = FavoriteOp & { id: string };
/** `held`: the owner's own changes while someone else is connected, for when the owner is back. */
type View = { state: State; ops: Op[]; held: Op[]; stale: string[]; stored: Set<string>; list: string[]; count: number; backup: string[] | null; foreign: Record<string, unknown> | null };

export type SyncPhase = AccountState | 'other_account';
export type SyncState = {
  phase: SyncPhase;
  /**
   * Whose favorites these are; stays after signing out. Null while it isn't known who is connected.
   * The other account when its sign-in expired before the person chose: changes still count as theirs.
   */
  name: string | null;
  /** In `other_account`: who is connected now. Stays when that sign-in expires. */
  otherName: string | null;
  /** Changes the account doesn't have yet. */
  pending: number;
  /** The account has no room for the ones still waiting. */
  full: boolean;
  limit: number;
  /** The last try failed; another one follows by itself. */
  waiting: boolean;
  /** Favorites only this browser keeps. */
  localOnly: number;
  canRestore: boolean;
};

export type FavoritesDeps = {
  /** `storage.local`. */
  local: ExtStorageArea;
  /** `storage.onChanged`. */
  changed: { addListener(cb: (changes: Record<string, ExtStorageChange>, area: string) => void): void };
  /** From account.ts. `call` sends nothing unless `connection` is still the current one. */
  call: <T>(query: string, variables: Record<string, unknown>, connection: number) => Promise<CallResult<T>>;
  status: () => Promise<Status>;
  isCurrent: (connection: number) => boolean;
  origin?: string;
  now?: () => number;
};

const FIELDS = 'accountId accountName version limit';
const HEAD = `query { myFavoriteEmotes { ${FIELDS} } }`;
const READ = `query { myFavoriteEmotes { ${FIELDS} keys } }`;
const ADD = `mutation ($keys: [String!]) { changeFavoriteEmotes(add: $keys) { ${FIELDS} keys } }`;
const REMOVE = `mutation ($keys: [String!]) { changeFavoriteEmotes(remove: $keys) { ${FIELDS} keys } }`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === 'string'))] : []);
const count = (v: unknown): number => (isCount(v) ? v : 0);
const person = (v: unknown): Person | null => (isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' ? { id: v.id, name: v.name } : null);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

/** Null unless every field is there and of its type. */
function parseHead(v: unknown): Answer | null {
  if (!isRecord(v) || typeof v.accountId !== 'string' || !v.accountId || typeof v.accountName !== 'string' || !isCount(v.version) || !isCount(v.limit)) return null;
  return { id: v.accountId, name: v.accountName, version: v.version, limit: v.limit };
}
function parseList(v: unknown): List | null {
  const head = parseHead(v);
  if (!head || !isRecord(v) || !Array.isArray(v.keys) || v.keys.length > MAX_KEYS) return null;
  const keys = strings(v.keys);
  return keys.length === v.keys.length && keys.every((k) => k.length > 0 && k.length <= 200) ? { ...head, keys } : null;
}

function parseState(v: unknown, origin: string): State {
  const s = isRecord(v) && v.origin === origin ? v : {};
  const other = person(s.other);
  const rest = isRecord(s.other) ? s.other : {};
  return {
    origin,
    link: s.link === 'connecting' || s.link === 'connected' || s.link === 'expired' ? s.link : 'off',
    conn: count(s.conn),
    visit: count(s.visit),
    owner: person(s.owner),
    applied: strings(s.applied),
    local: strings(s.local),
    version: isCount(s.version) ? s.version : null,
    limit: count(s.limit),
    blocked: s.blocked === true,
    done: strings(s.done),
    other: other && { ...other, version: count(rest.version), limit: count(rest.limit), keys: strings(rest.keys) },
    pulledAt: count(s.pulledAt),
    failedAt: count(s.failedAt),
    waitMs: count(s.waitMs),
    tries: count(s.tries),
  };
}

const inOrder = (a: Op, b: Op) => a.n - b.n || a.at - b.at || (a.id < b.id ? -1 : 1);

/** The last word on each key, in the order those were said. */
function latest(ops: Op[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const op of ops) {
    out.delete(op.key);
    out.set(op.key, op.on);
  }
  return out;
}

function shown(state: State, ops: Op[]): string[] {
  const last = latest(ops);
  const added = [...last].filter(([, on]) => on).map(([key]) => key);
  return [...new Set([...state.applied.filter((k) => last.get(k) !== false), ...added.filter((k) => !state.local.includes(k)), ...state.local.filter((k) => last.get(k) !== false)])];
}

/** What is left to send, and what needs no sending. */
function plan(state: State, ops: Op[]) {
  const has = new Set(state.applied);
  const local = new Set(state.local);
  const settled = new Set<string>();
  const add: string[] = [];
  const remove: string[] = [];
  for (const [key, on] of latest(ops)) {
    if (!on) local.delete(key);
    if (has.has(key) === on) settled.add(key);
    else if (!on) remove.push(key);
    else if (KEY.test(key) && !local.has(key)) add.push(key);
    else {
      local.add(key);
      settled.add(key);
    }
  }
  const room = state.blocked ? 0 : Math.max(0, state.limit - state.applied.length);
  return { add, remove, room, settled, local: [...local] };
}

export function createFavoritesSync(deps: FavoritesDeps) {
  const { local } = deps;
  const origin = deps.origin ?? API_ORIGIN;
  const now = deps.now ?? Date.now;
  /** Every read followed by a write goes through here, one after the other. */
  let steps: Promise<unknown> = Promise.resolve();
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** For runs that fail without being able to save that they did. */
  const stall = { at: 0, ms: 0, tries: 0 };
  let saves = 0;

  const unnamed = `${origin}|`;
  const of = (who: Person) => unnamed + who.id;
  /** Changes by whoever is signing in, or is signed in without being known yet. */
  const visitor = (s: State) => `${unnamed}?${s.visit}`;
  /** Whose change one made now is. Signed out, that is the list's owner. Null: nobody's, nothing is recorded. */
  const listOf = (s: State): string | null => {
    const who = s.other ?? s.owner;
    if (!who) return s.link === 'off' ? null : unnamed;
    return s.link === 'connecting' || (s.link !== 'off' && s.version === null) ? visitor(s) : of(who);
  };
  const counts = (s: State, list: unknown): boolean => {
    if (!s.owner && !s.other) return s.link !== 'off' && list === unnamed;
    // One recorded before the list had an owner belongs to the account that turned out to be.
    return list === visitor(s) || (s.other ? list === of(s.other) : list === of(s.owner!) || list === unnamed);
  };
  const marked = (ops: Op[], list: string): Op[] => ops.filter((op) => op.for !== list).map((op) => ({ ...op, for: list }));

  async function read(): Promise<View> {
    const all = await local.get(null);
    const saved = all[SYNC_KEY];
    // Another API's state and changes are kept for it.
    const foreign = isRecord(saved) && typeof saved.origin === 'string' && saved.origin !== origin ? saved : null;
    const state = parseState(foreign ? all[`${SYNC_KEY}:${origin}`] : saved, origin);
    const done = new Set(state.done);
    const ops: Op[] = [];
    const held: Op[] = [];
    const stale: string[] = [];
    const stored = new Set<string>();
    for (const [name, v] of Object.entries(all)) {
      if (!name.startsWith(FAVORITE_OP) || (isRecord(v) && typeof v.for === 'string' && !v.for.startsWith(unnamed))) continue;
      stored.add(name);
      if (done.has(name)) continue;
      const ok = isRecord(v) && typeof v.key === 'string' && typeof v.on === 'boolean' && Number.isFinite(v.n) && Number.isFinite(v.at);
      if (ok && counts(state, v.for)) ops.push({ ...(v as FavoriteOp), id: name });
      else if (ok && state.other && state.owner && v.for === of(state.owner)) held.push({ ...(v as FavoriteOp), id: name });
      else stale.push(name);
    }
    ops.sort(inOrder);
    const copy = all[BACKUP_KEY];
    return {
      state, ops, held, stale, stored, list: strings(all[FAVORITES_KEY]), count: count(all[FAVORITE_OP_COUNT_KEY]),
      backup: isRecord(copy) && state.owner && copy.for === of(state.owner) ? strings(copy.keys) : null, foreign,
    };
  }

  function step<T>(run: (v: View) => Promise<T> | T): Promise<T> {
    const result = steps.then(read).then(run);
    steps = result.catch(() => undefined);
    return result;
  }

  /** One write for everything, so stopping at any point leaves a whole state. `add` may replace stored entries. */
  async function save(v: View, change: Partial<State>, { drop = [], add = [], backup }: { drop?: Iterable<string>; add?: Op[]; backup?: string[] | null } = {}): Promise<void> {
    const state: State = { ...v.state, ...change };
    const dropped = new Set(drop);
    state.done = [...new Set([...v.state.done.filter((id) => v.stored.has(id)), ...dropped])];
    const items: Record<string, unknown> = { [SYNC_KEY]: state, [FAVORITES_FOR_KEY]: listOf(state) };
    if (v.foreign) items[`${SYNC_KEY}:${v.foreign.origin as string}`] = v.foreign;
    for (const { id, ...op } of add) items[id] = op;
    if (backup !== undefined) items[BACKUP_KEY] = backup && state.owner ? { for: of(state.owner), keys: backup } : null;
    if (state.owner && !state.other) {
      const list = shown(state, [...add, ...v.ops, ...v.held].filter((op) => !dropped.has(op.id)).sort(inOrder));
      if (!same(list, v.list)) items[FAVORITES_KEY] = list;
    }
    await local.set(items);
    saves++;
    if (!running) stall.tries = stall.ms = 0;
    if (state.done.length) await local.remove?.(state.done).catch(() => undefined);
  }

  /** Ones to add that rank below every change made by hand. */
  const union = (keys: string[], list: string): Op[] =>
    keys.map((key, i) => ({ id: FAVORITE_OP + crypto.randomUUID(), key, on: true, n: i - keys.length, at: now(), for: list }));

  /** Takes over what the account module says: a new connection starts from nothing known. */
  async function observe(): Promise<void> {
    const status = await deps.status();
    // Its store can't be read: that says nothing about the sign-in.
    if (status.problem === 'storage' && status.connection === 0) return;
    await step(async (v) => {
      const s = v.state;
      const change: Partial<State> = { link: status.state };
      const drop = new Set<string>();
      let add: Op[] = [];
      if (s.link !== 'connecting' && (status.state === 'connecting' || (status.state === 'connected' && (s.conn !== status.connection || s.link === 'off')))) {
        change.visit = s.visit + 1;
        if (status.state === 'connecting') change.conn = status.connection;
        // The last one signed in was the owner: what was changed until here is theirs.
        if (s.owner && !s.other && s.version !== null) add = marked(v.ops, of(s.owner));
      }
      // Given up, so nobody else was there.
      if (s.link === 'connecting' && (status.state === 'off' || status.state === 'expired') && s.conn === status.connection && (s.other ?? s.owner)) add = marked(v.ops, of((s.other ?? s.owner)!));
      if (status.state === 'connected' && (s.conn !== status.connection || s.link === 'off')) {
        Object.assign(change, { conn: status.connection, version: null, blocked: false, pulledAt: 0, failedAt: 0, waitMs: 0, tries: 0 } satisfies Partial<State>);
      }
      if (status.state === 'off' && s.other) {
        change.other = null;
        change.version = null;
        add = [];
        for (const op of v.ops) drop.add(op.id);
      }
      // A list without an owner has nothing recorded before its first sign-in.
      if (!s.owner && !s.other && (status.state === 'off' || s.link === 'off')) for (const id of [...v.ops.map((op) => op.id), ...v.stale]) drop.add(id);
      if (change.link !== s.link || change.visit !== undefined || change.conn !== undefined || change.other !== undefined || drop.size || (v.foreign && s.owner) || [...s.done].some((id) => v.stored.has(id))) await save(v, change, { drop, add });
    });
  }

  /** Someone is signed in, or was until it expired, and nobody knows who. */
  const unknown = (s: State) => (s.link === 'connected' || s.link === 'expired') && s.version === null;
  const live = (v: View, conn: number) => v.state.link === 'connected' && v.state.conn === conn && deps.isCurrent(conn);

  /** The account's whole list arrived. `sent`: the entries it includes. False: it doesn't count any more, or the person has to choose first. */
  const apply = (conn: number, list: List, sent: string[] = []) => step(async (v) => {
    if (!live(v, conn)) return false;
    const { keys, version, limit, id, name } = list;
    const fresh: Partial<State> = { applied: keys, version, limit, owner: { id, name }, other: null, blocked: false, pulledAt: now(), failedAt: 0, waitMs: 0, tries: 0 };
    const { owner, other } = v.state;
    if (!owner) {
      await save(v, { ...fresh, local: [] }, { add: [...union(v.list, of(list)), ...marked(v.ops, of(list))], drop: v.stale });
      return true;
    }
    if (owner.id !== id) {
      // Only what was changed since this account signed in is its own. The owner's changes wait for them.
      const own = v.ops.filter((op) => op.for === of(list) || op.for === visitor(v.state));
      const drop = [...v.stale, ...v.ops.filter((op) => !own.includes(op) && op.for !== of(owner)).map((op) => op.id)];
      await save(v, { other: list, version, pulledAt: now(), failedAt: 0, waitMs: 0, tries: 0 }, { drop, add: marked(own, of(list)) });
      return false;
    }
    const drop = new Set([...sent, ...v.stale, ...(other ? v.ops.filter((op) => op.for !== visitor(v.state)).map((op) => op.id) : [])]);
    const ops = [...v.ops.filter((op) => !drop.has(op.id)), ...v.held].sort(inOrder);
    const has = new Set(keys);
    const next = { ...v.state, ...fresh, local: v.state.local.filter((k) => !has.has(k)) };
    const before = shown(v.state, other ? v.held : v.ops);
    const after = new Set(shown(next, ops));
    const lost = before.filter((k) => !after.has(k)).length;
    await save(v, next, { drop, add: marked(ops, of(list)), ...(lost > BIG_LOSS && lost * 2 > before.length ? { backup: before } : {}) });
    return true;
  });

  const backoff = (tries: number) => Math.min(LONGEST_BACKOFF_MS, FIRST_WAIT_MS * 2 ** Math.min(tries, 10)) * (1 + Math.random() / 5);

  /** Waits longer each time. Never counts for a connection that is over. */
  async function failed(conn: number, atLeastMs = 0): Promise<void> {
    await step(async (v) => {
      if (!live(v, conn)) return;
      await save(v, { failedAt: now(), waitMs: Math.round(Math.min(MAX_WAIT_MS, Math.max(backoff(v.state.tries), atLeastMs))), tries: v.state.tries + 1 });
    });
  }

  async function troubled(conn: number, r: CallResult<unknown>): Promise<void> {
    if (!r.ok && r.kind === 'signed_out') {
      await observe();
      // Still connected: the next try finds out.
    }
    await failed(conn, !r.ok && r.kind === 'limited' ? r.retryAfter * 1000 : 0);
  }

  /** True when it isn't time to try yet. */
  async function once(): Promise<true | void> {
    if (stallLeft() > 0) return true;
    await observe();
    const { state } = await step((v) => v);
    const { conn } = state;
    if (waitLeft(state) > 0) return true;
    if (state.link !== 'connected' || (state.other && state.version !== null)) return;

    type Read = { myFavoriteEmotes?: unknown };
    let changed = state.version === null;
    if (!changed) {
      if (!deps.isCurrent(conn)) return;
      const r = await deps.call<Read>(HEAD, {}, conn);
      if (r.connection !== conn) return;
      const head = r.ok ? parseHead(r.data.myFavoriteEmotes) : null;
      if (!head) return troubled(conn, r);
      changed = head.version !== state.version || head.id !== state.owner?.id;
      if (!changed) {
        await step((v) => (live(v, conn) ? save(v, { owner: { id: head.id, name: head.name }, limit: head.limit, pulledAt: now(), failedAt: 0, waitMs: 0, tries: 0 }) : undefined));
      }
    }
    if (changed) {
      if (!deps.isCurrent(conn)) return;
      const r = await deps.call<Read>(READ, {}, conn);
      if (r.connection !== conn) return;
      const list = r.ok ? parseList(r.data.myFavoriteEmotes) : null;
      if (!list) return troubled(conn, r);
      if (!(await apply(conn, list))) return;
    }

    let size = BATCH;
    for (let calls = 0; ; calls++) {
      const batch = await step(async (v) => {
        if (!live(v, conn) || v.state.other) return null;
        const p = plan(v.state, v.ops);
        if (p.settled.size) await save(v, { local: p.local }, { drop: v.ops.filter((op) => p.settled.has(op.key)).map((op) => op.id) });
        const keys = p.remove.length ? p.remove.slice(0, size) : p.add.slice(0, Math.min(size, p.room));
        const wanted = new Set(keys);
        return { keys, removing: p.remove.length > 0, ids: v.ops.filter((op) => wanted.has(op.key)).map((op) => op.id) };
      });
      if (!batch?.keys.length || !deps.isCurrent(conn)) return;
      if (calls >= CALLS_PER_RUN) return failed(conn, PULL_EVERY_MS);
      const r = await deps.call<{ changeFavoriteEmotes?: unknown }>(batch.removing ? REMOVE : ADD, { keys: batch.keys }, conn);
      if (r.connection !== conn) return;
      if (r.ok) {
        const list = parseList(r.data.changeFavoriteEmotes);
        if (!list) return troubled(conn, r);
        if (!(await apply(conn, list, batch.ids))) return;
        size = Math.min(BATCH, size * 2);
      } else if (r.kind === 'error' && r.code === 'favorites_full' && !batch.removing) {
        await step((v) => (live(v, conn) ? save(v, { blocked: true }) : undefined));
        return;
      } else if (r.kind === 'error' && (r.code === 'bad_favorites' || r.code === 'too_many_keys') && batch.keys.length > 1) {
        size = Math.ceil(batch.keys.length / 2);
      } else if (r.kind === 'error' && r.code === 'bad_favorites') {
        const [key] = batch.keys as [string];
        await step((v) => (live(v, conn) ? save(v, batch.removing ? {} : { local: [...new Set([...v.state.local, key])] }, { drop: batch.ids }) : undefined));
      } else return troubled(conn, r);
    }
  }

  /** One at a time; asked again meanwhile, it runs once more after. */
  function sync(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    again = true;
    running ??= (async () => {
      const before = saves;
      let waited: true | void = undefined;
      try {
        while (again) {
          again = false;
          waited = await once();
        }
        // Nothing saved and still something to do: trying again at once would end the same way.
        if (!waited && (saves !== before || !unfinished(await step((v) => v)))) stall.tries = stall.ms = 0;
        else if (!waited) stalled();
      } catch {
        // The browser's storage failed: what is stored is whole.
        running = null;
        return retry();
      }
      running = null;
      if (stallLeft() > 0) timer ??= setTimeout(() => void sync(), stallLeft());
      else await arm().catch(retry);
    })();
    return running;
  }

  function stalled(): void {
    stall.at = now();
    stall.ms = Math.ceil(backoff(stall.tries++));
  }
  function stallLeft(): number {
    return stall.at > now() ? 0 : Math.max(0, stall.at + stall.ms - now());
  }
  /** After storage failed, when what is stored can't say whether there is something to do. */
  function retry(): void {
    stalled();
    clearTimeout(timer);
    timer = setTimeout(() => void sync(), stallLeft());
  }

  /** A saved time in the future means the clock was set back: then it is due. */
  function waitLeft(s: State): number {
    if (!s.failedAt || s.failedAt > now()) return 0;
    return Math.max(0, s.failedAt + Math.min(s.waitMs, MAX_WAIT_MS) - now());
  }

  function unfinished({ state, ops }: View): boolean {
    if (state.link !== 'connected') return false;
    if (state.version === null) return true;
    if (state.other) return false;
    const p = plan(state, ops);
    return state.failedAt > 0 || p.settled.size > 0 || p.remove.length > 0 || (p.add.length > 0 && p.room > 0);
  }

  /** Sets the next run if there is something to do. */
  async function arm(): Promise<void> {
    const v = await step((view) => view);
    if (running || timer !== undefined || !unfinished(v)) return;
    timer = setTimeout(() => void sync(), Math.max(SETTLE_MS, waitLeft(v.state), stallLeft()));
  }

  /** A tab saved something: put the list right if two writes crossed, then send it. */
  async function noticed(): Promise<void> {
    await step(async (v) => {
      if (!v.state.owner || v.state.other) return;
      const list = shown(v.state, v.ops);
      if (!same(list, v.list)) await local.set({ [FAVORITES_KEY]: list });
    }).catch(() => undefined);
    // A run under way does this itself when it ends.
    await arm();
  }

  async function wake(): Promise<void> {
    await observe();
    await noticed();
  }
  const accountChanged = async () => {
    await observe();
    const v = await step((view) => view);
    if (unfinished(v) && v.state.version === null) await sync();
    else await arm();
  };

  return {
    /** Call at the top level of the background: it listens at once, and goes on with what was left unfinished. */
    start(): Promise<void> {
      deps.changed.addListener((changes, area) => {
        if (area !== 'local') return;
        if (FAVORITES_KEY in changes || Object.entries(changes).some(([k, c]) => k.startsWith(FAVORITE_OP) && c.newValue !== undefined)) void noticed().catch(() => undefined);
      });
      return wake().catch(() => undefined);
    },

    /** A sign-in is under way: changes are recorded from here on. */
    onConnecting: () => observe().catch(() => undefined),
    onConnected: () => accountChanged().catch(retry),
    /** Signed out here, given up, or ended elsewhere: the favorites stay. */
    onDisconnected: () => accountChanged().catch(retry),

    /** The browser started, or the emote menu opened. */
    async refresh(): Promise<void> {
      try {
        const { state } = await step((v) => v);
        const age = now() - state.pulledAt;
        if (age >= 0 && age < PULL_EVERY_MS) return await arm();
        await sync();
      } catch {
        // Storage failed; the next one tries again.
      }
    },

    /** After `other_account`: the connected account's favorites, or those with this browser's added. */
    async chooseAccount(choice: 'theirs' | 'add'): Promise<void> {
      await step(async (v) => {
        const { other, link, conn, version: known } = v.state;
        if (!other || known === null || link !== 'connected' || !deps.isCurrent(conn)) return;
        const { id, name, keys, version, limit } = other;
        await save(v, { owner: { id, name }, other: null, applied: keys, version, limit, local: [], blocked: false },
          { backup: null, drop: [...v.stale, ...v.held.map((op) => op.id)], add: choice === 'add' ? union(v.list, of(other)) : [] });
      });
      await sync();
    },

    /** Adds back what a pull took away. */
    async restore(): Promise<void> {
      await step(async (v) => {
        const { owner, other } = v.state;
        if (!v.backup || !owner || other || unknown(v.state)) return;
        const on = new Set(shown(v.state, v.ops));
        const add = union(v.backup.filter((k) => !on.has(k)), of(owner)).map((op) => ({ ...op, n: v.count }));
        // Same number and time: the names keep the order.
        add.map((op) => op.id).sort().forEach((id, i) => (add[i]!.id = id));
        await save(v, {}, { add, backup: null });
      });
      await arm();
    },

    /** For the settings page. Holds no keys. */
    async state(): Promise<SyncState> {
      await observe();
      return step((v) => {
        const { state } = v;
        const p = plan(state, v.ops);
        const nobody = unknown(state);
        return {
          phase: state.link === 'connected' && state.other && !nobody ? 'other_account' : state.link,
          name: nobody ? null : ((state.link === 'expired' && state.other ? state.other : state.owner)?.name ?? null),
          otherName: nobody ? null : (state.other?.name ?? null),
          pending: p.add.length + p.remove.length,
          full: !!state.owner && !nobody && !p.remove.length && p.add.length > p.room,
          limit: state.limit,
          waiting: state.link === 'connected' && Math.max(waitLeft(state), stallLeft()) > 0,
          localOnly: p.local.length,
          canRestore: !state.other && !nobody && !!v.backup?.length,
        };
      });
    },
  };
}
