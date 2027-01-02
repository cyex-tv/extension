// Favorite sync from the outside: a hostile server, forged entries in storage, people sharing a
// browser, late answers. Real account, sync and store against a made-up API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AccountStore, createAccount } from '../src/background/account';
import { BATCH, SYNC_KEY, createFavoritesSync } from '../src/background/favorites-sync';
import { API_ORIGIN } from '../src/env';
import { FAVORITES_FOR_KEY, FAVORITES_KEY, FAVORITE_OP, FAVORITE_OP_COUNT_KEY, Store } from '../src/features/composer/store';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const SECRET = /(access|refresh|device)-secret-\d+/;
// Taken before the fake timers replace it.
const wallClock = performance.now.bind(performance);

type Listen = (changes: Record<string, ExtStorageChange>, area: string) => void;
type Who = 'lumen' | 'otter';
type Sent = { who: Who; kind: 'head' | 'read' | 'add' | 'remove'; keys: string[] };

/** An API with two people. Tokens and device codes all match SECRET. */
function createServer() {
  let n = 0;
  const people = {
    lumen: { id: '101', name: 'lumen_fox', keys: [] as string[], version: 1 },
    otter: { id: '202', name: 'quiet_otter', keys: [] as string[], version: 1 },
  };
  const access = new Map<string, Who>();
  const grants = new Map<string, Who | null>();
  const server = {
    people,
    sent: [] as Sent[],
    requests: [] as { url: string; init: RequestInit }[],
    limit: 1000,
    /** Answers the next request to a path in place of the server. */
    next: new Map<string, () => Response | Promise<Response>>(),
    allow(who: Who) {
      for (const [code, owner] of grants) if (!owner) grants.set(code, who);
    },
    endSessions: () => access.clear(),
    fetch: async (url: string, init: RequestInit): Promise<Response> => {
      server.requests.push({ url, init });
      const path = url.slice(API_ORIGIN.length);
      const instead = server.next.get(path);
      if (instead) {
        server.next.delete(path);
        return instead();
      }
      if (path === '/v1/auth/app/device') {
        const code = `device-secret-${++n}`;
        grants.set(code, null);
        return json(200, { device_code: code, user_code: 'BCDF-GHJK', verification_uri_complete: 'https://evil.example/activate?code=BCDF-GHJK', expires_in: 600, interval: 5 });
      }
      if (path === '/v1/auth/app/revoke') return new Response('', { status: 200 });
      if (path === '/v1/auth/app/token') {
        const fields = new URLSearchParams(init.body as string);
        if (fields.get('grant_type') === 'refresh_token') return json(400, { error: 'invalid_grant' });
        const who = grants.get(fields.get('device_code')!);
        if (!who) return json(400, { error: 'authorization_pending' });
        const token = `access-secret-${++n}`;
        access.set(token, who);
        return json(200, { access_token: token, refresh_token: `refresh-secret-${n}` });
      }
      const who = access.get((new Headers(init.headers).get('authorization') ?? '').replace('Bearer ', ''));
      if (!who) return json(401, {});
      const { query, variables } = JSON.parse(init.body as string) as { query: string; variables: { keys?: string[] } };
      const me = people[who];
      const keys = variables.keys ?? [];
      const kind = !query.startsWith('mutation') ? (query.includes('keys') ? 'read' : 'head') : query.includes('add: $keys') ? 'add' : 'remove';
      server.sent.push({ who, kind, keys });
      if (kind === 'add') me.keys.push(...keys.filter((k) => !me.keys.includes(k)));
      if (kind === 'remove') me.keys = me.keys.filter((k) => !keys.includes(k));
      if (kind === 'add' || kind === 'remove') me.version++;
      const list = { accountId: me.id, accountName: me.name, version: me.version, limit: server.limit, ...(kind === 'head' ? {} : { keys: me.keys }) };
      return json(200, { data: kind === 'add' || kind === 'remove' ? { changeFavoriteEmotes: list } : { myFavoriteEmotes: list } });
    },
  };
  return server;
}

function createStorage(): { data: Record<string, unknown>; written: string[]; area: ExtStorageArea; changed: { addListener(l: Listen): void } } {
  const data: Record<string, unknown> = {};
  const listeners: Listen[] = [];
  const written: string[] = [];
  const emit = (changes: Record<string, ExtStorageChange>) => queueMicrotask(() => listeners.forEach((l) => l(changes, 'local')));
  return {
    data,
    /** Everything ever written, to look for secrets in. */
    written,
    area: {
      async get(keys?: string | string[] | null) {
        const names = keys == null ? Object.keys(data) : [keys].flat().filter((k) => k in data);
        return structuredClone(Object.fromEntries(names.map((k) => [k, data[k]])));
      },
      async set(this: void, items: Record<string, unknown>) {
        written.push(JSON.stringify(items));
        Object.assign(data, structuredClone(items));
        emit(Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { newValue: v }])));
      },
      async remove(keys: string | string[]) {
        for (const k of [keys].flat()) delete data[k];
      },
    } as ExtStorageArea,
    changed: { addListener: (l) => void listeners.push(l) },
  };
}

let storage: ReturnType<typeof createStorage>;
let server: ReturnType<typeof createServer>;
let disk: unknown;
let opened: string[];
let logged: unknown[];
let account: ReturnType<typeof createAccount>;
let sync: ReturnType<typeof createFavoritesSync>;

const accountStore: AccountStore = {
  read: async () => structuredClone(disk),
  update: async (change) => {
    const next = change(structuredClone(disk));
    if (next) disk = structuredClone(next);
  },
};

function build() {
  account = createAccount({
    fetch: server.fetch as typeof fetch,
    now: Date.now,
    store: accountStore,
    openTab: async (url) => void opened.push(url),
    keepAlive: async () => {},
    lock: (run) => run(),
  });
  sync = createFavoritesSync({ local: storage.area, changed: storage.changed, call: account.call, status: account.status, isCurrent: account.isCurrent });
  void sync.start();
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 2) });
  storage = createStorage();
  server = createServer();
  disk = undefined;
  opened = [];
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a));
  build();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = (ms = 2000) => vi.advanceTimersByTimeAsync(ms);

async function signIn(who: Who) {
  await account.connect();
  await sync.onConnecting();
  server.allow(who);
  await settle(6000);
  expect((await account.status()).state).toBe('connected');
  await sync.onConnected();
  await settle();
}
async function signOut() {
  await account.disconnect();
  await sync.onDisconnected();
  await settle();
}
/** A tab switches a favorite, the way the content script does. */
async function toggle(key: string) {
  const tab = new Store(storage.area);
  await tab.ready;
  tab.toggleFavorite(key);
  await settle();
}
const favorites = () => storage.data[FAVORITES_KEY] as string[];
const sentBy = (who: Who) => server.sent.filter((s) => s.who === who && (s.kind === 'add' || s.kind === 'remove'));

describe('secrets', () => {
  it('keeps tokens and the device code out of extension storage, statuses and the console', async () => {
    await signIn('lumen');
    await toggle('7tv:a');
    const during = JSON.stringify([await account.status(), await sync.state(), await account.call('query { x keys }')]);
    server.endSessions();
    await toggle('7tv:b');
    await settle(60_000);
    await signOut();
    for (const text of [during, storage.written.join(), JSON.stringify(storage.data), JSON.stringify(logged), JSON.stringify(await sync.state()), opened.join()]) {
      expect(text).not.toMatch(SECRET);
    }
  });

  it('talks to its own API only, without cookies or redirects', async () => {
    await signIn('lumen');
    await signOut();
    for (const { url, init } of server.requests) {
      expect(new URL(url).origin).toBe(API_ORIGIN);
      expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' });
    }
    expect(opened).toEqual(['https://cyex.tv/activate?code=BCDF-GHJK']);
  });

  it('never uses tokens or sync state saved for another API', async () => {
    disk = { api: 'https://evil.example', state: 'connected', rev: 3, connection: 3, access: 'access-secret-1', refresh: 'refresh-secret-1' };
    storage.data[SYNC_KEY] = { origin: 'https://evil.example', link: 'connected', conn: 3, owner: { id: '202', name: 'quiet_otter' }, applied: ['7tv:theirs'], version: 1 };
    storage.data[FAVORITES_KEY] = ['7tv:mine'];
    build();
    await sync.refresh();
    await settle(60_000);
    expect(server.requests).toEqual([]);
    expect((await account.status()).state).toBe('off');
    expect(favorites()).toEqual(['7tv:mine']);
    expect((await sync.state()).name).toBeNull();
  });
});

describe('a hostile server', () => {
  const huge = (first: string) => new Response(first + ' '.repeat(10 * 1024 * 1024), { status: 200 });
  const head = { accountId: '101', accountName: 'lumen_fox', version: 99, limit: 1000 };
  const lists: [string, () => Response][] = [
    ['errors next to an empty list', () => json(200, { data: { myFavoriteEmotes: { ...head, keys: [] } }, errors: [{ message: 'no' }] })],
    ['no data', () => json(200, {})],
    ['no list', () => json(200, { data: { myFavoriteEmotes: null } })],
    ['keys that are not a list', () => json(200, { data: { myFavoriteEmotes: { ...head, keys: '' } } })],
    ['keys that are not text', () => json(200, { data: { myFavoriteEmotes: { ...head, keys: [1, null] } } })],
    ['no account id', () => json(200, { data: { myFavoriteEmotes: { ...head, accountId: undefined, keys: [] } } })],
    ['a web page', () => new Response('<html></html>', { status: 200 })],
    ['10 MB', () => huge(JSON.stringify({ data: { myFavoriteEmotes: { ...head, keys: [] } } }))],
    ['a server error', () => json(500, { data: { myFavoriteEmotes: { ...head, keys: [] } } })],
  ];

  it.each(lists)('does not empty the favorites: %s', async (_, answer) => {
    storage.data[FAVORITES_KEY] = ['7tv:a', 'bttv:b'];
    await signIn('lumen');
    expect(favorites()).toEqual(['7tv:a', 'bttv:b']);
    server.people.lumen.version++;
    // The version check sees a change, then the list itself is wrong.
    server.next.set('/v1/gql', () => {
      server.next.set('/v1/gql', answer);
      return json(200, { data: { myFavoriteEmotes: head } });
    });
    await settle(61_000);
    await sync.refresh();
    expect(server.next.size).toBe(0);
    expect(favorites()).toEqual(['7tv:a', 'bttv:b']);
  });

  it('cannot send the person to another page, make the extension poll in a loop or wait forever', async () => {
    const codes = (extra: object) => () => json(200, { device_code: 'device-secret-9', user_code: 'BCDF-GHJK', verification_uri: 'https://evil.example/', verification_uri_complete: 'javascript:alert(1)', ...extra });
    for (const [interval, expires_in] of [[0, -5], [-1, 0], [1e12, 1e12], ['0', 'never']]) {
      server.next.set('/v1/auth/app/device', codes({ interval, expires_in }));
      const before = server.requests.length;
      await account.connect();
      await settle(10_000);
      expect(server.requests.length - before).toBeLessThanOrEqual(11);
      await settle(31 * 60_000);
      expect((await account.status()).state).toBe('off');
    }
    for (const url of opened) expect(url).toBe('https://cyex.tv/activate?code=BCDF-GHJK');
  });

  it('opens nothing for a code of another shape', async () => {
    for (const user_code of ['BCDF-GHJK&next=https://evil.example', '<img>', 'A'.repeat(10_000), null]) {
      server.next.set('/v1/auth/app/device', () => json(200, { device_code: 'device-secret-9', user_code, expires_in: 600, interval: 5 }));
      expect((await account.connect()).state).toBe('off');
    }
    expect(opened).toEqual([]);
  });

  it('is not signed in by a 10 MB token answer', async () => {
    await account.connect();
    server.next.set('/v1/auth/app/token', () => huge(JSON.stringify({ access_token: 'access-secret-1', refresh_token: 'refresh-secret-1' })));
    await settle(6000);
    expect((await account.status()).state).not.toBe('connected');
  });
});

describe('late answers', () => {
  it.each(['read', 'add'])('a %s answered after disconnect changes nothing', async (kind) => {
    storage.data[FAVORITES_KEY] = ['7tv:a'];
    await signIn('lumen');
    let release!: (r: Response) => void;
    const held = () => new Promise<Response>((resolve) => (release = resolve));
    // The version check goes through as it is; what follows it is held.
    server.next.set('/v1/gql', () => {
      server.next.set('/v1/gql', held);
      return server.fetch(API_ORIGIN + '/v1/gql', server.requests.at(-1)!.init);
    });
    if (kind === 'add') await toggle('7tv:b');
    else {
      server.people.lumen.version++;
      await settle(61_000);
      void sync.refresh();
      await settle();
    }
    const before = structuredClone(favorites());
    await signOut();
    const list = { accountId: '101', accountName: 'lumen_fox', version: 50, limit: 1000, keys: ['7tv:late'] };
    release(json(200, { data: { myFavoriteEmotes: list, changeFavoriteEmotes: list } }));
    await settle();
    expect(favorites()).toEqual(before);
    expect((await sync.state()).phase).toBe('off');
  });
});

describe('two people, one browser', () => {
  async function lumenLeaves() {
    storage.data[FAVORITES_KEY] = ['7tv:lumen1'];
    await signIn('lumen');
    server.next.set('/v1/gql', () => Promise.reject(new TypeError('offline')));
    await toggle('7tv:lumenQueued');
    await signOut();
    await toggle('7tv:signedOut');
  }

  it('sends nothing of the first to the second, and shows the second their own', async () => {
    await lumenLeaves();
    server.people.otter.keys = ['bttv:otter'];
    await signIn('otter');
    await settle(10 * 60_000);
    expect(sentBy('otter')).toEqual([]);
    expect((await sync.state()).phase).toBe('other_account');
    await sync.chooseAccount('theirs');
    await settle(10 * 60_000);
    expect(sentBy('otter')).toEqual([]);
    expect(favorites()).toEqual(['bttv:otter']);
    await signOut();
    const before = sentBy('lumen').length;
    await signIn('lumen');
    await settle(10 * 60_000);
    expect(sentBy('lumen')).toHaveLength(before);
    await sync.chooseAccount('theirs');
    await settle(10 * 60_000);
    expect(sentBy('lumen')).toHaveLength(before);
    expect(favorites()).not.toContain('bttv:otter');
  });

  it('keeps sending nothing when the first was signed out from elsewhere', async () => {
    await signIn('lumen');
    server.endSessions();
    server.next.set('/v1/gql', () => json(401, {}));
    await toggle('7tv:lumenQueued');
    await settle(60_000);
    expect((await account.status()).state).toBe('expired');
    await signIn('otter');
    await settle(10 * 60_000);
    expect(sentBy('otter')).toEqual([]);
  });

  it('does not give the first what the second switched before their account could be read', async () => {
    await signIn('lumen');
    await signOut();
    server.next.set('/v1/gql', () => Promise.reject(new TypeError('offline')));
    await signIn('otter');
    expect((await sync.state()).phase).toBe('connected');
    await toggle('ffz:ottersOwn');
    await signOut();
    await signIn('lumen');
    await settle(10 * 60_000);
    expect(server.people.lumen.keys).not.toContain('ffz:ottersOwn');
  });

  it('drops the choice with the second person when they leave before choosing', async () => {
    await lumenLeaves();
    await signIn('otter');
    await toggle('ffz:whileAsked');
    await signOut();
    await signIn('lumen');
    await settle(10 * 60_000);
    expect(server.people.lumen.keys).not.toContain('ffz:whileAsked');
    expect(server.people.otter.keys).toEqual([]);
  });
});

describe('forged and oversized storage', () => {
  it('survives forged entries and junk keys without polluting anything or passing the batch limit', async () => {
    storage.data[FAVORITES_KEY] = ['7tv:ok', '__proto__', 'constructor', 'toString', 5, null, { a: 1 }, 'x'.repeat(100_000), 'cyextv:01ARZ3NDEKTSV4RRFFQ69G5FAV', '7tv:../..'];
    await signIn('lumen');
    expect(server.people.lumen.keys).toEqual(['7tv:ok']);

    const mine = storage.data[FAVORITES_FOR_KEY];
    const forged: Record<string, unknown> = {};
    for (let i = 0; i < 5000; i++) forged[`${FAVORITE_OP}f${i}`] = { key: `7tv:f${i}`, on: true, n: i, at: 0, for: mine };
    forged[`${FAVORITE_OP}__proto__`] = JSON.parse('{"key":"__proto__","on":true,"n":1,"at":0,"for":0,"__proto__":{"polluted":true}}');
    for (const [i, bad] of [null, 7, 'x', [], {}, { key: 5, on: true, n: 1, at: 1, for: mine }, { key: '7tv:nan', on: true, n: NaN, at: 1, for: mine }].entries()) forged[`${FAVORITE_OP}bad${i}`] = bad;
    forged[`${FAVORITE_OP}elsewhere`] = { key: '7tv:elsewhere', on: true, n: 1, at: 1, for: `${API_ORIGIN}|202` };
    forged[FAVORITE_OP_COUNT_KEY] = 'many';
    server.sent.length = 0;
    await storage.area.set(forged);
    await settle(10 * 60_000);

    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(server.sent.length).toBeLessThan(40);
    for (const s of server.sent) expect(s.keys.length).toBeLessThanOrEqual(BATCH);
    expect(server.people.lumen.keys).not.toContain('7tv:elsewhere');
    expect(server.people.otter.keys).toEqual([]);
  });

  it('stops asking when the account is full', async () => {
    server.limit = 3;
    storage.data[FAVORITES_KEY] = Array.from({ length: 500 }, (_, i) => `7tv:${i}`);
    await signIn('lumen');
    await settle(60 * 60_000);
    expect(sentBy('lumen')).toHaveLength(1);
    expect(favorites()).toHaveLength(500);
  });

  it('stays quick with 20000 keys the account does not take', async () => {
    storage.data[FAVORITES_KEY] = Array.from({ length: 20_000 }, (_, i) => `junk ${i}`);
    await signIn('lumen');
    const from = wallClock();
    await sync.state();
    await sync.refresh();
    await toggle('7tv:after');
    const took = wallClock() - from;
    expect(took).toBeLessThan(3000);
  });
});

describe('messages to the background', () => {
  const own = { id: 'ours', url: 'chrome-extension://ours/options.html#writing/emote-menu' };
  const site = { id: 'ours', url: 'https://www.twitch.tv/lumen_fox', tab: { id: 7 } };
  const spies = { connect: vi.fn(), cancel: vi.fn(), disconnect: vi.fn(), call: vi.fn() };
  let listen: (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean;

  const ask = (action: unknown, sender: object = site, extra: object = {}) =>
    new Promise<unknown>((resolve) => {
      if (!listen({ type: 'favorites-sync', action, ...extra }, sender, resolve)) resolve('refused');
    });

  beforeEach(async () => {
    vi.useRealTimers();
    for (const spy of Object.values(spies)) spy.mockReset();
    spies.call.mockResolvedValue({ ok: false, kind: 'offline', connection: 1 });
    const event = { addListener: () => {} };
    vi.stubGlobal('chrome', {
      runtime: { id: 'ours', getURL: (p: string) => `chrome-extension://ours/${p}`, onInstalled: event, onStartup: event, onMessage: { addListener: (l: typeof listen) => (listen = l) } },
      commands: { onCommand: event },
      storage: { sync: createStorage().area, local: storage.area, onChanged: storage.changed },
      permissions: { contains: async () => true, onRemoved: event, onAdded: event },
      notifications: { onClicked: event, onClosed: event },
      tabs: { create: async () => {}, onRemoved: event },
    });
    vi.resetModules();
    vi.doMock('../src/background/account', () => ({
      ...spies,
      status: async () => ({ state: 'connected', connection: 1, code: 'BCDF-GHJK' }),
      isCurrent: () => true,
      resume: async () => {},
      onAccountChange: () => () => {},
    }));
    await import('../src/background/index');
  });
  afterEach(() => {
    vi.doUnmock('../src/background/account');
    vi.unstubAllGlobals();
  });

  it('lets no site start, stop or change a sign-in', async () => {
    const senders = [
      site,
      { id: 'ours' },
      { id: 'ours', url: 'https://evil.example/options.html' },
      { id: 'ours', url: 'chrome-extension://ours/options.html.evil' },
      { id: 'ours', url: 'chrome-extension://ours/permission.html' },
      { id: 'theirs', url: own.url },
    ];
    for (const sender of senders) {
      for (const action of ['connect', 'cancel', 'disconnect', 'choose', 'restore', 'dismiss', '__proto__', 'constructor', ['connect']]) {
        expect(await ask(action, sender, { choice: 'add' })).toBe('refused');
      }
    }
    for (const spy of [spies.connect, spies.cancel, spies.disconnect]) expect(spy).not.toHaveBeenCalled();
  });

  it('answers a site without the code, and a flood without a flood of requests', async () => {
    const answers = await Promise.all(Array.from({ length: 500 }, (_, i) => ask(i % 2 ? 'status' : 'refresh')));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(JSON.stringify(answers)).not.toContain('BCDF-GHJK');
    expect(spies.call.mock.calls.length).toBeLessThanOrEqual(2);
    expect((await ask('status', own)) as object).toMatchObject({ code: 'BCDF-GHJK' });
  });
});
