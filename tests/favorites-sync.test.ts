// The favorites sync between the tabs' store, a worker that can stop at any moment, and an account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallResult, Status } from '../src/background/account';
import { BACKUP_KEY, MAX_WAIT_MS, SYNC_KEY, createFavoritesSync } from '../src/background/favorites-sync';
import { FAVORITE_OP, FAVORITES_KEY, Store } from '../src/features/composer/store';

const ORIGIN = 'https://api.example.test';
const ULID = '01JD3M8Q5V7X2K9R4T6W8Y0ZAB';
const SNOW = '131462873641070001';
const NEVER = new Promise<never>(() => undefined);
const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `7tv:e${from + i}`);

type Changes = Record<string, { newValue?: unknown }>;

/** One browser's storage.local. Every reader gets a copy, so nobody shares objects. */
function browserStorage(data: Record<string, unknown> = {}) {
  const listeners = new Set<(c: Changes, area: string) => void>();
  const tell = (c: Changes) => void Promise.resolve().then(() => listeners.forEach((l) => l(structuredClone(c), 'local')));
  const area = {
    get: async (keys?: string | string[] | null) => {
      const names = keys == null ? Object.keys(data) : [keys].flat();
      return structuredClone(Object.fromEntries(names.filter((k) => k in data).map((k) => [k, data[k]])));
    },
    set: async (items: Record<string, unknown>) => {
      const changed: Changes = {};
      for (const [k, v] of Object.entries(structuredClone(items))) {
        if (JSON.stringify(data[k]) !== JSON.stringify(v)) changed[k] = { newValue: v };
        data[k] = v;
      }
      if (Object.keys(changed).length) tell(changed);
    },
    remove: async (keys: string | string[]) => {
      const gone = [keys].flat().filter((k) => k in data);
      for (const k of gone) delete data[k];
      if (gone.length) tell(Object.fromEntries(gone.map((k) => [k, {}])));
    },
  };
  return { data, area, listeners };
}

class Account {
  version = 1;
  limit = 1000;
  refuses = new Set<string>();
  constructor(readonly id: string, readonly name: string, public keys: string[] = []) {}
  change(add: string[], remove: string[]): string | null {
    if (add.length > 200 || remove.length > 200) return 'too_many_keys';
    if ([...add, ...remove].some((k) => this.refuses.has(k) || !/^(cyextv|7tv|bttv|ffz|twitch|kick):[A-Za-z0-9_-]{1,64}$/.test(k) || /^cyextv:.*\D/.test(k))) return 'bad_favorites';
    const next = [...new Set([...this.keys.filter((k) => !remove.includes(k)), ...add])];
    if (next.length > this.limit && add.length) return 'favorites_full';
    if (next.join() !== this.keys.join()) this.version++;
    this.keys = next;
    return null;
  }
}

type Sent = { kind: 'head' | 'read' | 'add' | 'remove'; keys: string[]; to: string };
type Instead =
  | { ok: true; data: unknown }
  | { ok: false; kind: 'offline' | 'signed_out' }
  | { ok: false; kind: 'limited'; retryAfter: number }
  | { ok: false; kind: 'error'; code: string };

/** One browser: its storage, its sign-in, and the worker, which `kill` ends where it stands. */
function device(data: Record<string, unknown> = {}) {
  const store = browserStorage(data);
  const sent: Sent[] = [];
  let status: Status = { state: 'off', connection: 0 };
  let account: Account | null = null;
  const d = {
    ...store,
    sent,
    /** Runs before the server gets the request; an answer from here replaces the server's. */
    before: null as null | ((s: Sent) => Promise<Instead | void> | Instead | void),
    /** Runs while the server's answer is on its way. */
    after: null as null | ((s: Sent) => Promise<void> | void),
    /** Runs between asking for a request and sending it. */
    gap: null as null | (() => Promise<void> | void),
    /** Counts the points a worker can be stopped at; it stops at `stopAt`. */
    points: 0,
    stopAt: -1,
    sync: null as unknown as ReturnType<typeof createFavoritesSync>,
    kill: () => {},
    wake() {
      d.kill();
      let dead = false;
      const mine: ((c: Changes, area: string) => void)[] = [];
      const point = (): Promise<void> => {
        if (!dead && d.points++ === d.stopAt) d.kill();
        return dead ? NEVER : Promise.resolve();
      };
      const alive = <T>(p: Promise<T>): Promise<T> => p.then((v) => (dead ? NEVER : v), (e) => (dead ? NEVER : Promise.reject(e)));
      d.kill = () => {
        dead = true;
        for (const l of mine) store.listeners.delete(l);
      };
      d.sync = createFavoritesSync({
        origin: ORIGIN,
        local: {
          get: (k) => (dead ? NEVER : alive(store.area.get(k))),
          set: async (items) => {
            await point();
            return alive(store.area.set(items));
          },
          remove: async (k) => {
            await point();
            return alive(store.area.remove(k));
          },
        },
        changed: {
          addListener: (l) => {
            mine.push(l);
            store.listeners.add(l);
          },
        },
        status: async () => (dead ? NEVER : { ...status }),
        isCurrent: (c) => status.state === 'connected' && status.connection === c,
        call: async <T,>(query: string, variables: Record<string, unknown>, expected: number): Promise<CallResult<T>> => {
          if (dead) return NEVER;
          await d.gap?.();
          const { connection } = status;
          if (status.state !== 'connected' || !account || connection !== expected) return { ok: false, kind: 'signed_out', connection };
          const to = account;
          const keys = (variables.keys as string[]) ?? [];
          const s: Sent = { kind: query.includes('add:') ? 'add' : query.includes('remove:') ? 'remove' : / keys /.test(query) ? 'read' : 'head', keys, to: to.id };
          sent.push(s);
          const instead = await d.before?.(s);
          if (instead) return { ...instead, connection } as CallResult<T>;
          const refused = s.kind === 'add' ? to.change(keys, []) : s.kind === 'remove' ? to.change([], keys) : null;
          const list = { accountId: to.id, accountName: to.name, version: to.version, limit: to.limit, ...(s.kind === 'head' ? {} : { keys: [...to.keys] }) };
          await d.after?.(s);
          await point();
          if (refused) return { ok: false, kind: 'error', code: refused, connection };
          return { ok: true, connection, data: { [s.kind === 'head' || s.kind === 'read' ? 'myFavoriteEmotes' : 'changeFavoriteEmotes']: list } as T };
        },
      });
      void d.sync.start();
    },
    connecting() {
      status = { state: 'connecting', connection: status.connection };
      return d.sync.onConnecting();
    },
    connect(to: Account) {
      account = to;
      status = { state: 'connected', connection: status.connection + 1 };
      return d.sync.onConnected();
    },
    /** Gives up a sign-in under way: no connection came of it. */
    cancel(back: 'off' | 'expired' = 'off') {
      status = { state: back, connection: status.connection };
      return d.sync.onDisconnected();
    },
    end(state: 'off' | 'expired') {
      status = { state, connection: status.connection + (state === 'off' ? 1 : 0) };
      return d.sync.onDisconnected();
    },
    tab() {
      const s = new Store(store.area);
      store.listeners.add((c) => {
        if (FAVORITES_KEY in c) s.changed(c);
      });
      return s;
    },
    list: () => data[FAVORITES_KEY] as string[],
    ops: () => Object.keys(data).filter((k) => k.startsWith(FAVORITE_OP)),
    uploads: () => sent.filter((s) => s.kind === 'add' || s.kind === 'remove'),
  };
  d.wake();
  return d;
}

const settle = (ms = 5000) => vi.advanceTimersByTimeAsync(ms);
const pause = (ms: number) => new Promise<void>((r) => void setTimeout(r, ms));
/** Past the minute between two reads, then a read. */
async function pull(d: ReturnType<typeof device>) {
  await settle(60_000);
  void d.sync.refresh();
  await settle();
}

beforeEach(() => void vi.useFakeTimers({ now: 1_798_900_000_000 }));
afterEach(() => void vi.useRealTimers());

async function connected(keys: string[], to: Account) {
  const d = device({ [FAVORITES_KEY]: keys });
  await settle();
  await d.connecting();
  await d.connect(to);
  await settle();
  return d;
}

describe('before anyone connects', () => {
  it('asks nothing and records nothing', async () => {
    const d = device({ [FAVORITES_KEY]: ['7tv:a'] });
    d.tab().setFavorite('7tv:b', true);
    await settle();
    await d.sync.refresh();
    expect(Object.keys(d.data)).toEqual([FAVORITES_KEY]);
    expect(d.sent).toEqual([]);
    expect(await d.sync.state()).toMatchObject({ phase: 'off', name: null, canRestore: false });
  });

  it('forgets what was recorded when the sign-in is given up', async () => {
    const d = device({ [FAVORITES_KEY]: ['7tv:a'] });
    await d.connecting();
    d.tab().setFavorite('7tv:a', false);
    await settle();
    expect(d.ops()).toHaveLength(1);
    await d.cancel();
    await settle();
    expect(d.ops()).toEqual([]);
    expect(d.list()).toEqual([]);
  });
});

describe('the first connection', () => {
  it('puts both lists together, the account’s first, and knows the name before it sends anything', async () => {
    const a = new Account('1', 'lumen_fox', ['ffz:9', '7tv:b']);
    const d = device({ [FAVORITES_KEY]: ['7tv:a', '7tv:b'] });
    const names: unknown[] = [];
    d.before = (s) => {
      if (s.kind === 'add') names.push((d.data[SYNC_KEY] as { owner: { name: string } }).owner.name);
    };
    await d.connecting();
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['ffz:9', '7tv:b', '7tv:a']);
    expect(d.list()).toEqual(a.keys);
    expect(names).toEqual(['lumen_fox']);
    expect(d.sent.map((s) => s.kind)).toEqual(['read', 'add']);
    expect(d.ops()).toEqual([]);
  });

  it('a favorite taken off while signing in stays off, though the account has it', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = device({ [FAVORITES_KEY]: ['7tv:a', '7tv:b'] });
    await d.connecting();
    d.tab().setFavorite('7tv:a', false);
    await settle();
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:b']);
    expect(d.list()).toEqual(['7tv:b']);
  });

  it('ranks the added ones below a change made while they are sent', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = device({ [FAVORITES_KEY]: ['7tv:a', '7tv:b'] });
    const tab = d.tab();
    d.before = async (s) => {
      if (s.kind !== 'add' || a.version > 1) return;
      tab.setFavorite('7tv:a', false);
      await pause(10);
    };
    void d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:b']);
    expect(d.list()).toEqual(['7tv:b']);
  });

  it('ranks the added ones below a change made before they could be sent', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = device({ [FAVORITES_KEY]: ['7tv:a', '7tv:b'] });
    d.before = (s) => (s.kind === 'add' ? { ok: false, kind: 'offline' } : undefined);
    await d.connect(a);
    d.tab().setFavorite('7tv:a', false);
    await settle(100);
    expect(d.list()).toEqual(['7tv:b']);
    d.before = null;
    await settle(60_000);
    expect(a.keys).toEqual(['7tv:b']);
  });
});

describe('the same account again', () => {
  it('does not bring back what was removed elsewhere', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected(['7tv:a', '7tv:b'], a);
    await d.end('off');
    a.change([], ['7tv:a']);
    d.tab().setFavorite('7tv:c', true);
    await settle();
    expect(d.list()).toEqual(['7tv:a', '7tv:b', '7tv:c']);
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:b', '7tv:c']);
    expect(d.list()).toEqual(a.keys);
  });

  it('keeps recording after the sign-in ended elsewhere, and sends nothing until the next one', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected(['7tv:a'], a);
    const calls = d.sent.length;
    await d.end('expired');
    d.tab().setFavorite('7tv:a', false);
    await settle(600_000);
    expect(d.sent).toHaveLength(calls);
    expect(await d.sync.state()).toMatchObject({ phase: 'expired', name: 'lumen_fox', pending: 1 });
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual([]);
  });

  it('ignores what was saved for another API', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:b']);
    const d = device({
      [FAVORITES_KEY]: ['7tv:a'],
      [SYNC_KEY]: { origin: 'https://other.example.test', link: 'connected', conn: 1, owner: { id: '1', name: 'lumen_fox' }, applied: ['7tv:x'], version: 1, limit: 1000 },
      [`${FAVORITE_OP}there`]: { key: '7tv:x', on: false, n: 1, at: 1, for: 'https://other.example.test|1' },
    });
    const before = structuredClone(d.data);
    await settle();
    expect(d.data).toEqual(before);
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:b', '7tv:a']);
    // And kept for it.
    expect(d.data[`${SYNC_KEY}:https://other.example.test`]).toEqual(before[SYNC_KEY]);
    expect(d.data[`${FAVORITE_OP}there`]).toEqual(before[`${FAVORITE_OP}there`]);
  });
});

describe('another account', () => {
  const setup = async () => {
    const first = new Account('1', 'lumen_fox');
    const second = new Account('2', 'nora_byte', ['ffz:1']);
    const d = await connected(['7tv:a', '7tv:b'], first);
    await d.end('off');
    d.tab().setFavorite('7tv:unsent', true);
    await settle();
    await d.connect(second);
    await settle();
    return { first, second, d };
  };

  it('sends nothing and asks', async () => {
    const { second, d } = await setup();
    expect(await d.sync.state()).toMatchObject({ phase: 'other_account', name: 'lumen_fox', otherName: 'nora_byte' });
    await pull(d);
    await settle(600_000);
    expect(d.uploads().filter((s) => s.to === '2')).toEqual([]);
    expect(second.keys).toEqual(['ffz:1']);
    expect(d.list()).toEqual(['7tv:a', '7tv:b', '7tv:unsent']);
  });

  it('theirs: the account’s list takes over, with what was changed since it connected', async () => {
    const { first, second, d } = await setup();
    d.tab().setFavorite('7tv:new', true);
    await settle();
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(second.keys).toEqual(['ffz:1', '7tv:new']);
    expect(d.list()).toEqual(second.keys);
    expect(d.ops()).toEqual([]);
    expect(first.keys).toEqual(['7tv:a', '7tv:b']);
    expect(await d.sync.state()).toMatchObject({ phase: 'connected', name: 'nora_byte', canRestore: false });
  });

  it('add: the ones on this device go to it as well', async () => {
    const { first, second, d } = await setup();
    await d.sync.chooseAccount('add');
    await settle();
    expect(second.keys).toEqual(['ffz:1', '7tv:a', '7tv:b', '7tv:unsent']);
    expect(d.list()).toEqual(second.keys);
    expect(d.ops()).toEqual([]);
    // Dropped with the choice: the first account gets nothing of it later.
    await d.end('off');
    await d.connect(first);
    await settle();
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(first.keys).toEqual(['7tv:a', '7tv:b']);
  });

  it('asks again after a restart, and the first account goes on unasked', async () => {
    const { first, second, d } = await setup();
    d.wake();
    await settle();
    expect((await d.sync.state()).phase).toBe('other_account');
    await d.end('off');
    await d.connect(first);
    await settle();
    expect(await d.sync.state()).toMatchObject({ phase: 'connected', name: 'lumen_fox', otherName: null });
    expect(first.keys).toEqual(['7tv:a', '7tv:b', '7tv:unsent']);
    expect(second.keys).toEqual(['ffz:1']);
    expect(d.list()).toEqual(first.keys);
    expect(d.ops()).toEqual([]);
  });

  it.each(['off', 'expired'] as const)('the owner’s unsent changes outlive visits that end (%s) without a choice; the visitors’ own do not', async (end) => {
    const { first, second, d } = await setup();
    const third = new Account('3', 'ember_owl');
    const tab = d.tab();
    await settle(0);
    tab.setFavorite('ffz:whileAsked', true);
    await settle();
    await d.end(end);
    await d.connecting();
    await d.connect(third);
    await settle();
    expect((await d.sync.state()).otherName).toBe('ember_owl');
    await d.end(end);
    // Their own list is on screen again, or still is.
    expect(d.list()).toContain('7tv:unsent');
    await d.connecting();
    await d.connect(first);
    await settle();
    expect(first.keys).toEqual(['7tv:a', '7tv:b', '7tv:unsent']);
    expect(d.list()).toEqual(first.keys);
    expect(d.ops()).toEqual([]);
    expect(second.keys).toEqual(['ffz:1']);
    expect(third.keys).toEqual([]);
  });

  it('choosing drops the owner’s unsent changes at once', async () => {
    const { first, d } = await setup();
    expect(d.ops()).toHaveLength(1);
    await d.sync.chooseAccount('theirs');
    expect(d.ops()).toEqual([]);
    await d.end('off');
    await d.connect(first);
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(first.keys).toEqual(['7tv:a', '7tv:b']);
  });

  it('a removal not sent yet waits as well', async () => {
    const first = new Account('1', 'lumen_fox');
    const d = await connected(['7tv:a', '7tv:b'], first);
    await d.end('off');
    d.tab().setFavorite('7tv:a', false);
    await settle();
    await d.connect(new Account('2', 'nora_byte', ['7tv:a']));
    await settle();
    await d.end('off');
    await d.connect(first);
    await settle();
    expect(first.keys).toEqual(['7tv:b']);
    expect(d.list()).toEqual(['7tv:b']);
  });
});

describe('before the connected account is known', () => {
  /** `who` signs in, but the account can't be read. */
  const unread = async (d: ReturnType<typeof device>, who: Account) => {
    d.before = () => ({ ok: false, kind: 'offline' });
    await d.connecting();
    await d.connect(who);
  };
  const setup = async () => {
    const first = new Account('1', 'lumen_fox');
    const second = new Account('2', 'nora_byte');
    const d = await connected(['7tv:a'], first);
    await d.end('off');
    await settle();
    return { first, second, d };
  };
  const change = async (d: ReturnType<typeof device>, key: string) => {
    d.tab().setFavorite(key, true);
    await settle(100);
  };

  it('shows no name, and a change goes to the owner once it is them', async () => {
    const { first, d } = await setup();
    await change(d, '7tv:signedOut');
    await unread(d, first);
    expect(await d.sync.state()).toMatchObject({ phase: 'connected', name: null, otherName: null, canRestore: false });
    await change(d, '7tv:early');
    expect(d.list()).toEqual(['7tv:a', '7tv:signedOut', '7tv:early']);
    d.before = null;
    await settle(60_000);
    expect(first.keys).toEqual(['7tv:a', '7tv:signedOut', '7tv:early']);
    expect((await d.sync.state()).name).toBe('lumen_fox');
  });

  it('a change goes to the other account once it is that one, after the question', async () => {
    const { first, second, d } = await setup();
    await change(d, '7tv:signedOut');
    await unread(d, second);
    await change(d, '7tv:early');
    d.before = null;
    await settle(60_000);
    expect((await d.sync.state()).phase).toBe('other_account');
    expect(second.keys).toEqual([]);
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(second.keys).toEqual(['7tv:early']);
    expect(first.keys).toEqual(['7tv:a']);
  });

  it.each(['off', 'expired'] as const)('what was changed then never goes to the owner; what was changed before, and after it ended with a sign-out (%s), does', async (end) => {
    const { first, second, d } = await setup();
    await change(d, '7tv:own');
    await unread(d, second);
    await change(d, 'ffz:visit');
    await d.end(end);
    expect((await d.sync.state()).name).toBe(end === 'off' ? 'lumen_fox' : null);
    await change(d, 'ffz:after');
    d.wake();
    d.before = null;
    await d.connecting();
    await change(d, '7tv:back');
    await d.connect(first);
    await settle(60_000);
    expect(first.keys).toEqual(['7tv:a', '7tv:own', ...(end === 'off' ? ['ffz:after'] : []), '7tv:back']);
    expect(second.keys).toEqual([]);
    expect(d.list()).toEqual(first.keys);
    expect(d.ops()).toEqual([]);
  });

  it('30 favorites added signed out after a visit are the owner’s', async () => {
    const { first, second, d } = await setup();
    await d.connecting();
    await d.connect(second);
    await settle();
    await change(d, 'ffz:visit');
    await d.end('off');
    for (const key of many(30)) await change(d, key);
    expect(await d.sync.state()).toMatchObject({ phase: 'off', name: 'lumen_fox', otherName: null, pending: 30 });
    await d.connecting();
    await settle();
    await d.connect(first);
    await settle();
    expect(first.keys).toEqual(['7tv:a', ...many(30)]);
    expect(d.list()).toEqual(first.keys);
    expect(second.keys).toEqual([]);
  });

  it('with the question open and the sign-in expired, the visitor’s name is shown and changes are theirs', async () => {
    const { first, second, d } = await setup();
    await d.connecting();
    await d.connect(second);
    await settle();
    await d.end('expired');
    expect(await d.sync.state()).toMatchObject({ phase: 'expired', name: 'nora_byte' });
    await change(d, 'ffz:one');
    await d.connecting();
    await change(d, 'ffz:two');
    await d.cancel('expired');
    await d.connecting();
    await d.connect(second);
    await settle();
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(second.keys).toEqual(['ffz:one', 'ffz:two']);
    await d.end('off');
    await d.connect(first);
    await settle();
    await d.sync.chooseAccount('theirs');
    await settle();
    expect(first.keys).toEqual(['7tv:a']);
  });

  it('a sign-in given up after an unknown visit leaves its changes with the owner', async () => {
    const { first, second, d } = await setup();
    await unread(d, second);
    await change(d, 'ffz:visit');
    await d.end('off');
    await d.connecting();
    await change(d, '7tv:givenUp');
    await d.cancel();
    d.before = null;
    await d.connecting();
    await d.connect(first);
    await settle(60_000);
    expect(first.keys).toEqual(['7tv:a', '7tv:givenUp']);
  });

  it('the copy to restore from is the owner’s again after a visit', async () => {
    const first = new Account('1', 'lumen_fox', many(40));
    const d = await connected([], first);
    first.change([], many(40));
    await pull(d);
    await d.end('off');
    await d.connect(new Account('2', 'nora_byte'));
    await settle();
    expect((await d.sync.state()).canRestore).toBe(false);
    await d.end('off');
    expect((await d.sync.state()).canRestore).toBe(true);
    await d.sync.restore();
    await d.connect(first);
    await settle();
    expect(first.keys).toEqual(many(40));
  });

  it('while a sign-in is under way: the owner’s if it is given up, never the owner’s if someone else finished it', async () => {
    const { first, second, d } = await setup();
    await d.connecting();
    await change(d, '7tv:givenUp');
    await d.cancel();
    d.before = () => ({ ok: false, kind: 'offline' });
    await d.connecting();
    await change(d, 'ffz:visit');
    await d.connect(second);
    await d.end('off');
    d.before = null;
    await d.connect(first);
    await settle(60_000);
    expect(first.keys).toEqual(['7tv:a', '7tv:givenUp']);
    expect(second.keys).toEqual([]);
  });

  it('the owner’s unsent changes outlive further sign-ins of theirs', async () => {
    const { first, d } = await setup();
    for (const key of ['7tv:one', '7tv:two']) {
      d.before = (s) => (s.kind === 'add' ? { ok: false, kind: 'offline' } : undefined);
      await d.connecting();
      await change(d, key);
      await d.connect(first);
      await settle(100);
      await d.end('off');
    }
    d.before = null;
    await d.connect(first);
    await settle();
    expect(first.keys).toEqual(['7tv:a', '7tv:one', '7tv:two']);
  });
});

describe('while it is connected', () => {
  it('two devices: each gets the other’s changes, in the account’s order', async () => {
    const a = new Account('1', 'lumen_fox');
    const one = await connected(['7tv:a', '7tv:b'], a);
    const two = await connected(['bttv:c'], a);
    one.tab().setFavorite('7tv:a', false);
    two.tab().setFavorite('twitch:d', true);
    await settle();
    await pull(one);
    await pull(two);
    expect(a.keys).toEqual(['7tv:b', 'bttv:c', 'twitch:d']);
    expect(one.list()).toEqual(a.keys);
    expect(two.list()).toEqual(a.keys);
  });

  it('asks for the version first, for the keys only when it differs, and at most once a minute', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    d.sent.length = 0;
    await d.sync.refresh();
    expect(d.sent).toEqual([]);
    await pull(d);
    expect(d.sent.map((s) => s.kind)).toEqual(['head']);
    a.change(['7tv:b'], []);
    await pull(d);
    expect(d.sent.map((s) => s.kind)).toEqual(['head', 'head', 'read']);
    // A lower one is different too.
    a.version = 1;
    a.keys = ['7tv:z'];
    await pull(d);
    expect(d.list()).toEqual(['7tv:z']);
  });

  it('its own writes start nothing new', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    d.sent.length = 0;
    d.tab().setFavorite('7tv:b', true);
    await settle();
    expect(d.sent.map((s) => s.kind)).toEqual(['head', 'add']);
    const before = structuredClone(d.data);
    const points = d.points;
    await settle(3_600_000);
    expect(d.sent).toHaveLength(2);
    expect(d.points).toBe(points);
    expect(d.data).toEqual(before);
  });

  it('keeps a change made while an earlier one of the same emote is being sent', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected([], a);
    const tab = d.tab();
    d.after = async (s) => {
      if (s.kind !== 'add') return;
      d.after = null;
      tab.setFavorite('7tv:a', false);
      tab.setFavorite('7tv:b', true);
      await pause(10);
    };
    tab.setFavorite('7tv:a', true);
    await settle();
    expect(a.keys).toEqual(['7tv:b']);
    expect(d.list()).toEqual(['7tv:b']);
  });

  it('keeps a change made during a pull', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a', '7tv:b']);
    const d = await connected([], a);
    const tab = d.tab();
    a.change(['7tv:c'], []);
    d.after = async (s) => {
      if (s.kind !== 'read') return;
      d.after = null;
      tab.setFavorite('7tv:b', false);
      await pause(10);
    };
    await pull(d);
    expect(a.keys).toEqual(['7tv:a', '7tv:c']);
    expect(d.list()).toEqual(a.keys);
  });

  it('two tabs writing at the same moment both count', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    const [one, two] = [d.tab(), d.tab()];
    await settle(0);
    one.setFavorite('7tv:b', true);
    two.setFavorite('7tv:a', false);
    await settle();
    expect(a.keys).toEqual(['7tv:b']);
    expect(d.list()).toEqual(['7tv:b']);
  });

  it('a local list that is gone or damaged removes nothing', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a', '7tv:b']);
    const d = await connected([], a);
    await d.area.set({ [FAVORITES_KEY]: 'broken' });
    await settle();
    expect(d.list()).toEqual(['7tv:a', '7tv:b']);
    d.kill();
    delete d.data[FAVORITES_KEY];
    d.wake();
    await pull(d);
    expect(d.list()).toEqual(['7tv:a', '7tv:b']);
    expect(d.uploads()).toEqual([]);
  });

  it.each([
    ['no list', {}],
    ['no version', { accountId: '1', accountName: 'lumen_fox', limit: 1000, keys: [] }],
    ['no account', { accountName: 'lumen_fox', version: 9, limit: 1000, keys: [] }],
    ['odd keys', { accountId: '1', accountName: 'lumen_fox', version: 9, limit: 1000, keys: ['7tv:a', 5] }],
    ['the keys missing', { accountId: '1', accountName: 'lumen_fox', version: 9, limit: 1000, keys: null }],
  ])('an answer with %s is not applied', async (_, answer) => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    a.change(['7tv:b'], []);
    d.before = (s) => (s.kind === 'read' ? { ok: true, data: { myFavoriteEmotes: answer } } : undefined);
    await settle(60_000);
    await d.sync.refresh();
    expect(d.list()).toEqual(['7tv:a']);
    expect((await d.sync.state()).waiting).toBe(true);
  });

  it('setFavorite does what the tile said, whatever happened to it meanwhile', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    const tab = d.tab();
    await settle(0);
    a.change([], ['7tv:a']);
    await pull(d);
    expect(tab.isFavorite('7tv:a')).toBe(false);
    // The tile still showed it as a favorite.
    tab.setFavorite('7tv:a', false);
    await settle();
    expect(d.list()).toEqual([]);
    expect(a.keys).toEqual([]);
  });
});

describe('limits', () => {
  it('sends removals first and on their own, then at most 200 at once', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:old']);
    const d = await connected([], a);
    await d.end('off');
    const tab = d.tab();
    for (const k of many(450)) tab.setFavorite(k, true);
    tab.setFavorite('7tv:old', false);
    await settle();
    d.sent.length = 0;
    await d.connect(a);
    await settle();
    expect(d.uploads().map((s) => [s.kind, s.keys.length])).toEqual([['remove', 1], ['add', 200], ['add', 200], ['add', 50]]);
    expect(a.keys).toEqual(many(450));
  });

  it('1.000: fills the room oldest first, shows the rest, stops, and goes on once there is room', async () => {
    const a = new Account('1', 'lumen_fox', many(990, 5000));
    const d = await connected(many(25), a);
    expect(a.keys.slice(990)).toEqual(many(10));
    expect(d.list()).toHaveLength(1015);
    expect(await d.sync.state()).toMatchObject({ full: true, pending: 15, limit: 1000 });
    const calls = d.sent.length;
    await settle(3_600_000);
    d.wake();
    await settle();
    expect(d.sent).toHaveLength(calls);
    // Room made here.
    d.tab().setFavorite('7tv:e5000', false);
    await settle();
    expect(a.keys.at(-1)).toBe('7tv:e10');
    // Room made elsewhere, seen by the next pull.
    a.change([], many(20, 5001));
    await pull(d);
    expect(await d.sync.state()).toMatchObject({ full: false, pending: 0 });
    expect(a.keys).toEqual(d.list());
  });

  it('a full account whose list does not show it: no retrying, nothing lost', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    d.before = (s) => (s.kind === 'add' ? { ok: false, kind: 'error', code: 'favorites_full' } : undefined);
    d.tab().setFavorite('7tv:b', true);
    await settle();
    expect(d.uploads()).toHaveLength(1);
    await settle(3_600_000);
    expect(d.uploads()).toHaveLength(1);
    expect(await d.sync.state()).toMatchObject({ full: true, pending: 1 });
    expect(d.list()).toEqual(['7tv:a', '7tv:b']);
    d.before = null;
    d.tab().setFavorite('7tv:a', false);
    await settle();
    expect(a.keys).toEqual(['7tv:b']);
  });

  it('keys the account cannot take stay here, survive pulls and do not hold up the others', async () => {
    const a = new Account('1', 'lumen_fox');
    a.refuses = new Set(['7tv:e77', '7tv:e301']);
    const odd = ['newcomer:1', `cyextv:${ULID}`, '7tv:with space'];
    const d = await connected([...odd, ...many(400)], a);
    await settle(600_000);
    expect(new Set(a.keys)).toEqual(new Set(many(400).filter((k) => !a.refuses.has(k))));
    expect(d.uploads().flatMap((s) => s.keys).filter((k) => odd.includes(k))).toEqual([]);
    expect(await d.sync.state()).toMatchObject({ localOnly: 5, pending: 0 });
    a.change(['ffz:1'], []);
    await pull(d);
    expect(new Set(d.list())).toEqual(new Set([...a.keys, ...odd, ...a.refuses]));
    expect(d.ops()).toEqual([]);
    const calls = d.uploads().length;
    d.tab().setFavorite('newcomer:1', false);
    await settle();
    expect(d.list()).not.toContain('newcomer:1');
    await pull(d);
    expect(d.list()).not.toContain('newcomer:1');
    expect(d.uploads()).toHaveLength(calls);
  });
});

describe('moved emote IDs', () => {
  it('sends the new one; what another tab removed stays removed', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected([`cyextv:${ULID}`, '7tv:a', '7tv:b'], a);
    expect(a.keys).toEqual(['7tv:a', '7tv:b']);
    // This one doesn't hear of the other tab's change.
    const late = new Store(d.area);
    await late.ready;
    d.tab().setFavorite('7tv:a', false);
    await settle();
    await late.remapIds(new Map([[ULID, SNOW]]));
    await settle();
    expect(a.keys).toEqual(['7tv:b', `cyextv:${SNOW}`]);
    expect(d.list()).toEqual(a.keys);
    await late.remapIds(new Map([[ULID, SNOW]]));
    expect(d.ops()).toEqual([]);
  });

  it('a removal not written yet is moved as well', async () => {
    const a = new Account('1', 'lumen_fox', [`cyextv:${SNOW}`]);
    const d = await connected([`cyextv:${ULID}`], a);
    const set = d.area.set;
    const tab = d.tab();
    await settle(0);
    d.area.set = async () => Promise.reject(new Error('full'));
    tab.setFavorite(`cyextv:${SNOW}`, false);
    tab.setFavorite(`cyextv:${ULID}`, false);
    await settle(0);
    d.area.set = set;
    await tab.remapIds(new Map([[ULID, SNOW]]));
    await settle();
    expect(a.keys).toEqual([]);
    expect(d.list()).toEqual([]);
  });

  it('writes nothing over a list it could not read', async () => {
    const d = device({ [FAVORITES_KEY]: ['7tv:a', `cyextv:${ULID}`] });
    const tab = new Store({ ...d.area, get: async () => Promise.reject(new Error('busy')) });
    await expect(tab.remapIds(new Map([[ULID, SNOW]]))).rejects.toThrow('busy');
    expect(d.list()).toEqual(['7tv:a', `cyextv:${ULID}`]);
  });
});

describe('trouble', () => {
  it('offline: keeps everything, waits longer each time, and goes on after a restart', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const d = await connected([], a);
    const times: number[] = [];
    d.before = () => {
      times.push(Date.now());
      return { ok: false, kind: 'offline' };
    };
    const tab = d.tab();
    tab.setFavorite('7tv:b', true);
    tab.setFavorite('7tv:a', false);
    await settle(3_600_000);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(gaps[1]!).toBeGreaterThan(gaps[0]!);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(6 * 60_000);
    expect(times.length).toBeLessThan(25);
    expect(d.list()).toEqual(['7tv:b']);
    d.before = null;
    d.wake();
    await settle(MAX_WAIT_MS);
    expect(a.keys).toEqual(['7tv:b']);
  });

  const QUOTA = async () => Promise.reject(new Error('full'));

  it.each(['a change to send', 'the first read'])('writes that fail (%s) do not become a request a second, and it goes on once they work', async (what) => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected(['7tv:a'], a);
    const { set } = d.area;
    if (what === 'the first read') {
      await d.end('off');
      a.change(['7tv:b'], []);
      d.before = () => void (d.area.set = QUOTA);
      await d.connecting();
      void d.connect(a);
    } else {
      d.tab().setFavorite('7tv:b', true);
      await settle(100);
      d.area.set = QUOTA;
    }
    d.sent.length = 0;
    await settle(600_000);
    // The menu opens now and then.
    for (let i = 0; i < 20; i++) await d.sync.refresh();
    expect(d.sent.length).toBeGreaterThan(3);
    expect(d.sent.length).toBeLessThan(20);
    d.before = null;
    d.area.set = set;
    await settle(400_000);
    expect(a.keys).toEqual(['7tv:a', '7tv:b']);
    expect(d.list()).toEqual(a.keys);
    // Back to normal speed.
    d.tab().setFavorite('7tv:c', true);
    await settle();
    expect(a.keys).toContain('7tv:c');
  });

  it.each([true, false])('a sign-in that could not be noted is noted once writes work (menu opened meanwhile: %s)', async (menu) => {
    const a = new Account('1', 'lumen_fox');
    const d = device({ [FAVORITES_KEY]: ['7tv:a'] });
    await settle();
    const { set } = d.area;
    d.area.set = QUOTA;
    void d.connect(a);
    await settle(60_000);
    // Opening the menu meanwhile doesn't call it off.
    if (menu) await d.sync.refresh();
    expect(d.sent).toEqual([]);
    d.area.set = set;
    await settle(300_000);
    expect(a.keys).toEqual(['7tv:a']);
  });

  it('a new sign-in does not wait for an earlier failure once writes work', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:b']);
    const d = await connected(['7tv:a'], a);
    const { set } = d.area;
    d.tab().setFavorite('7tv:c', true);
    await settle(100);
    d.area.set = QUOTA;
    await settle(600_000);
    d.area.set = set;
    await d.end('off');
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:b', '7tv:a', '7tv:c']);
  });

  it('a sign-in that cannot be read is asked for less and less', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected(['7tv:a'], a);
    d.kill();
    d.tab().setFavorite('7tv:b', true);
    await settle(100);
    let reads = 0;
    const sync = createFavoritesSync({
      origin: ORIGIN,
      local: { ...d.area, get: (k) => (reads++, d.area.get(k)) },
      changed: { addListener: () => {} },
      status: async () => ({ state: 'off', connection: 0, problem: 'storage' }),
      isCurrent: () => false,
      call: async () => ({ ok: false, kind: 'error', code: 'storage', connection: 0 }),
    });
    await sync.start();
    await settle(600_000);
    expect(reads).toBeLessThan(60);
    expect(d.ops()).toHaveLength(1);
  });

  it('waits as long as the server says, up to a cap', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected([], a);
    d.before = () => ({ ok: false, kind: 'limited', retryAfter: 999_999 });
    d.tab().setFavorite('7tv:b', true);
    await settle();
    const calls = d.sent.length;
    d.before = null;
    await settle(MAX_WAIT_MS - 60_000);
    await d.sync.refresh();
    expect(d.sent).toHaveLength(calls);
    await settle(120_000);
    expect(a.keys).toEqual(['7tv:b']);
  });

  it('times saved in the future are due', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected([], a);
    const later = Date.now() + 10 * 365 * 86_400_000;
    d.kill();
    Object.assign(d.data[SYNC_KEY] as object, { pulledAt: later, failedAt: later, waitMs: 1e15 });
    a.change(['7tv:b'], []);
    d.wake();
    await d.sync.refresh();
    expect(d.list()).toEqual(['7tv:b']);
  });

  it('an answer for a connection that is over changes nothing', async () => {
    const a = new Account('1', 'lumen_fox', ['7tv:a']);
    const b = new Account('2', 'nora_byte', ['ffz:1']);
    const d = await connected([], a);
    a.change(['7tv:late'], []);
    d.after = async (s) => {
      if (s.kind !== 'read') return;
      d.after = null;
      void d.end('off');
      void d.connect(b);
      await pause(50);
    };
    await pull(d);
    expect(d.list()).toEqual(['7tv:a']);
    expect((await d.sync.state()).phase).toBe('other_account');
    expect(d.uploads()).toEqual([]);
  });

  it('sends nothing planned for one account as another that signed in right before the request', async () => {
    const a = new Account('1', 'lumen_fox');
    const b = new Account('2', 'nora_byte');
    const d = await connected([], a);
    let asked = 0;
    d.gap = async () => {
      // The second is the upload, after the version was read.
      if (++asked !== 2) return;
      void d.end('off');
      void d.connect(b);
      await pause(50);
    };
    d.tab().setFavorite('7tv:a', true);
    await settle(60_000);
    expect(asked).toBeGreaterThan(2);
    expect(b.keys).toEqual([]);
    expect(d.uploads()).toEqual([]);
    expect((await d.sync.state()).phase).toBe('other_account');
    await d.end('off');
    await d.connect(a);
    await settle();
    expect(a.keys).toEqual(['7tv:a']);
  });

  it('runs one request at a time', async () => {
    const a = new Account('1', 'lumen_fox');
    const d = await connected([], a);
    let open = 0;
    let most = 0;
    d.before = async () => {
      most = Math.max(most, ++open);
      await pause(20);
      open--;
    };
    await settle(60_000);
    const tab = d.tab();
    for (const k of many(5)) {
      tab.setFavorite(k, true);
      void d.sync.refresh();
      await settle(7);
    }
    await settle();
    expect(most).toBe(1);
    expect(a.keys).toEqual(many(5));
  });
});

describe('a copy before a big loss', () => {
  it('is kept when a pull takes more than 20 and more than half, and restoring only adds', async () => {
    const a = new Account('1', 'lumen_fox', many(40));
    const d = await connected([], a);
    a.change(['ffz:new'], many(30));
    await pull(d);
    expect(d.list()).toEqual([...many(10, 30), 'ffz:new']);
    expect((await d.sync.state()).canRestore).toBe(true);
    d.wake();
    await d.sync.restore();
    await settle();
    expect(a.keys).toEqual([...many(10, 30), 'ffz:new', ...many(30)]);
    expect(d.list()).toEqual(a.keys);
    expect(d.uploads().map((s) => s.kind)).toEqual(['add']);
    expect((await d.sync.state()).canRestore).toBe(false);
  });

  it.each([[20, 30], [30, 60]])('is not kept for %i of %i', async (gone, of) => {
    const a = new Account('1', 'lumen_fox', many(of));
    const d = await connected([], a);
    a.change([], many(gone));
    await pull(d);
    expect(d.list()).toHaveLength(of - gone);
    expect((await d.sync.state()).canRestore).toBe(false);
  });

  it('never goes to another account', async () => {
    const a = new Account('1', 'lumen_fox', many(40));
    const b = new Account('2', 'nora_byte');
    const d = await connected([], a);
    a.change([], many(40));
    await pull(d);
    expect(d.data[BACKUP_KEY]).toBeTruthy();
    await d.end('off');
    await d.connect(b);
    await d.sync.restore();
    await d.sync.chooseAccount('theirs');
    await d.sync.restore();
    await settle();
    expect(b.keys).toEqual([]);
    expect(d.data[BACKUP_KEY]).toBeNull();
  });
});

describe('a worker stopped at any point', () => {
  /** Runs `scenario` once per point the worker can stop at: before each write and after each answer. */
  async function everywhere(scenario: (stopAt: number) => Promise<number>) {
    const points = await scenario(-1);
    expect(points).toBeGreaterThan(3);
    for (let i = 0; i < points; i++) await scenario(i);
  }
  const restart = async (d: ReturnType<typeof device>) => {
    await settle(10_000);
    const { points } = d;
    d.stopAt = -1;
    d.wake();
    await settle(MAX_WAIT_MS);
    return points;
  };

  it('first connection, with a change made meanwhile', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox', ['ffz:1', '7tv:e0']);
      a.refuses = new Set(['7tv:e2']);
      const d = device({ [FAVORITES_KEY]: [...many(4), 'newcomer:1'] });
      await settle(0);
      d.stopAt = stopAt;
      void d.connecting();
      await settle(100);
      // Stopped before the sign-in was noted, there is nothing to record for yet.
      const noted = 'favoritesFor' in d.data;
      if (noted) d.tab().setFavorite('7tv:e0', false);
      await settle(100);
      void d.connect(a);
      const points = await restart(d);
      const want = ['ffz:1', ...(noted ? [] : ['7tv:e0']), '7tv:e1', '7tv:e3'];
      expect(new Set(a.keys), at).toEqual(new Set(want));
      expect(d.list().slice(0, want.length), at).toEqual(a.keys);
      expect(d.list().slice(want.length).sort(), at).toEqual(['7tv:e2', 'newcomer:1']);
      expect(d.ops(), at).toEqual([]);
      return points;
    });
  });

  it('sending changes while another device removes one', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox', many(5));
      const d = await connected([], a);
      d.points = 0;
      d.stopAt = stopAt;
      a.change([], ['7tv:e1']);
      const tab = d.tab();
      tab.setFavorite('7tv:e0', false);
      tab.setFavorite('bttv:new', true);
      const points = await restart(d);
      expect(a.keys, at).toEqual(['7tv:e2', '7tv:e3', '7tv:e4', 'bttv:new']);
      expect(d.list(), at).toEqual(a.keys);
      expect(d.ops(), at).toEqual([]);
      return points;
    });
  });

  it('choosing to add to another account', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox');
      const b = new Account('2', 'nora_byte', ['ffz:1']);
      const d = await connected(['7tv:a'], a);
      await d.end('off');
      d.points = 0;
      d.stopAt = stopAt;
      void d.connect(b);
      await settle(100);
      void d.sync.chooseAccount('add');
      const points = await restart(d);
      // Stopped before the choice was saved, it is asked again.
      if ((await d.sync.state()).phase === 'other_account') {
        expect(b.keys, at).toEqual(['ffz:1']);
        await d.sync.chooseAccount('add');
        await settle();
      }
      expect(a.keys, at).toEqual(['7tv:a']);
      expect(b.keys, at).toEqual(['ffz:1', '7tv:a']);
      expect(d.list(), at).toEqual(b.keys);
      return points;
    });
  });

  it('a visit by someone unknown, then the owner again', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox');
      const b = new Account('2', 'nora_byte');
      const d = await connected(['7tv:a'], a);
      await d.end('off');
      d.tab().setFavorite('7tv:own', true);
      await settle(100);
      d.points = 0;
      d.stopAt = stopAt;
      d.before = () => ({ ok: false, kind: 'offline' });
      void d.connect(b);
      await settle(100);
      // A worker that stopped is woken by the next thing that happens.
      if (stopAt >= 0 && d.points > stopAt) d.wake();
      await settle(100);
      d.tab().setFavorite('ffz:visit', true);
      await settle(100);
      void d.end('off');
      await settle(100);
      d.before = null;
      void d.connect(a);
      const points = await restart(d);
      expect(a.keys, at).toEqual(['7tv:a', '7tv:own']);
      expect(b.keys, at).toEqual([]);
      expect(d.list(), at).toEqual(a.keys);
      return points;
    });
  });

  it('a visit that ends without a choice, then the owner again', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox');
      const b = new Account('2', 'nora_byte', ['ffz:1']);
      const d = await connected(['7tv:a'], a);
      await d.end('off');
      d.tab().setFavorite('7tv:own', true);
      await settle(100);
      d.points = 0;
      d.stopAt = stopAt;
      void d.connect(b);
      await settle(100);
      void d.end('off');
      await settle(100);
      void d.connect(a);
      const points = await restart(d);
      expect(a.keys, at).toEqual(['7tv:a', '7tv:own']);
      expect(b.keys, at).toEqual(['ffz:1']);
      expect(d.list(), at).toEqual(a.keys);
      expect(d.ops(), at).toEqual([]);
      return points;
    });
  });

  it('a pull with a big loss always leaves the copy', async () => {
    await everywhere(async (stopAt) => {
      const at = `stopped at ${stopAt}`;
      const a = new Account('1', 'lumen_fox', many(40));
      const d = await connected([], a);
      await settle(60_000);
      a.change([], many(40));
      d.points = 0;
      d.stopAt = stopAt;
      d.tab().setFavorite('7tv:x', true);
      void d.sync.refresh();
      const points = await restart(d);
      await pull(d);
      expect(d.list(), at).toEqual(['7tv:x']);
      expect((await d.sync.state()).canRestore, at).toBe(true);
      return points;
    });
  });
});
