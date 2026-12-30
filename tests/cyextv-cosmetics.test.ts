// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { App } from '../src/content/app';
import {
  CyexCosmetics, SHOWN_MAX,
  type CyexPaint,
  MAX_SHADOWS,
  MAX_STOPS,
  imageUrl,
  lookupUsers,
  paintCss,
  parseBadge,
  parseCatalog,
  parsePaint,
  probeAvif,
  avifSupported,
  safeColor,
} from '../src/cosmetics/cyextv';
import { CosmeticsLive, MAX_USER_TOPICS } from '../src/live/cosmetics';
import type { SocketLike } from '../src/live/socket';
import { CYEXTV_EVENTS } from '../src/live/sources';
import { DEFAULTS, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const CDN = 'https://cdn.cyex.tv/cosmetics/badges/abc123';
const file = (name: string, scale: number, is_static = false, format = 'webp') => ({ name, format, scale, width: 18 * scale, height: 18 * scale, size: 100, is_static });
const IMAGE = {
  id: 'I1',
  kind: 'badge',
  host: CDN,
  files: [file('1x.webp', 1), file('2x.webp', 2), file('4x.webp', 4), file('1x.avif', 1, false, 'avif'), file('1x_static.webp', 1, true), file('2x_static.webp', 2, true), file('4x_static.webp', 4, true)],
  animated: true,
  ready: true,
};
const BADGE = { id: 'B1', name: 'Sample: Early', tooltip: 'Early supporter', image: IMAGE };
const PAINT_IMG = {
  id: 'I2',
  kind: 'paint',
  host: 'https://cdn.cyex.tv/cosmetics/paints/def456',
  files: [file('1x.webp', 1), file('1x_static.webp', 1, true)],
  animated: true,
  ready: true,
};
const linear = (over: Partial<CyexPaint> = {}): CyexPaint => ({
  id: 'P1',
  name: 'Sunset',
  kind: 'linear_gradient',
  angle: 90,
  repeat: false,
  shape: 'circle',
  stops: [
    { at: 0, color: '#ff8800' },
    { at: 1, color: '#aa00ffcc' },
  ],
  shadows: [],
  ...over,
});
const RAW_PAINT = { id: 'P1', name: 'Sunset', kind: 'linear_gradient', angle: 90, repeat: false, shape: 'circle', color: '#FFAA00', stops: [{ at: 0, color: '#FF8800' }, { at: 1, color: '#AA00FFCC' }], shadows: [] };

describe('paintCss', () => {
  it('draws a linear gradient from angle and stops', () => {
    expect(paintCss(linear({ angle: 45 }), { animated: true })).toEqual({
      backgroundImage: 'linear-gradient(45deg, #ff8800 0%, #aa00ffcc 100%)',
      backgroundSize: 'cover',
      backgroundRepeat: 'no-repeat',
      filter: '',
    });
  });

  it('draws radial gradients as circle or ellipse', () => {
    const p = (shape: 'circle' | 'ellipse') => paintCss(linear({ kind: 'radial_gradient', shape }), { animated: true })!.backgroundImage;
    expect(p('circle')).toBe('radial-gradient(circle, #ff8800 0%, #aa00ffcc 100%)');
    expect(p('ellipse')).toBe('radial-gradient(ellipse, #ff8800 0%, #aa00ffcc 100%)');
  });

  it('repeats gradients', () => {
    expect(paintCss(linear({ repeat: true }), { animated: true })!.backgroundImage).toMatch(/^repeating-linear-gradient\(90deg,/);
    expect(paintCss(linear({ kind: 'radial_gradient', repeat: true }), { animated: true })!.backgroundImage).toMatch(/^repeating-radial-gradient\(circle,/);
  });

  it('keeps hard stops (two stops at the same place) and rounds positions', () => {
    const css = paintCss(
      linear({ stops: [{ at: 0, color: '#ff0000' }, { at: 0.5, color: '#ff0000' }, { at: 0.5, color: '#0000ff' }, { at: 0.3333, color: '#00ff00' }] }),
      { animated: true },
    )!;
    expect(css.backgroundImage).toBe('linear-gradient(90deg, #ff0000 0%, #ff0000 50%, #0000ff 50%, #00ff00 33.33%)');
  });

  it('turns shadows into drop-shadow filters, capped and clamped', () => {
    const shadows = [
      { x: 1, y: 2, radius: 3, color: '#000000' },
      { x: -16, y: 16, radius: 16, color: '#ff000080' },
      { x: 0, y: 0, radius: 1, color: '#111111' },
      { x: 0, y: 0, radius: 1, color: '#222222' },
    ];
    const css = paintCss(linear({ shadows }), { animated: true })!;
    expect(css.filter).toBe('drop-shadow(1px 2px 3px #000000) drop-shadow(-8px 8px 8px #ff000080) drop-shadow(0px 0px 1px #111111)');
    expect(css.filter.match(/drop-shadow/g)).toHaveLength(MAX_SHADOWS);
  });

  it('draws an image paint with the picture, clipped to the text by the caller', () => {
    const paint: CyexPaint = { ...linear(), kind: 'image', stops: [], image: { url: 'https://cdn.cyex.tv/p/1x.webp', still: 'https://cdn.cyex.tv/p/1x_static.webp' } };
    // a flat layer in the text colour under the picture: a picture that fails or has see-through parts leaves a readable name
    expect(paintCss(paint, { animated: true })).toEqual({
      backgroundImage: 'url("https://cdn.cyex.tv/p/1x.webp"), linear-gradient(currentColor, currentColor)',
      backgroundSize: 'cover, 100% 100%',
      backgroundRepeat: 'no-repeat, no-repeat',
      filter: '',
    });
    expect(paintCss({ ...paint, repeat: true }, { animated: true })).toMatchObject({ backgroundSize: 'auto 100%, 100% 100%', backgroundRepeat: 'repeat, no-repeat' });
  });

  it('uses the still frame when animations are off', () => {
    const paint: CyexPaint = { ...linear(), kind: 'image', stops: [], image: { url: 'https://cdn.cyex.tv/p/1x.webp', still: 'https://cdn.cyex.tv/p/1x_static.webp' } };
    expect(paintCss(paint, { animated: false })!.backgroundImage).toBe('url("https://cdn.cyex.tv/p/1x_static.webp"), linear-gradient(currentColor, currentColor)');
    // Without a still the moving picture is all there is.
    expect(paintCss({ ...paint, image: { url: 'https://cdn.cyex.tv/p/1x.webp' } }, { animated: false })!.backgroundImage).toContain('1x.webp');
  });

  it('falls back to the colour when it cannot draw, and to nothing without one', () => {
    const one = linear({ stops: [{ at: 0, color: '#ff0000' }], color: '#123456' });
    expect(paintCss(one, { animated: true })).toEqual({ backgroundImage: '', backgroundSize: '', backgroundRepeat: '', filter: '', color: '#123456' });
    expect(paintCss({ ...one, color: undefined } as CyexPaint, { animated: true })).toBeNull();
  });

  it('never puts a bad colour or address into CSS', () => {
    const evil = linear({
      stops: [{ at: 0, color: 'red; background: url(//evil)' }, { at: 0.5, color: '#ff0000' }, { at: 1, color: '#00ff00' }],
      shadows: [{ x: 0, y: 0, radius: 1, color: 'expression(1)' }],
    });
    const css = paintCss(evil, { animated: true })!;
    expect(css.backgroundImage).toBe('linear-gradient(90deg, #ff0000 50%, #00ff00 100%)');
    expect(css.filter).toBe('');
    const img: CyexPaint = { ...linear(), kind: 'image', stops: [], image: { url: 'https://evil.example/");x' } };
    expect(paintCss(img, { animated: true })).toBeNull();
  });
});

describe('reading the catalog', () => {
  it('accepts only strict colours', () => {
    expect(safeColor('#FFAA00')).toBe('#ffaa00');
    expect(safeColor('#ffaa0080')).toBe('#ffaa0080');
    for (const bad of ['#fa0', 'red', '#ggg000', 'rgb(0,0,0)', '#ffaa00; x', '#ffaa00\n', 5, null]) expect(safeColor(bad)).toBeUndefined();
  });

  it('takes pictures only from https cyex.tv hosts with plain file names', () => {
    expect(imageUrl(CDN, '2x.webp')).toBe(`${CDN}/2x.webp`);
    expect(imageUrl(`${CDN}/`, '2x.webp')).toBe(`${CDN}/2x.webp`);
    expect(imageUrl('https://api.cyex.tv/x', '1x.webp')).toBe('https://api.cyex.tv/x/1x.webp');
    for (const host of ['http://cdn.cyex.tv/a', 'https://evil.example/a', 'https://cdn.cyex.tv.evil.example/a', 'https://user@cdn.cyex.tv/a', 'https://cdn.cyex.tv:8443/a', 'https://cdn.cyex.tv/a?x=1', 'javascript:alert(1)', 'https://cdn.cyex.tv/a"b']) {
      expect(imageUrl(host, '1x.webp'), host).toBeNull();
    }
    for (const name of ['../x.webp', 'a/b.webp', 'a b.webp', '1x.webp"', '']) expect(imageUrl(CDN, name), name).toBeNull();
  });

  it('reads a badge: moving 1x/2x/4x and the first frames', () => {
    const b = parseBadge(BADGE)!;
    expect(b).toMatchObject({ provider: 'cyextv', id: 'B1', title: 'Sample: Early' });
    // The description only stands in for a missing name.
    expect(parseBadge({ ...BADGE, name: '' })?.title).toBe('Early supporter');
    expect(b.urls).toEqual([`${CDN}/1x.webp`, `${CDN}/2x.webp`, `${CDN}/4x.webp`]);
    expect(b.stills).toEqual([`${CDN}/1x_static.webp`, `${CDN}/2x_static.webp`, `${CDN}/4x_static.webp`]);
  });

  it('skips a badge without ready files or from a foreign host', () => {
    expect(parseBadge({ ...BADGE, image: { ...IMAGE, files: [] } })).toBeNull();
    expect(parseBadge({ ...BADGE, image: { ...IMAGE, host: 'https://evil.example/x' } })).toBeNull();
    expect(parseBadge({ ...BADGE, id: '<img onerror=x>' })).toBeNull();
    expect(parseBadge('nope')).toBeNull();
  });

  it('reads paints of each kind and caps stops and shadows', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ at: i / 30, color: '#ffffff' }));
    const p = parsePaint({ ...RAW_PAINT, stops: many, shadows: Array.from({ length: 9 }, () => ({ x: 99, y: -99, radius: 99, color: '#000000' })) })!;
    expect(p.stops).toHaveLength(MAX_STOPS);
    expect(p.shadows).toHaveLength(MAX_SHADOWS);
    expect(p.shadows[0]).toEqual({ x: 8, y: -8, radius: 8, color: '#000000' });
    expect(parsePaint({ ...RAW_PAINT, kind: 'RADIAL_GRADIENT', shape: 'ellipse' })).toMatchObject({ kind: 'radial_gradient', shape: 'ellipse' });
    expect(parsePaint({ ...RAW_PAINT, kind: 'sparkle' })).toBeNull();
    const img = parsePaint({ ...RAW_PAINT, kind: 'image', stops: [], image: PAINT_IMG })!;
    expect(img.image).toEqual({ url: 'https://cdn.cyex.tv/cosmetics/paints/def456/1x.webp', still: 'https://cdn.cyex.tv/cosmetics/paints/def456/1x_static.webp' });
    // An image paint whose picture is missing keeps its colour, or is dropped.
    expect(parsePaint({ ...RAW_PAINT, kind: 'image', image: null })).toMatchObject({ color: '#ffaa00' });
    expect(parsePaint({ ...RAW_PAINT, color: null, kind: 'image', image: null })).toBeNull();
  });

  describe('AVIF paints', () => {
    const sized = (name: string, scale: number, size: number, format = 'webp', is_static = false) => ({ ...file(name, scale, is_static, format), size });
    const image = (...files: unknown[]) => parsePaint({ ...RAW_PAINT, kind: 'image', stops: [], image: { ...PAINT_IMG, files } })!.image!;
    const dir = PAINT_IMG.host;

    it('takes the AVIF of the size it would pick anyway, when lighter', () => {
      const img = image(
        sized('1x.webp', 1, 2600), sized('2x.webp', 2, 9000), sized('4x.webp', 4, 30000), sized('1x_static.webp', 2, 50, 'webp', true),
        sized('1x.avif', 1, 700, 'avif'), sized('2x.avif', 2, 2000, 'avif'), sized('4x.avif', 4, 6000, 'avif'),
      );
      expect(img).toEqual({ url: `${dir}/2x.webp`, still: `${dir}/1x_static.webp`, avif: `${dir}/2x.avif` });
      const css = (animated: boolean, avif?: boolean) => paintCss({ ...linear(), kind: 'image', image: img }, { animated, avif })!.backgroundImage;
      expect(css(true, true)).toContain('/2x.avif"');
      expect(css(true, false)).toContain('/2x.webp"');
      expect(css(true)).toContain('/2x.webp"');
      expect(css(false, true)).toContain('/1x_static.webp"');
    });

    it('keeps WebP when the AVIF is not lighter, missing, of another size, unsized or a still', () => {
      const webp = sized('2x.webp', 2, 900);
      for (const other of [
        [sized('2x.avif', 2, 900, 'avif')],
        [sized('2x.avif', 2, 901, 'avif')],
        [],
        [sized('1x.avif', 1, 10, 'avif')],
        [{ ...sized('2x.avif', 2, 10, 'avif'), size: undefined }],
        [sized('2x_static.avif', 2, 10, 'avif', true)],
      ])
        expect(image(webp, ...other)).toEqual({ url: `${dir}/2x.webp` });
      expect(image({ ...webp, size: undefined }, sized('2x.avif', 2, 10, 'avif'))).toEqual({ url: `${dir}/2x.webp` });
    });

    it('holds the AVIF address to the same checks', () => {
      expect(image(sized('2x.webp', 2, 900), sized('../2x.avif', 2, 10, 'avif')).avif).toBeUndefined();
    });

    it('asks the browser once it can decode one, and tries again after a failure', async () => {
      vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('no')));
      await probeAvif();
      expect(avifSupported()).toBe(false);
      const decode = vi.fn(async (_: Blob) => ({ close() {} }));
      vi.stubGlobal('createImageBitmap', decode);
      await probeAvif();
      await probeAvif();
      expect(avifSupported()).toBe(true);
      expect(decode).toHaveBeenCalledTimes(1);
      expect(decode.mock.calls[0]![0].type).toBe('image/avif');
      vi.unstubAllGlobals();
    });
  });

  it('a broken entry never loses the rest of the catalog', () => {
    const c = parseCatalog({ badges: [BADGE, { id: 'x' }, 7], paints: [RAW_PAINT, null] })!;
    expect([...c.badges.keys()]).toEqual(['B1']);
    expect([...c.paints.keys()]).toEqual(['P1']);
    expect(parseCatalog(null)).toBeNull();
  });
});

describe('what chatters show', () => {
  it('asks for the chatters in one request and reads who shows what', async () => {
    const fetch = vi.fn(async () => ({ users: [{ platform_user_id: '1', badge_id: 'B1', paint_id: null }, { platform_user_id: 'x1', badge_id: 'B1' }, { platform_user_id: '2', paint_id: 'P1' }, { platform_user_id: '3' }] }));
    const found = await lookupUsers(fetch, 'kick', ['1', '2', '2', '3', 'abc']);
    expect(fetch).toHaveBeenCalledWith('https://api.cyex.tv/v1/cosmetics/users?platform=kick&ids=1,2,3');
    expect([...found]).toEqual([['1', { badgeId: 'B1' }], ['2', { paintId: 'P1' }]]);
    expect(await lookupUsers(fetch, 'twitch', [])).toEqual(new Map());
  });

  it('keeps the catalog and who wears what, and follows events', () => {
    const c = new CyexCosmetics('twitch');
    c.setCatalog(parseCatalog({ badges: [BADGE], paints: [RAW_PAINT] })!);
    expect(c.setUsers(['1', '2'], new Map([['1', { badgeId: 'B1', paintId: 'P1' }]]))).toEqual(['1']);
    expect(c.badgeOf('1')?.id).toBe('B1');
    expect(c.paintOf('2')).toBeUndefined();
    // A paint changes under the same ID: its wearers are told.
    expect(c.handle('cosmetic.updated', { cosmetic_kind: 'paint', cosmetic_id: 'P1', cosmetic: { ...RAW_PAINT, name: 'Dusk' } })).toEqual(['1']);
    expect(c.paintOf('1')?.name).toBe('Dusk');
    // Deleted: gone, wearers told.
    expect(c.handle('cosmetic.deleted', { cosmetic_kind: 'badge', cosmetic_id: 'B1' })).toEqual(['1']);
    expect(c.badgeOf('1')).toBeUndefined();
    // A new selection arrives on the chatter's topic; clearing both removes them.
    expect(c.handle('user.cosmetics_updated', { topic: 'user:twitch:2', badge_id: null, paint_id: 'P1' })).toEqual(['2']);
    expect(c.paintOf('2')?.id).toBe('P1');
    expect(c.handle('user.cosmetics_updated', { topic: 'user:twitch:2', badge_id: null, paint_id: null })).toEqual(['2']);
    expect(c.paintOf('2')).toBeUndefined();
    // Other platform or junk: ignored.
    expect(c.handle('user.cosmetics_updated', { topic: 'user:kick:2', paint_id: 'P1' })).toEqual([]);
    expect(c.handle('cosmetic.created', 'x')).toEqual([]);
    expect(c.handle('cosmetic.created', { cosmetic_kind: 'sticker', cosmetic_id: 'S' })).toEqual([]);
  });
});

type FakeSocket = SocketLike & { url: string; sent: any[]; receive(f: unknown): void; open(): void };
function sockets() {
  const all: FakeSocket[] = [];
  const factory = (url: string): SocketLike => {
    const s: FakeSocket = {
      url,
      readyState: 0,
      sent: [],
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send(d: string) {
        this.sent.push(JSON.parse(d));
      },
      close() {},
      receive(f: unknown) {
        this.onmessage?.({ data: JSON.stringify(f) });
      },
      open() {
        this.readyState = 1;
        this.onopen?.({});
      },
    };
    all.push(s);
    return s;
  };
  return { all, factory };
}

afterEach(() => vi.useRealTimers());

describe('the cosmetics socket', () => {
  it('subscribes to cosmetics and the chatters asked about, and passes events on', () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    const events: unknown[] = [];
    const resync = vi.fn();
    const live = new CosmeticsLive('twitch', { event: (t, d) => events.push([t, d]), resync }, factory);
    live.start();
    const ws = all[0]!;
    expect(ws.url).toBe(CYEXTV_EVENTS);
    ws.open();
    ws.receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    expect(ws.sent).toEqual([{ op: 'subscribe', d: { topics: ['cosmetics'] } }]);
    live.watchUsers(['1', '2', 'abc']);
    vi.advanceTimersByTime(250);
    expect(ws.sent[1]).toEqual({ op: 'subscribe', d: { topics: ['user:twitch:1', 'user:twitch:2'] } });
    ws.receive({ op: 'dispatch', d: { type: 'user.cosmetics_updated', data: { topic: 'user:twitch:1', badge_id: 'B1' } } });
    ws.receive({ op: 'dispatch', d: { type: 'set.emote_added', data: {} } });
    expect(events).toEqual([['user.cosmetics_updated', { topic: 'user:twitch:1', badge_id: 'B1' }]]);
    ws.receive({ op: 'heartbeat', d: {} });
    expect(ws.sent.at(-1)).toEqual({ op: 'heartbeat', d: {} });
    ws.receive({ op: 'resync', d: {} });
    expect(resync).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it('resubscribes everything after a reconnect and asks for a resync', () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    const resync = vi.fn();
    const live = new CosmeticsLive('kick', { event() {}, resync }, factory);
    live.start();
    all[0]!.open();
    all[0]!.receive({ op: 'hello', d: {} });
    live.watchUsers(['7']);
    vi.advanceTimersByTime(250);
    all[0]!.onclose?.({});
    vi.advanceTimersByTime(60_000);
    const ws = all[1]!;
    ws.open();
    ws.receive({ op: 'hello', d: {} });
    expect(ws.sent).toEqual([{ op: 'subscribe', d: { topics: ['cosmetics'] } }, { op: 'subscribe', d: { topics: ['user:kick:7'] } }]);
    expect(resync).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it('lets go of who talked longest ago past the topic limit', () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    const live = new CosmeticsLive('twitch', { event() {}, resync() {} }, factory);
    live.start();
    const ws = all[0]!;
    ws.open();
    ws.receive({ op: 'hello', d: {} });
    live.watchUsers(Array.from({ length: MAX_USER_TOPICS }, (_, i) => String(i + 1)));
    vi.advanceTimersByTime(1000);
    // The first one is still talking.
    live.watchUsers(['1']);
    live.watchUsers(['9001']);
    vi.advanceTimersByTime(250);
    expect(ws.sent.filter((f) => f.op === 'unsubscribe').map((f) => f.d.topics)).toEqual([['user:twitch:2']]);
    expect(ws.sent.at(-1)).toEqual({ op: 'subscribe', d: { topics: ['user:twitch:9001'] } });
    expect([live.follows('1'), live.follows('2')]).toEqual([true, false]);
    live.stop();
  });

  it('a flood of new names sends few frames, and none for those it never asked for', () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    const live = new CosmeticsLive('twitch', { event() {}, resync() {} }, factory);
    live.start();
    const ws = all[0]!;
    ws.open();
    ws.receive({ op: 'hello', d: {} });
    ws.sent.length = 0;
    for (let i = 1; i <= 20_000; i++) live.watchUsers([String(i)]);
    vi.advanceTimersByTime(250);
    expect(ws.sent.map((f) => [f.op, (f.d.topics as string[]).length])).toEqual(Array.from({ length: MAX_USER_TOPICS / 100 }, () => ['subscribe', 100]));
    live.stop();
  });

  it('stays within 10 frames a second in a chat where somebody new talks all the time', () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    const live = new CosmeticsLive('twitch', { event() {}, resync() {} }, factory);
    live.start();
    const ws = all[0]!;
    ws.open();
    ws.receive({ op: 'hello', d: {} });
    let id = 0;
    let most = 0;
    let topics = 0;
    for (let second = 0; second < 30; second++) {
      ws.sent.length = 0;
      // 50 new people a second, each by themselves.
      for (let n = 0; n < 50; n++) {
        live.watchUsers([String(++id)]);
        vi.advanceTimersByTime(20);
      }
      most = Math.max(most, ws.sent.length);
      for (const f of ws.sent) if (f.op !== 'heartbeat') topics += (f.op === 'subscribe' ? 1 : -1) * (f.d.topics as string[]).length;
      expect(topics).toBeLessThanOrEqual(500);
    }
    expect(most).toBeLessThan(10);
    expect(live.follows(String(id))).toBe(true);
    live.stop();
  });
});

it('topics the service had no room for are asked for again, only those still wanted, and what was missed is read once', () => {
  vi.useFakeTimers();
  // The shortest waits.
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  onTestFinished(() => random.mockRestore());
  const { all, factory } = sockets();
  const resync = vi.fn();
  const live = new CosmeticsLive('twitch', { event() {}, resync }, factory, true);
  live.start();
  const ws = all[0]!;
  ws.open();
  ws.receive({ op: 'hello', d: { heartbeat_interval: 1_000_000 } });
  const users = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
  /** The topics of each subscribe since the last look. */
  const asked = () => ws.sent.splice(0).filter((f) => f.op === 'subscribe').map((f) => f.d.topics as string[]);
  const answer = (topics: string[], errors: string[] = []) => ws.receive({ op: 'ack', d: { op: 'subscribe', topics, errors: Object.fromEntries(errors.map((t) => [t, 'busy'])) } });

  live.watchSets(['S1', 'S2']);
  live.watchUsers(users(1, 150));
  vi.advanceTimersByTime(250);
  for (const topics of asked()) answer([], topics);
  // Let go meanwhile: a set, and the 20 oldest chatters. The new ones find room.
  live.watchSets(['S2']);
  live.watchUsers(users(151, MAX_USER_TOPICS + 20));
  vi.advanceTimersByTime(250);
  for (const topics of asked()) answer(topics);
  expect(resync).not.toHaveBeenCalled();

  vi.advanceTimersByTime(20_000);
  const [first, second, ...more] = asked();
  expect([first!.length, second!.length, more]).toEqual([100, 33, []]);
  expect([...first!, ...second!].sort()).toEqual(['cosmetics', 'global', 'set:S2', ...users(21, 150).map((id) => `user:twitch:${id}`)].sort());
  answer(first!);
  expect(resync).not.toHaveBeenCalled();
  answer([], second!);
  expect(resync).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(40_000);
  expect(asked()).toEqual([second]);
  live.stop();
  expect(vi.getTimerCount()).toBe(0);
});

describe('the app', () => {
  const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '5', login: 'x' }) };
  const row = (uid: string, name: string) =>
    `<div data-a-target="chat-line-message" data-cyextv-uid="${uid}"><span class="chat-line__username"><span class="chat-author__display-name">${name}</span></span><span data-a-target="chat-line-message-body"></span></div>`;
  const answers = (calls: string[] = []) => async (url: string) => {
    calls.push(url);
    if (url === 'https://api.cyex.tv/v1/cosmetics') return { badges: [BADGE], paints: [RAW_PAINT] };
    if (url.startsWith('https://api.cyex.tv/v1/cosmetics/users')) return { users: [{ platform_user_id: '1', badge_id: 'B1', paint_id: 'P1' }] };
    return null;
  };
  const settleAll = async () => {
    for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(300);
  };
  const quiet = { ...DEFAULTS, emotes: { ...DEFAULTS.emotes, cyextv: false, '7tv': false, bttv: false, ffz: false }, cosmetics: { ...DEFAULTS.cosmetics, cyexdeck: false, '7tv': false, bttv: false, ffz: false } };

  it('looks chatters up in one debounced batch, then draws their badge and paint', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    document.body.innerHTML = row('1', 'lumen') + row('2', 'quiet') + row('1', 'lumen');
    const app = new App({ site, fetch: answers(calls), settings: quiet, sockets: null });
    app.start();
    await settleAll();
    expect(calls.filter((c) => c.includes('/cosmetics/users'))).toEqual(['https://api.cyex.tv/v1/cosmetics/users?platform=twitch&ids=1,2']);
    const names = [...document.querySelectorAll<HTMLElement>('.chat-author__display-name')];
    expect(names[0]!.dataset.cyextvPaint).toBe('cyextv:P1');
    expect(names[0]!.style.backgroundImage).toBe('linear-gradient(90deg, #ff8800 0%, #aa00ffcc 100%)');
    expect(names[0]!.style.color).toBe('transparent');
    expect(names[0]!.dataset.cyextvPaintName).toBe('Sunset (cyex.tv)');
    expect(names[1]!.dataset.cyextvPaint).toBeUndefined();
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.cyextv-badges img')];
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.alt).toBe('Sample: Early');
    expect(imgs[0]!.title).toBe('');
    expect(imgs[0]!.srcset).toBe(`${CDN}/1x.webp 1x, ${CDN}/2x.webp 2x, ${CDN}/4x.webp 4x`);
    app.stop();
    expect(document.querySelector('.cyextv-badges')).toBeNull();
    expect(names[0]!.style.backgroundImage).toBe('');
    expect(names[0]!.hasAttribute('title')).toBe(false);
  });

  it('asks for the catalog again soon when it couldn’t be read', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = row('1', 'lumen');
    let down = true;
    const answer = answers();
    const fetch = async (url: string) => {
      if (down && url.endsWith('/v1/cosmetics')) throw new Error('503');
      return answer(url);
    };
    const app = new App({ site, fetch, settings: quiet, sockets: null });
    app.start();
    await settleAll();
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    expect(name.dataset.cyextvPaint).toBeUndefined();
    down = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(name.dataset.cyextvPaint).toBe('cyextv:P1');
    app.stop();
  });

  it('leaves a name’s own title alone (Kick’s is the login the adapter reads)', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = row('1', 'lumen').replace('class="chat-author__display-name"', 'class="chat-author__display-name" title="lumen"');
    const app = new App({ site, fetch: answers(), settings: quiet, sockets: null });
    app.start();
    await settleAll();
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    expect(name.dataset.cyextvPaint).toBe('cyextv:P1');
    expect(name.title).toBe('lumen');
    app.stop();
    expect(name.title).toBe('lumen');
  });

  it('asks about a chatter once within the TTL', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    document.body.innerHTML = row('1', 'lumen');
    const app = new App({ site, fetch: answers(calls), settings: quiet, sockets: null });
    app.start();
    await settleAll();
    document.body.insertAdjacentHTML('beforeend', row('1', 'lumen'));
    app.process(document.body.lastElementChild!);
    await settleAll();
    expect(calls.filter((c) => c.includes('/cosmetics/users'))).toHaveLength(1);
    app.stop();
  });

  it('shows the still badge and paint frame when animations are off', async () => {
    vi.useFakeTimers();
    const fetch = async (url: string) =>
      url.endsWith('/v1/cosmetics')
        ? { badges: [BADGE], paints: [{ ...RAW_PAINT, id: 'P9', kind: 'image', stops: [], image: PAINT_IMG }] }
        : url.includes('/users') ? { users: [{ platform_user_id: '1', badge_id: 'B1', paint_id: 'P9' }] } : null;
    document.body.innerHTML = row('1', 'lumen');
    const app = new App({ site, fetch, settings: { ...quiet, animations: 'off' }, sockets: null });
    app.start();
    await settleAll();
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    expect(name.style.backgroundImage).toContain('1x_static.webp');
    expect(document.querySelector<HTMLImageElement>('.cyextv-badges img')!.src).toBe(`${CDN}/1x_static.webp`);
    app.stop();
  });

  it('does nothing for cyex.tv cosmetics when the row is switched off', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    document.body.innerHTML = row('1', 'lumen');
    const app = new App({ site, fetch: answers(calls), settings: { ...quiet, cosmetics: { ...quiet.cosmetics, cyextv: false } }, sockets: null });
    app.start();
    await settleAll();
    expect(calls.filter((c) => c.includes('/cosmetics'))).toEqual([]);
    expect(document.querySelector('.cyextv-badges')).toBeNull();
    app.stop();
  });

  it('follows live events: a granted paint appears, a deleted one goes', async () => {
    vi.useFakeTimers();
    const { all, factory } = sockets();
    document.body.innerHTML = row('1', 'lumen');
    const app = new App({ site, fetch: answers(), settings: quiet, sockets: factory });
    app.start();
    await settleAll();
    const ws = all.find((s) => s.url === CYEXTV_EVENTS)!;
    ws.open();
    ws.receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    expect(name.dataset.cyextvPaint).toBe('cyextv:P1');
    ws.receive({ op: 'dispatch', d: { type: 'cosmetic.updated', data: { cosmetic_kind: 'paint', cosmetic_id: 'P1', cosmetic: { ...RAW_PAINT, angle: 180 } } } });
    expect(name.style.backgroundImage).toContain('linear-gradient(180deg');
    ws.receive({ op: 'dispatch', d: { type: 'user.cosmetics_updated', data: { topic: 'user:twitch:1', badge_id: null, paint_id: null } } });
    expect(name.dataset.cyextvPaint).toBeUndefined();
    expect(document.querySelector('.cyextv-badges')).toBeNull();
    app.stop();
  });
});

it('keeps what chatters show bounded: nobody on screen loses it, and who is forgotten is asked about again', async () => {
  document.body.innerHTML = `<div data-test-selector="chat-scrollable-area__message-container"><div data-a-target="chat-line-message" data-cyextv-uid="1"><span class="chat-line__username"><span class="chat-author__display-name">Nora</span></span><span data-a-target="chat-line-message-body"></span></div></div>`;
  const quiet = merge({ emotes: { '7tv': false, bttv: false, ffz: false, cyextv: false }, cosmetics: { '7tv': false, bttv: false, ffz: false, cyexdeck: false } } as never);
  const fetch = async (url: string) => {
    if (url.endsWith('/v1/cosmetics')) return { badges: [], paints: [RAW_PAINT] };
    const ids = new URL(url).searchParams.get('ids');
    return ids ? { users: ids.split(',').map((id) => ({ platform_user_id: id, paint_id: 'P1' })) } : null;
  };
  const app = new App({ site: { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '5', login: 'x' }) }, fetch, settings: quiet, sockets: null });
  app.start();
  const name = () => document.querySelector<HTMLElement>('.chat-author__display-name')!;
  await vi.waitFor(() => expect(name().dataset.cyextvPaint).toBe('cyextv:P1'));
  const inside = app as unknown as { cyexLooks: CyexCosmetics; looksSeen: Map<string, number>; wantLooks(id: string): void; flushLooks(): Promise<void>; relook(ids: string[]): void };
  for (let i = 2; i <= SHOWN_MAX + 1; i++) inside.wantLooks(String(i));
  await inside.flushLooks();
  const has = (id: number) => !!inside.cyexLooks.paintOf(String(id));
  expect([has(1), has(2), has(SHOWN_MAX + 1)]).toEqual([true, false, true]);
  inside.relook(['1']);
  expect(name().dataset.cyextvPaint).toBe('cyextv:P1');
  expect(inside.looksSeen.has('2')).toBe(false);
  app.stop();
});

describe('a change while chatters are looked up', () => {
  const quiet = merge({ emotes: { '7tv': false, bttv: false, ffz: false, cyextv: false }, cosmetics: { '7tv': false, bttv: false, ffz: false, cyexdeck: false } } as never);
  const LINE = `<div data-test-selector="chat-scrollable-area__message-container"><div data-a-target="chat-line-message" data-cyextv-uid="1"><span class="chat-line__username"><span class="chat-author__display-name">Nora</span></span><span data-a-target="chat-line-message-body"></span></div></div>`;
  type Inside = { looksSeen: Map<string, number>; wantLooks(id: string): void; flushLooks(): Promise<void> };

  function start(users: (url: string) => unknown) {
    document.body.innerHTML = LINE;
    const { all, factory } = sockets();
    const fetch = async (url: string, init?: { fresh?: boolean }) => {
      if (url.endsWith('/v1/cosmetics')) return { badges: [], paints: [RAW_PAINT] };
      if (!url.includes('/cosmetics/users?')) return null;
      expect(init?.fresh).toBe(true);
      return users(url);
    };
    const app = new App({ site: { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '5', login: 'x' }) }, fetch, settings: quiet, sockets: factory });
    app.start();
    return { app, inside: app as unknown as Inside, socket: () => all.find((s) => s.url === CYEXTV_EVENTS)! };
  }
  const painted = () => document.querySelector<HTMLElement>('.chat-author__display-name')!.dataset.cyextvPaint;

  it('follows a chatter before asking, and the news wins over an older answer', async () => {
    let followed: boolean | null = null;
    let answer!: (v: unknown) => void;
    const t = start(() => {
      followed = t.socket().sent.some((f) => f.op === 'subscribe' && (f.d.topics as string[]).includes('user:twitch:1'));
      return new Promise((done) => (answer = done));
    });
    t.socket().open();
    t.socket().receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    await vi.waitFor(() => expect(followed).toBe(true));
    // They take their paint off while the answer, read before that, is on its way.
    t.socket().receive({ op: 'dispatch', d: { type: 'user.cosmetics_updated', data: { topic: 'user:twitch:1', badge_id: null, paint_id: null } } });
    answer({ users: [{ platform_user_id: '1', paint_id: 'P1' }] });
    await new Promise((r) => setTimeout(r, 20));
    expect(painted()).toBeUndefined();
    t.app.stop();
  });

  it('a busy server is left alone for a while, however many talk', async () => {
    let asked = 0;
    const t = start(() => {
      asked++;
      throw new Error('503');
    });
    await vi.waitFor(() => expect(asked).toBe(1));
    vi.useFakeTimers();
    for (let i = 0; i < 40; i++) {
      for (let n = 0; n < 300; n++) t.inside.wantLooks(String(1000 + i * 300 + n));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(asked).toBe(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(asked).toBe(2);
    t.app.stop();
  });
});
