// @vitest-environment jsdom
// What goes wrong around the extension: connections drop, storage refuses, the background is stopped,
// the extension is updated under open tabs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetcher } from '../src/background/fetcher';
import { SHOWN_KEY, createNotifier } from '../src/background/notify';
import { presenceRefused } from '../src/background/pages';
import { usageRequest } from '../src/background/usage';
import { App } from '../src/content/app';
import { local as calmLocal, send as calmSend } from '../src/content/storage';
import { HiddenEmotesStore } from '../src/features/cleanup/hide-emote';
import { chatBox } from '../src/features/composer/box';
import { LocalList, QUICK_REPLIES_KEY, readQuickReplies } from '../src/features/composer/lists';
import { Store } from '../src/features/composer/store';
import { BELL_POLL_MS, bellAlerts } from '../src/features/notify/bell';
import { NotesStore } from '../src/features/people/notes';
import { chatLayout } from '../src/features/scroll/chat-layout';
import { CosmeticsLive } from '../src/live/cosmetics';
import { LiveSocket, MAX_DELAY, ONLINE_MS, type SocketLike } from '../src/live/socket';
import { CYEXTV_EVENTS, ChannelLive, RELOAD_MS } from '../src/live/sources';
import { BUTTON_ID, startMenuButton } from '../src/menu/button';
import { Menu } from '../src/menu/view';
import { BACKUP_APP, readBackup } from '../src/options/model';
import { DEFAULTS, SYNC_QUOTA_BYTES, load, merge, save, trySave } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import { createSaver } from '../src/ui/saver';
import { storeKey } from '../src/usage';
import * as F from './fixtures';
import { TWITCH_TOP_BAR } from './site-fixtures';

type Data = Record<string, any>;
const area = (d: Data, over: Partial<ExtStorageArea> = {}): ExtStorageArea => ({
  get: async (k) => structuredClone(Object.fromEntries((k == null ? Object.keys(d) : [k].flat()).filter((x) => x in d).map((x) => [x, d[x]]))),
  set: async (v) => void Object.assign(d, structuredClone(v)),
  ...over,
});
const full = { set: async () => { throw new Error('QUOTA_BYTES quota exceeded'); } };

class Socket implements SocketLike {
  static all: Socket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  constructor(readonly url: string) { Socket.all.push(this); }
  up(hello: unknown) { this.readyState = 1; this.onopen?.({}); this.receive(hello); }
  receive(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  send(d: string) { this.sent.push(JSON.parse(d)); }
  close() { if (this.readyState !== 3) { this.readyState = 3; this.onclose?.({}); } }
}
const factory = (u: string) => new Socket(u);
const last = () => Socket.all.at(-1)!;
const HELLO = { op: 'hello', d: { heartbeat_interval: 20_000 } };
const HELLO_7TV = { op: 1, d: { heartbeat_interval: 45_000, session_id: 'x' } };

beforeEach(() => { Socket.all = []; document.head.innerHTML = ''; document.body.innerHTML = ''; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('live connections', () => {
  beforeEach(() => void vi.useFakeTimers());
  const refuseFor = (ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; vi.advanceTimersByTime(500)) if (last().readyState === 0) last().close();
    while (last().readyState !== 0) vi.advanceTimersByTime(500);
  };

  it('7TV: a reconnect reloads the set, the first hello does not', () => {
    const changed = vi.fn();
    const live = new ChannelLive(factory);
    live.watch({ platform: 'twitch', channelId: '1', seventvSet: 'X', cyextv: false, seventv: true }, changed);
    last().up(HELLO_7TV);
    vi.advanceTimersByTime(RELOAD_MS[1]);
    expect(changed).not.toHaveBeenCalled();
    last().close();
    vi.advanceTimersByTime(1500);
    last().up(HELLO_7TV);
    vi.advanceTimersByTime(RELOAD_MS[1]);
    expect(changed).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it('a first connection that comes up minutes late catches up', () => {
    const changed = vi.fn();
    const live = new ChannelLive(factory);
    live.watch({ platform: 'twitch', channelId: '1', cyextvSet: 'S', cyextv: true, seventv: false }, changed);
    refuseFor(120_000);
    last().up(HELLO);
    vi.advanceTimersByTime(RELOAD_MS[1]);
    expect(changed).toHaveBeenCalledTimes(1);
    live.stop();
    const resync = vi.fn();
    const looks = new CosmeticsLive('twitch', { event() {}, resync }, factory);
    looks.start();
    refuseFor(120_000);
    last().up(HELLO);
    expect(resync).toHaveBeenCalledTimes(1);
    looks.stop();
  });

  it('back online: tries within seconds, spread out, once, and not when it just did', () => {
    const tries = (r: number) => {
      Socket.all = [];
      const s = new LiveSocket('wss://x', { open() {}, frame() {} }, factory, () => r);
      s.start();
      for (let i = 0; i < 8; i++) { last().close(); while (last().readyState !== 0) vi.advanceTimersByTime(100); }
      last().close();
      const n = Socket.all.length;
      // Failed a moment ago: the growing delay stands, however often the network flaps.
      for (let i = 0; i < 20; i++) window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(ONLINE_MS + 1000);
      expect(Socket.all.length).toBe(n);
      const from = Date.now();
      for (let i = 0; i < 20; i++) window.dispatchEvent(new Event('online'));
      while (Socket.all.length === n) vi.advanceTimersByTime(100);
      const took = Date.now() - from;
      expect(took).toBeLessThanOrEqual(ONLINE_MS + 100);
      last().close();
      s.stop();
      window.dispatchEvent(new Event('online'));
      expect(vi.getTimerCount()).toBe(0);
      return took;
    };
    expect(tries(0.9) - tries(0.1)).toBeGreaterThan(3000);
  });

  it('keeps the wait the server asked for when the network comes back', () => {
    const s = new LiveSocket('wss://x', { open() {}, frame: () => ({ reconnectIn: 15_000 }) }, factory);
    s.start();
    last().up({});
    vi.advanceTimersByTime(7000);
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(7000);
    expect(Socket.all).toHaveLength(1);
    vi.advanceTimersByTime(1100);
    expect(Socket.all).toHaveLength(2);
    s.stop();
  });

  it('a change that meets a busy API is asked for again until it is in', async () => {
    const answers: Data = { 'https://api.cyex.tv/v1/channels/twitch/141981764': F.CYEX_CHANNEL, 'https://api.cyex.tv/v1/sets/S1': F.CYEX_SET };
    let down = false;
    const impl = async (u: unknown) => (down ? new Response('', { status: 503 }) : String(u) in answers ? new Response(JSON.stringify(answers[String(u)])) : new Response('', { status: 404 }));
    const handle = createFetcher(impl as typeof fetch);
    vi.stubGlobal('chrome', { runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0' }), onMessage: { addListener() {} }, sendMessage: (m: { request: never }) => handle(m.request) }, storage: { sync: area({}, { get: () => new Promise(() => {}) }), local: area({}), onChanged: { addListener() {} } } });
    vi.stubGlobal('WebSocket', Socket);
    const { fetchJson } = await import('../src/content/index');
    const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '141981764', login: 'lumen_fox' }) };
    const app = new App({ site, fetch: fetchJson, settings: { ...DEFAULTS }, sockets: factory });
    await app.syncChannel();
    await app.channelLoad;
    expect(app.index.find('pogHop')).toBeDefined();
    const ws = Socket.all.find((s) => s.url === CYEXTV_EVENTS && s.readyState === 0)!;
    ws.up(HELLO);
    answers['https://api.cyex.tv/v1/sets/S1'] = { ...F.CYEX_SET, emotes: F.CYEX_SET.emotes.slice(1) };
    down = true;
    for (const s of Socket.all) s.receive({ op: 'dispatch', d: { type: 'set.emote_removed', data: {} } });
    // Longer than the first retry: that one must not take the old answer for a new one either.
    await vi.advanceTimersByTimeAsync(12_000);
    expect(app.index.find('pogHop')).toBeDefined();
    down = false;
    await vi.advanceTimersByTimeAsync(100_000);
    expect(app.index.find('pogHop')).toBeUndefined();
    app.stop();
  });
});

describe('the background', () => {
  it('a read that wanted something newer never passes the old answer off as it', async () => {
    let status = 200;
    const h = createFetcher((async () => (status === 200 ? new Response('{"v":1}') : new Response('', { status }))) as typeof fetch);
    const url = 'https://api.cyex.tv/v1/sets/S1';
    await h({ url });
    status = 503;
    expect(await h({ url, fresh: true })).toMatchObject({ ok: false, status: 503 });
    expect(await h({ url })).toEqual({ ok: true, data: { v: 1 } });
  });

  it('a read that wants something newer isn’t answered by the browser’s own cache', async () => {
    const asked: (string | undefined)[] = [];
    const h = createFetcher((async (_u: string, init?: RequestInit) => (asked.push(init?.cache), new Response('{"v":1}'))) as typeof fetch);
    const url = 'https://api.betterttv.net/3/cached/users/twitch/1';
    await h({ url });
    await h({ url, fresh: true });
    expect(asked).toEqual([undefined, 'no-cache']);
  });

  const browser = () => {
    let clicks: ((id: string) => void)[] = [];
    const kept: Data = {};
    const create = vi.fn(async (id: string, _o: unknown) => id);
    const update = vi.fn(async () => ({}));
    const open = vi.fn(async () => ({}));
    const focus = vi.fn(async () => ({}));
    const api = {
      notifications: { create, clear: async () => true, onClicked: { addListener: (f: (id: string) => void) => clicks.push(f) } },
      permissions: { contains: async () => true },
      runtime: { getURL: (p: string) => p },
      tabs: { update, create: open },
      windows: { update: focus },
      storage: { session: area(kept) },
    } as unknown as ExtApi;
    /** Chrome stopped the background and started it again. */
    const restart = () => { clicks = []; return createNotifier({ api: () => api }); };
    return { create, update, open, focus, kept, restart, click: async (id: string) => { clicks.forEach((f) => f(id)); await new Promise((r) => setTimeout(r)); } };
  };

  it('a click on a notification still goes to its chat or channel after the background was stopped', async () => {
    const b = browser();
    await b.restart().show({ kind: 'mention', platform: 'twitch', channel: 'lumen_fox', login: 'nora', text: 'hi' }, { tab: { id: 7, windowId: 2 } });
    await b.restart().show({ kind: 'live', platform: 'twitch', channel: 'nora_byte', text: '' }, { tab: { id: 7, windowId: 2 } });
    b.restart();
    await b.click(b.create.mock.calls[0]![0]);
    expect(b.update).toHaveBeenCalledWith(7, { active: true });
    expect(b.focus).toHaveBeenCalledWith(2, { focused: true });
    await b.click(b.create.mock.calls[1]![0]);
    expect(b.open).toHaveBeenCalledWith({ url: 'https://www.twitch.tv/nora_byte' });
  });

  it('the same alert from another tab stays one after the background was stopped, and from two at once', async () => {
    const b = browser();
    const live = { kind: 'live', platform: 'twitch', channel: 'lumen_fox', text: '' };
    const n = b.restart();
    expect((await Promise.all([n.show(live, { tab: { id: 1 } }), n.show(live, { tab: { id: 2 } })])).filter(Boolean)).toHaveLength(1);
    expect(b.kept[SHOWN_KEY]).toHaveLength(1);
    expect(await b.restart().show(live, { tab: { id: 3 } })).toBe(false);
  });

  it('a damaged usage book goes on counting', async () => {
    const key = storeKey('twitch:1');
    const d: Data = {};
    vi.stubGlobal('chrome', { storage: { local: area(d) } });
    const record = () => new Promise((r) => usageRequest({ channel: 'twitch:1', action: 'record', since: 5, hits: [{ id: '1', name: 'a', count: 1 }] }, { url: 'https://www.twitch.tv/a', tab: { id: 1 } }, r));
    const day = Math.floor(Date.now() / 86_400_000);
    for (const days of ['broken', undefined, [null, { day }, { day, hits: 'x' }]]) {
      d[key] = { enabled: true, since: 5, last: 0, days };
      expect(await record()).toBe(true);
      expect(d[key].days).toEqual([{ day, hits: [{ id: '1', name: 'a', count: 1 }] }]);
    }
  });

  it('a presence post is refused while its switch is off', async () => {
    const post = { url: 'https://7tv.io/v3/users/abc123/presences', method: 'POST' };
    expect(await presenceRefused(post, area({}), async () => true)).toBe(true);
    expect(await presenceRefused(post, area({ settings: { sevenPresence: true } }), async () => true)).toBe(false);
  });
});

describe('tabs left open while the extension is updated', () => {
  const invalid = () => { throw new Error('Extension context invalidated.'); };
  const site = (ch: () => { platform: 'twitch'; id: string; login: string }) => ({ ...twitch, channel: async () => ch() });
  const tick = () => new Promise((r) => setTimeout(r, 80));

  it('calls into the extension reject, never throw', async () => {
    vi.stubGlobal('chrome', { get storage() { return invalid(); }, runtime: { sendMessage: invalid } });
    vi.useFakeTimers();
    const store = new Store(calmLocal);
    expect(() => store.setTab('7tv')).not.toThrow();
    await expect(calmSend({})).rejects.toThrow('invalidated');
    let n = 1;
    const bell = bellAlerts();
    bell.start!({ doc: document, site: { ...twitch, bellCount: () => n++ }, send: calmSend, settings: merge({}) } as never);
    expect(() => vi.advanceTimersByTime(BELL_POLL_MS)).not.toThrow();
    bell.stop!();
  });

  it('a channel switch is followed every time, even when something in it throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.innerHTML = '<div class="chat-list--default"><div data-test-selector="chat-scrollable-area__message-container"></div></div>';
    let ch = { platform: 'twitch' as const, id: '1', login: 'one' };
    let dead = false;
    const starts: string[] = [];
    const probe = { id: 'probe', enabled: () => true, start: () => void starts.push(ch.login) };
    const local = area({}, { get: () => (dead ? invalid() : Promise.resolve({})) });
    const app = new App({ site: site(() => ch), fetch: async () => null, settings: { ...DEFAULTS }, sockets: null, local, send: async () => null, features: [probe as never] });
    app.start();
    await tick();
    dead = true;
    starts.length = 0;
    for (const login of ['two', 'three']) {
      ch = { ...ch, id: login, login };
      document.documentElement.dataset.cyextvChannel = login;
      await tick();
    }
    expect(starts).toEqual(['two', 'three']);
    app.stop();
    delete document.documentElement.dataset.cyextvChannel;
    warn.mockRestore();
  });

  it('chat width: nothing is left behind, by a failed start or an older copy', () => {
    const c = (local: ExtStorageArea | null) => ({ doc: document, site: twitch, local, settings: merge({}) }) as never;
    const f = chatLayout();
    expect(() => f.start!(c(area({}, { get: invalid })))).toThrow();
    f.stop!();
    expect(document.querySelectorAll('style')).toHaveLength(0);
    chatLayout().start!(c(null));
    f.start!(c(null));
    expect(document.querySelectorAll('#cyextv-chat-layout')).toHaveLength(1);
    f.stop!();
  });

  it('a second copy of the script leaves one settings button, its own', () => {
    document.body.innerHTML = TWITCH_TOP_BAR;
    startMenuButton(twitch, document, () => {});
    const old = document.getElementById(BUTTON_ID);
    const s = startMenuButton(twitch, document, () => {});
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
    expect(document.getElementById(BUTTON_ID)).not.toBe(old);
    s.stop();
  });
});

describe('what is kept on this device', () => {
  const emote = (id: string) => ({ provider: '7tv' as const, id, name: id, url: '' });

  it('a change that could not be saved is taken back and says so', async () => {
    const d: Data = { quickReplies: ['a'], hiddenEmotes: [emote('a')] };
    const notes = new NotesStore();
    const hidden = new HiddenEmotesStore();
    const quick = new LocalList(QUICK_REPLIES_KEY, readQuickReplies);
    for (const s of [notes, hidden, quick]) await s.load(area(d, full));
    const told = vi.fn();
    notes.subscribe(told);
    const saving = notes.set('twitch', 'nora', { nick: 'Nora', note: '' });
    expect(await saving).toBe(false);
    expect(notes.get('twitch', 'nora')).toBeNull();
    expect(told).toHaveBeenCalledTimes(2);
    await expect(hidden.add(emote('b'))).rejects.toThrow();
    expect(hidden.list()).toEqual([emote('a')]);
    expect(await quick.set(['a', 'b'])).toBe(false);
    expect(quick.list()).toEqual(['a']);
  });

  it('shows a change at once, and a refused one does not take a later one with it', async () => {
    const d: Data = {};
    let refuse = true;
    const quick = new LocalList(QUICK_REPLIES_KEY, readQuickReplies);
    await quick.load(area(d, { set: async (v) => { if (refuse) { refuse = false; throw new Error('no'); } Object.assign(d, v); } }));
    const one = quick.set(['one']);
    const two = quick.set([...quick.list(), 'two']);
    expect(quick.list()).toEqual(['one', 'two']);
    expect([await one, await two]).toEqual([false, true]);
    expect(quick.list()).toEqual(['two']);
    expect(d.quickReplies).toEqual(['two']);
  });

  it('a list that could not be read is added to, not replaced', async () => {
    const d: Data = { hiddenEmotes: Array.from({ length: 150 }, (_, i) => emote(`e${i}`)) };
    let broken = true;
    const a = area(d);
    const s = new HiddenEmotesStore();
    await s.load({ ...a, get: async (k) => { if (broken) throw new Error('IO error'); return a.get(k); } });
    await expect(s.add(emote('new'))).rejects.toThrow();
    expect(d.hiddenEmotes).toHaveLength(150);
    broken = false;
    await s.add(emote('new'));
    expect(d.hiddenEmotes).toHaveLength(151);
  });

  it('an edit finds its entry where it is now, and two quick ones change the same entry', async () => {
    const d: Data = {};
    const list = new LocalList<{ n: string; b: string }>('x', (v) => (Array.isArray(v) ? v : []));
    await list.load(area(d));
    const drawn = [{ n: 'a', b: '1' }, { n: 'b', b: '2' }];
    await list.setAll(drawn);
    await list.setAll([{ n: 'new', b: '0' }, ...drawn]);
    await list.edit(drawn, 1, (e) => ({ ...e, b: '3' }));
    expect(d.x).toEqual([{ n: 'new', b: '0' }, { n: 'a', b: '1' }, { n: 'b', b: '3' }]);
    const now = list.list();
    void list.edit(now, 1, (e) => ({ ...e, n: 'A' }));
    await list.edit(now, 1, (e) => ({ ...e, b: '9' }));
    expect(d.x).toEqual([{ n: 'new', b: '0' }, { n: 'A', b: '9' }, { n: 'b', b: '3' }]);
    // Its entry was removed and another added meanwhile: the others stay as they are.
    const old = [{ n: 'gone', b: '1' }, ...list.list().slice(1)];
    void list.edit(old, 0, () => null);
    await list.edit(old, 0, (e) => ({ ...e, b: '2' }));
    expect(d.x).toEqual([{ n: 'new', b: '0' }, { n: 'A', b: '9' }, { n: 'b', b: '3' }, { n: 'gone', b: '2' }]);
    await list.edit(list.list(), 3, () => null);
    await list.edit(list.list(), 0, () => null);
    expect(d.x).toHaveLength(2);
  });

  it('two tabs keep each other’s additions, edits and removals; an import replaces the lot', async () => {
    const d: Data = { quickReplies: ['a', 'b', 'c'] };
    const [one, two] = [new LocalList(QUICK_REPLIES_KEY, readQuickReplies), new LocalList(QUICK_REPLIES_KEY, readQuickReplies)];
    await one.load(area(d));
    await two.load(area(d));
    await one.set(['A', 'b', 'c', 'd']);
    await two.set(['a', 'c', 'e']);
    expect(d.quickReplies).toEqual(['c', 'e', 'A', 'd']);
    await one.setAll(['x']);
    expect(d.quickReplies).toEqual(['x']);
  });
});

describe('settings', () => {
  const newer = { theme: 'dark', future: { on: true }, chat: { futureSwitch: true, hide: { futureHide: true } }, lines: { copyButton: false } };

  it('what only a newer version knows survives a save here; what we dropped does not', async () => {
    const d: Data = { settings: newer };
    const s = createSaver({ area: area(d), initial: await load(area(d)), show() {}, fail() {} });
    expect((await s.update({ ...s.current(), tooltips: false })).ok).toBe(true);
    expect(d.settings).toEqual({ theme: 'dark', tooltips: false, future: { on: true }, chat: { futureSwitch: true, hide: { futureHide: true } } });
    d.settings = JSON.parse('{"__proto__":{"evil":1}}');
    await save(area(d), merge({}));
    expect(d.settings).toEqual({});
    expect(({} as Data).evil).toBeUndefined();
  });

  it('it gives way when both do not fit synced storage', async () => {
    const d: Data = { settings: { future: 'x'.repeat(SYNC_QUOTA_BYTES - 25) } };
    expect((await trySave(area(d), merge({ theme: 'dark' }))).ok).toBe(true);
    expect(d.settings).toEqual({ theme: 'dark' });
  });

  it('a backup whose settings are a list is refused', () => {
    expect(readBackup(JSON.stringify({ app: BACKUP_APP, version: 3, settings: [] })).ok).toBe(false);
  });

  it('one failed read at page load is tried again, and the page goes quiet once the extension is updated', async () => {
    vi.resetModules();
    vi.useFakeTimers();
    const started: { local: ExtStorageArea; send: (m: unknown) => Promise<unknown> }[] = [];
    vi.doMock('../src/content/app', () => ({ App: class { constructor(deps: never) { started.push(deps); } start() {} stop() {} async loadGlobals() {} async loadBadges() {} } }));
    let reads = 0;
    let dead = false;
    const gone = () => { if (dead) throw new Error('Extension context invalidated.'); };
    const sync = area({}, { get: async () => { if (!reads++) throw new Error('IO error'); return {}; } });
    vi.stubGlobal('chrome', {
      runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0' }), sendMessage: () => (gone(), Promise.resolve(null)), onMessage: { addListener() {} } },
      storage: { sync, local: area({}, { get: () => (gone(), Promise.resolve({})), set: () => (gone(), Promise.resolve()) }), onChanged: { addListener() {} } },
    });
    await import('../src/content/index');
    await vi.advanceTimersByTimeAsync(500);
    expect(started).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads).toBe(2);
    expect(started).toHaveLength(1);
    dead = true;
    const { local, send } = started[0]!;
    for (const call of [() => local.get('a'), () => local.set({ a: 1 }), () => send({})]) {
      let answer: Promise<unknown> | undefined;
      expect(() => void (answer = call())).not.toThrow();
      await expect(answer).rejects.toThrow('invalidated');
    }
    vi.doUnmock('../src/content/app');
  });

  it('an import says when the notes or lists did not fit', async () => {
    const said = async (local: ExtStorageArea) => {
      document.body.innerHTML = '';
      const menu = new Menu({ doc: document, root: document, mode: 'page', storage: { sync: area({}), local }, version: '1', close() {}, onTheme() {}, openPage() {}, channel: () => null } as never);
      document.body.append(menu.element, menu.toastElement);
      await menu.start();
      for (const c of menu.element.querySelectorAll<HTMLButtonElement>('.nav-item')) {
        if (menu.element.querySelector('input[type=file]')) break;
        c.click();
      }
      const picker = menu.element.querySelector<HTMLInputElement>('input[type=file]')!;
      const text = JSON.stringify({ app: BACKUP_APP, version: 3, settings: {}, userNotes: { 'twitch:nora': { nick: 'N', note: '' } }, quickReplies: ['hi'] });
      Object.defineProperty(picker, 'files', { value: [{ text: async () => text }] });
      picker.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 20));
      [...menu.element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Click again to replace')!.click();
      await new Promise((r) => setTimeout(r, 50));
      return menu.toastElement.textContent;
    };
    const d: Data = {};
    expect(await said(area(d))).toContain('Imported.');
    expect(d).toMatchObject({ quickReplies: ['hi'], userNotes: { 'twitch:nora': { nick: 'N', note: '' } } });
    expect(await said(area({}, full))).toContain('some notes or lists couldn’t be saved');
  });
});

describe('chat page', () => {
  it('a message the site refused is a draft again', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="chat-input"><div data-a-target="chat-input" contenteditable="true"></div></div>';
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage;
    const f = chatBox({ storage });
    f.start!({ doc: document, site: twitch, settings: DEFAULTS, index: null as never, now: Date.now, channel: () => ({ platform: 'twitch', id: '1', login: 'chan' }), others: () => [], local: null });
    const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
    box.textContent = 'too fast';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(m.has('cyextv-draft:chan')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(m.get('cyextv-draft:chan')).toBe('too fast');
    // Sent after all: nothing is kept.
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    box.textContent = '';
    vi.advanceTimersByTime(2000);
    expect(m.has('cyextv-draft:chan')).toBe(false);
    f.stop!();
  });

  it('the pause notice’s wrapper is let go once the notice is gone', async () => {
    document.body.innerHTML = '<div class="chat-list--default"><div id="wrap"><button>Chat paused due to scroll</button></div></div>';
    const f = chatLayout();
    f.start!({ doc: document, site: twitch, local: null, settings: merge({}) } as never);
    const wrap = document.getElementById('wrap')!;
    expect(wrap.hasAttribute('data-cx-scroll-wrap')).toBe(true);
    wrap.innerHTML = '<p>Something else</p>';
    await Promise.resolve();
    expect(wrap.hasAttribute('data-cx-scroll-wrap')).toBe(false);
    f.stop!();
  });
});

describe('an answer marked out of date', () => {
  const url = 'https://api.cyex.tv/v1/sets/global';

  it('asks nothing by itself, is read anew next time and stands in when that fails', async () => {
    let n = 0;
    let down = false;
    const h = createFetcher((async () => (down ? new Response('', { status: 503 }) : new Response(`{"v":${++n}}`))) as typeof fetch);
    await h({ url });
    expect(await h({ url, stale: true })).toEqual({ ok: true, data: null });
    expect(n).toBe(1);
    expect(await h({ url })).toEqual({ ok: true, data: { v: 2 } });
    await h({ url, stale: true });
    down = true;
    expect(await h({ url })).toEqual({ ok: true, data: { v: 2 } });
  });

  it('a read under way then is older news: it doesn’t count as new', async () => {
    const answers: ((r: Response) => void)[] = [];
    const h = createFetcher((() => new Promise<Response>((r) => answers.push(r))) as typeof fetch);
    const old = h({ url });
    await h({ url, stale: true });
    answers[0]!(new Response('{"v":"old"}'));
    await old;
    const next = h({ url });
    expect(answers).toHaveLength(2);
    answers[1]!(new Response('{"v":"new"}'));
    expect(await next).toEqual({ ok: true, data: { v: 'new' } });
  });
});
