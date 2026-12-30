// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { App, BADGE_REFRESH_MS } from '../src/content/app';
import { CYEXTV_EVENTS, ChannelLive, RELOAD_MS, SEVENTV_EVENTS } from '../src/live/sources';
import { LiveSocket, MAX_DELAY, type SocketLike } from '../src/live/socket';
import { DEFAULTS, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import * as F from './fixtures';

/** A WebSocket stand-in the test drives by hand. */
class FakeSocket implements SocketLike {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  closed: number | undefined;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number) {
    this.closed = code;
    this.readyState = 3;
    this.onclose?.({});
  }
}
const factory = (url: string) => new FakeSocket(url);

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('the live socket', () => {
  it('backs off from 1 s to 60 s, with jitter', () => {
    expect(LiveSocket.delay(0, () => 0.5)).toBe(1000);
    expect(LiveSocket.delay(3, () => 0.5)).toBe(8000);
    expect(LiveSocket.delay(20, () => 0.5)).toBe(MAX_DELAY);
    expect(LiveSocket.delay(0, () => 0)).toBe(800);
    expect(LiveSocket.delay(0, () => 1)).toBe(1200);
  });

  it('reconnects after a drop and after silence, and stops for good', () => {
    const frames: unknown[] = [];
    const s = new LiveSocket('wss://x', { open() {}, frame: (d) => void frames.push(d) }, factory, () => 0.5);
    s.start();
    FakeSocket.all[0]!.open();
    FakeSocket.all[0]!.close();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1]!.open();
    // 90 s without a frame: treated as dead and replaced.
    vi.advanceTimersByTime(90_000);
    expect(FakeSocket.all[1]!.closed).toBe(4000);
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(3);
    s.stop();
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(3);
  });
});

describe('the providers’ live updates', () => {
  it('subscribes to the channel and its set on cyex.tv, answers heartbeats, and reloads once for a burst', () => {
    const changed = vi.fn();
    const live = new ChannelLive(factory);
    live.watch({ platform: 'twitch', channelId: '141981764', cyextvSet: 'S1', seventvSet: 'X', cyextv: true, seventv: false }, changed);
    const ws = FakeSocket.all[0]!;
    expect(ws.url).toBe(CYEXTV_EVENTS);
    ws.open();
    ws.receive({ op: 'hello', d: { session_id: 's', heartbeat_interval: 20000, max_subscriptions: 500 } });
    expect(ws.sent).toEqual([{ op: 'subscribe', d: { topics: ['channel:twitch:141981764', 'set:S1'] } }]);
    ws.receive({ op: 'heartbeat', d: {} });
    expect(ws.sent.at(-1)).toEqual({ op: 'heartbeat', d: {} });
    ws.receive({ op: 'dispatch', d: { id: '1', type: 'set.emote_added', data: {} } });
    ws.receive({ op: 'dispatch', d: { id: '2', type: 'set.emote_added', data: {} } });
    ws.receive({ op: 'resync', d: {} });
    vi.advanceTimersByTime(RELOAD_MS[1]);
    expect(changed).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it.each([
    ['cyex.tv', CYEXTV_EVENTS, { op: 'dispatch', d: { type: 'set.emote_added', data: {} } }],
    ['7TV', SEVENTV_EVENTS, { op: 0, d: { type: 'emote_set.update', body: { id: '01SET' } } }],
  ])('two viewers don’t read an edited %s set in the same moment, and each reads a burst once', (_name, url, edit) => {
    const random = vi.spyOn(Math, 'random');
    onTestFinished(() => random.mockRestore());
    const viewer = (r: number) => {
      const seen: number[] = [];
      const live = new ChannelLive(factory);
      live.watch({ platform: 'twitch', channelId: '1', cyextvSet: 'S1', seventvSet: '01SET', cyextv: true, seventv: true }, () => seen.push(Date.now()));
      const ws = FakeSocket.all.filter((s) => s.url === url).at(-1)!;
      // The dice of this viewer; a second throw within the burst would show.
      return { live, seen, edit: (first: boolean) => (random.mockReturnValue(first ? r : 1 - r), ws.receive(edit)) };
    };
    const [early, late] = [viewer(0.1), viewer(0.9)];
    for (let i = 0; i < 5; i++) {
      for (const v of [early, late]) v.edit(i === 0);
      if (i < 4) vi.advanceTimersByTime(500);
    }
    const from = Date.now();
    vi.advanceTimersByTime(20_000);
    expect([early.seen, late.seen].map((s) => s.map((at) => at - from))).toEqual([[1400], [4600]]);
    for (const v of [early, late]) v.live.stop();
  });

  it('says which provider’s set changed', () => {
    // The shortest wait.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    onTestFinished(() => random.mockRestore());
    const changed = vi.fn();
    const live = new ChannelLive(factory);
    live.watch({ platform: 'twitch', channelId: '1', cyextvSet: 'S1', seventvSet: '01SET', cyextv: true, seventv: true }, changed);
    const [cyex, seven] = [CYEXTV_EVENTS, SEVENTV_EVENTS].map((url) => FakeSocket.all.find((s) => s.url === url)!);
    cyex!.receive({ op: 'dispatch', d: {} });
    vi.advanceTimersByTime(1000);
    seven!.receive({ op: 0, d: { type: 'emote_set.update', body: { id: '01SET' } } });
    vi.advanceTimersByTime(500);
    cyex!.receive({ op: 'resync', d: {} });
    vi.advanceTimersByTime(1000);
    expect(changed.mock.calls).toEqual([[['cyextv']], [['7tv', 'cyextv']]]);
    live.stop();
  });

  describe('topics cyex.tv’s service has no room for', () => {
    const TOPICS = ['channel:twitch:1', 'set:S1'];
    const ack = (topics: string[], errors: Record<string, string> = {}) => ({ op: 'ack', d: { op: 'subscribe', topics, errors } });
    const BUSY = ack([], { 'channel:twitch:1': 'busy', 'set:S1': 'busy' });
    const start = () => {
      // The shortest waits.
      const random = vi.spyOn(Math, 'random').mockReturnValue(0);
      onTestFinished(() => random.mockRestore());
      const changed = vi.fn();
      const live = new ChannelLive(factory);
      live.watch({ platform: 'twitch', channelId: '1', cyextvSet: 'S1', cyextv: true, seventv: false }, changed);
      const ws = FakeSocket.all[0]!;
      ws.open();
      ws.receive({ op: 'hello', d: { heartbeat_interval: 1_000_000 } });
      expect(ws.sent.splice(0)).toEqual([{ op: 'subscribe', d: { topics: TOPICS } }]);
      return { live, ws, changed };
    };

    it('are asked for again after longer and longer waits, and the set is read again once they are in', () => {
      const { live, ws, changed } = start();
      const askedAfter = (ms: number) => {
        vi.advanceTimersByTime(ms - 1);
        expect(ws.sent, `before ${ms} ms`).toEqual([]);
        vi.advanceTimersByTime(1);
        return ws.sent.splice(0);
      };
      ws.receive(BUSY);
      for (const wait of [20_000, 40_000, 80_000, 150_000, 150_000]) {
        expect(askedAfter(wait)).toEqual([{ op: 'subscribe', d: { topics: TOPICS } }]);
        ws.receive(BUSY);
      }
      expect(changed).not.toHaveBeenCalled();
      askedAfter(150_000);
      ws.receive(ack(['channel:twitch:1'], { 'set:S1': 'busy' }));
      expect(askedAfter(150_000)).toEqual([{ op: 'subscribe', d: { topics: ['set:S1'] } }]);
      expect(changed).toHaveBeenCalledTimes(1);
      ws.receive(ack(['set:S1']));
      vi.advanceTimersByTime(600_000);
      expect([ws.sent, changed.mock.calls]).toEqual([[], [[['cyextv']], [['cyextv']]]]);
      live.stop();
    });

    it('aren’t asked for again on a connection that is gone, or when another channel is watched', () => {
      const { live, ws } = start();
      ws.receive(BUSY);
      ws.close();
      vi.advanceTimersByTime(1000);
      const next = FakeSocket.all[1]!;
      next.open();
      next.receive({ op: 'hello', d: { heartbeat_interval: 1_000_000 } });
      vi.advanceTimersByTime(600_000);
      expect([ws.sent, next.sent]).toEqual([[], [{ op: 'subscribe', d: { topics: TOPICS } }]]);
      next.receive(BUSY);
      live.watch({ platform: 'twitch', channelId: '2', cyextv: true, seventv: false }, () => {});
      vi.advanceTimersByTime(600_000);
      expect(next.sent).toHaveLength(1);
      live.stop();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stay out when they are refused for another reason', () => {
      const { live, ws, changed } = start();
      ws.receive(ack(['channel:twitch:1'], { 'set:S1': 'invalid_topic' }));
      vi.advanceTimersByTime(600_000);
      expect(ws.sent).toEqual([]);
      expect(changed).not.toHaveBeenCalled();
      live.stop();
    });
  });

  it('follows the channel’s 7TV emote set and reconnects when 7TV asks', () => {
    const changed = vi.fn();
    const live = new ChannelLive(factory);
    live.watch({ platform: 'kick', channelId: '9', seventvSet: '01SET', cyextv: false, seventv: true }, changed);
    const ws = FakeSocket.all[0]!;
    expect(ws.url).toBe(SEVENTV_EVENTS);
    ws.open();
    ws.receive({ op: 1, d: { heartbeat_interval: 45000, session_id: 'x' } });
    expect(ws.sent).toEqual([{ op: 35, d: { type: 'emote_set.update', condition: { object_id: '01SET' } } }]);
    ws.receive({ op: 0, d: { type: 'emote_set.update', body: { id: '01SET' } } });
    // Someone else's set (the cosmetics subscription brings those too) doesn't count.
    ws.receive({ op: 0, d: { type: 'emote_set.update', body: { id: '01OTHER' } } });
    ws.receive({ op: 0, d: { type: 'user.update', body: {} } });
    vi.advanceTimersByTime(RELOAD_MS[1]);
    expect(changed).toHaveBeenCalledTimes(1);
    ws.receive({ op: 4, d: {} });
    expect(ws.closed).toBe(4001);
    live.stop();
  });

  it('opens no 7TV socket without a 7TV set', () => {
    const live = new ChannelLive(factory);
    live.watch({ platform: 'twitch', channelId: '1', cyextv: false, seventv: true }, () => {});
    expect(live.count).toBe(0);
  });
});

describe('the app with live updates', () => {
  const answers = (): Record<string, unknown> => ({
    'https://api.cyex.tv/v1/channels/twitch/141981764': F.CYEX_CHANNEL,
    'https://api.cyex.tv/v1/sets/S1': F.CYEX_SET,
    'https://7tv.io/v3/users/twitch/141981764': { emote_set: { ...F.SEVENTV_USER.emote_set, id: '01SET' } },
  });
  async function open(fetch: (url: string, init?: { fresh?: boolean }) => Promise<unknown>, settings = DEFAULTS) {
    const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '141981764', login: 'lumen_fox' }) };
    const app = new App({ site, fetch, settings: { ...settings }, sockets: factory });
    await app.syncChannel();
    await app.channelLoad;
    return app;
  }
  /** An event, and the longest the app waits for more of them. */
  const event = async (url: string, frame: unknown) => {
    FakeSocket.all.find((s) => s.url === url)!.receive(frame);
    await vi.advanceTimersByTimeAsync(RELOAD_MS[1]);
  };

  it('an event reloads its own provider’s set, and asks the others nothing', async () => {
    const known = answers();
    let asked: string[] = [];
    const app = await open(async (url) => (asked.push(new URL(url).hostname), url in known ? known[url] : null));
    expect([...new Set(asked)].sort()).toEqual(['7tv.io', 'api.betterttv.net', 'api.cyex.tv', 'api.frankerfacez.com']);
    asked = [];
    await event(CYEXTV_EVENTS, { op: 'dispatch', d: { type: 'set.emote_added', data: {} } });
    expect([...new Set(asked)]).toEqual(['api.cyex.tv']);
    asked = [];
    await event(SEVENTV_EVENTS, { op: 0, d: { type: 'emote_set.update', body: { id: '01SET' } } });
    expect(asked).toEqual(['7tv.io']);
    app.stop();
  });

  it.each([['with', {}], ['without', { cosmetics: { cyextv: false, cyexdeck: false, '7tv': false, bttv: false, ffz: false } }]])('reads BTTV’s and FFZ’s sets again every half hour, as they tell nobody of a change (%s badges)', async (_name, settings) => {
    const known = answers();
    const [bttv, ffz] = ['https://api.betterttv.net/3/cached/users/twitch/141981764', 'https://api.frankerfacez.com/v1/room/id/141981764'];
    known[bttv] = { channelEmotes: [{ id: 'b1', code: 'oldOne', imageType: 'png' }], sharedEmotes: [] };
    const asked: [string, boolean][] = [];
    const app = await open(async (url, init) => (asked.push([url, !!init?.fresh]), url in known ? known[url] : null), merge(settings));
    app.start();
    await vi.advanceTimersByTimeAsync(1000);
    asked.length = 0;
    known[bttv] = { channelEmotes: [{ id: 'b2', code: 'newOne', imageType: 'png' }], sharedEmotes: [] };
    await vi.advanceTimersByTimeAsync(BADGE_REFRESH_MS);
    expect(asked.filter(([url, fresh]) => fresh && /\/users\/|\/room\/id\/|\/channels\/|\/sets\//.test(url)).map(([url]) => url).sort()).toEqual([bttv, ffz]);
    expect([app.index.find('oldOne'), app.index.find('newOne')?.id]).toEqual([undefined, 'b2']);
    app.stop();
  });

  it('a change not read yet is still read after a settings change', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(1);
    onTestFinished(() => random.mockRestore());
    const known = answers();
    const fetch = async (url: string) => (url in known ? known[url] : null);
    const app = await open(fetch);
    app.start();
    await vi.advanceTimersByTimeAsync(10);
    const edit = () => FakeSocket.all.filter((s) => s.url === CYEXTV_EVENTS && s.readyState !== 3).forEach((s) => s.receive({ op: 'dispatch', d: { type: 'set.emote_removed', data: {} } }));
    edit();
    const next = new App({ site: { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '141981764', login: 'lumen_fox' }) }, fetch, settings: { ...DEFAULTS }, sockets: factory, known: app.known(DEFAULTS)! });
    app.stop({ keepDrawn: true });
    next.start();
    await vi.advanceTimersByTimeAsync(10);
    known['https://api.cyex.tv/v1/sets/S1'] = { ...F.CYEX_SET, emotes: F.CYEX_SET.emotes.slice(1) };
    expect(next.index.find('pogHop')).toBeDefined();
    await vi.advanceTimersByTimeAsync(RELOAD_MS[1]);
    expect(next.index.find('pogHop')).toBeUndefined();
    next.stop();
  });

  it('of two loads of one set the later one counts, whichever is answered last', async () => {
    const known = answers();
    const held: ((v: unknown) => void)[] = [];
    let hold = false;
    const app = await open(async (url) => (hold && url.endsWith('/sets/S1') ? new Promise((r) => held.push(r)) : url in known ? known[url] : null));
    hold = true;
    for (let i = 0; i < 2; i++) await event(CYEXTV_EVENTS, { op: 'dispatch', d: {} });
    expect(held).toHaveLength(2);
    held[1]!({ ...F.CYEX_SET, emotes: F.CYEX_SET.emotes.slice(1) });
    await vi.advanceTimersByTimeAsync(10);
    held[0]!(F.CYEX_SET);
    await vi.advanceTimersByTimeAsync(10);
    expect(app.index.find('pogHop')).toBeUndefined();
    app.stop();
  });

  it('watches the channel after loading it, and reloads its sets fresh on a change', async () => {
    const answers: Record<string, unknown> = {
      'https://api.cyex.tv/v1/channels/twitch/141981764': F.CYEX_CHANNEL,
      'https://api.cyex.tv/v1/sets/S1': F.CYEX_SET,
      'https://7tv.io/v3/users/twitch/141981764': { emote_set: { ...F.SEVENTV_USER.emote_set, id: '01SET' } },
    };
    const calls: { url: string; fresh: boolean | undefined }[] = [];
    const fetch = async (url: string, init?: { fresh?: boolean }) => {
      calls.push({ url, fresh: init?.fresh });
      return url in answers ? answers[url] : null;
    };
    const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '141981764', login: 'lumen_fox' }) };
    const app = new App({ site, fetch, settings: { ...DEFAULTS }, sockets: factory });
    await app.syncChannel();
    await app.channelLoad;
    expect(FakeSocket.all.map((s) => s.url).sort()).toEqual([CYEXTV_EVENTS, SEVENTV_EVENTS]);
    expect(app.index.find('pogHop')).toBeDefined();

    // cyex.tv says the set changed: pogHop is gone now.
    answers['https://api.cyex.tv/v1/sets/S1'] = { ...F.CYEX_SET, emotes: F.CYEX_SET.emotes.slice(1) };
    const cyex = FakeSocket.all.find((s) => s.url === CYEXTV_EVENTS)!;
    cyex.open();
    cyex.receive({ op: 'dispatch', d: { id: '9', type: 'set.emote_removed', data: {} } });
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(RELOAD_MS[1]);
    expect(calls.slice(before).every((c) => c.fresh === true)).toBe(true);
    expect(app.index.find('pogHop')).toBeUndefined();
    app.stop();
    expect(FakeSocket.all.every((s) => s.closed !== undefined || s.readyState === 0)).toBe(true);
  });
});
