// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FONT_MAX_BYTES, fetchFont } from '../src/background/fonts';
import { App } from '../src/content/app';
import { CyexCosmetics, FONT_MESSAGE, fontUrl, lookupUsers, parseCatalog } from '../src/cosmetics/cyextv';
import { FONT_RETRY_MS, FONT_TIMEOUT_MS, NAME_FONT_CSS, fontFits } from '../src/cosmetics/name-fonts';
import { notes } from '../src/features/people/notes';
import { CYEXTV_EVENTS } from '../src/live/sources';
import type { SocketLike } from '../src/live/socket';
import { CATEGORIES, sectionsOf } from '../src/options/schema';
import { search } from '../src/options/model';
import { DEFAULTS, type Settings, merge } from '../src/settings';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const url = (n: number) => `https://cdn.cyex.tv/cosmetics/fonts/${String(n).padStart(64, '0')}/font.woff2`;
const RETRO = { id: 'retro', name: 'Retro', url: url(1), license_url: 'https://cdn.cyex.tv/x' };
const PAINT = { id: 'P1', name: 'Sunset', kind: 'linear_gradient', angle: 90, stops: [{ at: 0, color: '#ff8800' }, { at: 1, color: '#aa00ff' }], shadows: [] };

describe('what the API says', () => {
  it('takes a font only from its folder on the CDN', () => {
    expect(fontUrl(url(1))).toBe(url(1));
    for (const bad of [
      url(1).replace('https', 'http'), url(1).replace('cdn.', 'evil.'), url(1).replace('.tv/', '.tv:8443/'), url(1).replace('cdn', 'a:b@cdn'), `${url(1)}?x`, `${url(1)}#x`,
      url(1).replace('/cosmetics/fonts', '/emotes'), url(1).replace('/cosmetics', '/x/cosmetics'), url(1).replace('font.woff2', '../font.woff2'), url(1).replace('woff2', 'svg'), 'https://cdn.cyex.tv/cosmetics/fonts/abc/font.woff2', 7, null,
    ]) expect(fontUrl(bad), String(bad)).toBeNull();
  });

  it('reads the catalog with and without fonts, leaving broken ones out', () => {
    expect([...parseCatalog({ badges: [], paints: [], fonts: [RETRO, { id: 'x', url: 'https://evil.example/a.woff2' }, { id: 'a"b', url: url(2) }, 7] })!.fonts.keys()]).toEqual(['retro']);
    expect(parseCatalog({ badges: [], paints: [] })!.fonts.size).toBe(0);
  });

  it('reads who wears one, also without a badge or paint, and from an older API', async () => {
    const found = await lookupUsers(async () => ({ users: [{ platform_user_id: '1', badge_id: null, paint_id: null, font_id: 'retro' }, { platform_user_id: '2', badge_id: 'B', paint_id: null }] }), 'twitch', ['1', '2']);
    expect(Object.fromEntries(found)).toEqual({ 1: { fontId: 'retro' }, 2: { badgeId: 'B' } });
    const c = new CyexCosmetics('twitch');
    c.setCatalog(parseCatalog({ badges: [], paints: [], fonts: [RETRO] })!);
    expect(c.setUsers(['1', '2'], found)).toEqual(['1', '2']);
    expect(c.fontOf('1')!.url).toBe(url(1));
    expect(c.wearing('retro')).toEqual(['1']);
    expect(c.handle('user.cosmetics_updated', { topic: 'user:twitch:1', badge_id: null, paint_id: null, font_id: 'gone' })).toEqual(['1']);
    expect(c.fontOf('1')).toBeUndefined();
  });

  it('only names of plain letters, digits and _ fit', () => {
    expect(['Nora_9', 'x'].every(fontFits)).toBe(true);
    expect(['', 'Nóra', '노라', 'a b', 'a-b', '@nora'].some(fontFits)).toBe(false);
  });
});

describe('the background', () => {
  const answer = (bytes: Uint8Array, headers = {}) => vi.fn(async () => new Response(bytes as never, { headers }));
  const file = (size: number) => { const b = new Uint8Array(size); b.set([0x77, 0x4f, 0x46, 0x32]); return b; };
  it('hands a font over as base64', async () => {
    const get = answer(file(9));
    expect(atob((await fetchFont(url(1), get))!)).toHaveLength(9);
    expect(get).toHaveBeenCalledWith(url(1), expect.objectContaining({ credentials: 'omit', redirect: 'error' }));
  });
  it('refuses other addresses, other files, big ones and failures', async () => {
    const get = answer(file(9));
    expect(await fetchFont('https://evil.example/font.woff2', get)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(await fetchFont(url(1), answer(new Uint8Array(20)))).toBeNull();
    expect(await fetchFont(url(1), answer(file(FONT_MAX_BYTES + 1)))).toBeNull();
    expect(await fetchFont(url(1), async () => new Response('', { status: 404 }))).toBeNull();
    expect(await fetchFont(url(1), async () => { throw new TypeError('offline'); })).toBeNull();
  });
});

it('the switch: on by default, beside badges and paints, found by search', () => {
  expect(DEFAULTS.nameFonts).toBe(true);
  expect([merge({}).nameFonts, merge({ nameFonts: false }).nameFonts, merge({ nameFonts: 'no' }).nameFonts]).toEqual([true, false, true]);
  const section = CATEGORIES.flatMap(sectionsOf).find((s) => s.title === 'Badges and paints')!;
  expect(section.items.map((i) => ('key' in i ? i.key : i.kind))).toEqual(['cosmetics', 'nameFonts']);
  for (const q of ['name fonts', 'typeface']) expect(search(CATEGORIES, q).flatMap((h) => h.items).some((i) => 'key' in i && i.key === 'nameFonts'), q).toBe(true);
});

it('the look never touches the size, and keeps a name on one line (Firefox broke it)', () => {
  expect(NAME_FONT_CSS).not.toMatch(/font-size/);
  for (const rule of ['line-height:0!important', 'white-space:nowrap', 'font-synthesis:none']) expect(NAME_FONT_CSS).toContain(rule);
});

describe('in chat', () => {
  const faces = new Set<unknown>();
  let asked: string[] = [];
  let fail = false;
  let users: Record<string, object> = {};
  let fonts: object[] = [];
  let app: App | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    // A page of its own: files are kept per document.
    faces.clear();
    asked = [];
    fail = false;
    fonts = [{ ...RETRO, url: url(++page) }];
    users = { 1: { font_id: 'retro', paint_id: 'P1' } };
    vi.stubGlobal('FontFace', class { constructor(readonly family: string, readonly data: ArrayBuffer) {} async load() { return this; } });
    Object.defineProperty(document, 'fonts', { configurable: true, value: faces });
  });
  afterEach(() => {
    app?.stop();
    app = null;
    notes.replace({});
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });
  let page = 1;

  const quiet = (over: object = {}): Settings => merge({ emotes: { cyextv: false, '7tv': false, bttv: false, ffz: false }, cosmetics: { cyexdeck: false, '7tv': false, bttv: false, ffz: false }, ...over });
  const row = (uid: string, name: string, text = '') =>
    `<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="${/^\w+$/.test(name) ? name.toLowerCase() : 'login_9'}" data-cyextv-uid="${uid}"><span class="chat-line__username"><span class="chat-author__display-name" style="color: rgb(1, 2, 3)">${name}</span></span><span data-a-target="chat-line-message-body"><span class="text-fragment" data-a-target="chat-message-text">${text}</span></span></div>`;
  const chat = (...rows: string[]) => { document.body.innerHTML = `<div data-test-selector="chat-scrollable-area__message-container">${rows.join('')}</div>`; };
  const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '5', login: 'x' }) };
  const settle = async () => { for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(300); };
  const make = (settings = quiet(), over: object = {}) => new App({
    site, settings, sockets: null,
    fetch: async (u: string) => {
      if (u.endsWith('/v1/cosmetics')) return { badges: [], paints: [PAINT], fonts };
      const ids = new URL(u).searchParams.get('ids');
      return ids ? { users: ids.split(',').filter((i) => users[i]).map((i) => ({ platform_user_id: i, ...users[i] })) } : null;
    },
    send: async (m) => {
      const { type, url: u } = m as { type: string; url: string };
      if (type !== FONT_MESSAGE) return null;
      asked.push(u);
      return fail ? null : btoa('wOF2');
    },
    ...over,
  });
  const run = async (settings?: Settings, over?: object) => { app = make(settings, over); app.start(); await settle(); };
  const names = () => [...document.querySelectorAll<HTMLElement>('.chat-author__display-name')];
  const font = (n = names()[0]!) => (n.dataset.cyextvFont ? n.style.getPropertyValue('--cyextv-font') : null);

  it('loads a font once for everyone who wears it, over the paint, and nothing for the others', async () => {
    fonts.push({ id: 'slab', url: url(1) });
    users = { 1: { font_id: 'retro', paint_id: 'P1' }, 2: { font_id: 'retro' }, 3: { paint_id: 'P1' } };
    chat(row('1', 'Nora_9'), row('1', 'Nora_9'), row('2', 'olga'), row('3', 'plain'));
    await run();
    expect(asked).toHaveLength(1);
    expect(faces.size).toBe(1);
    expect(names().map((n) => font(n))).toEqual([expect.stringMatching(/^"cyextv-name-\d+"$/), font(), font(), null]);
    expect(names()[0]!.dataset.cyextvPaint).toBe('cyextv:P1');
    expect(names()[0]!.style.fontSize).toBe('');
  });

  it('a name with other letters keeps the site’s font, and nothing is fetched', async () => {
    chat(row('1', '노라'));
    await run();
    expect(asked).toEqual([]);
    expect(font()).toBeNull();
    expect(names()[0]!.dataset.cyextvPaint).toBe('cyextv:P1');
  });

  it('follows the name display: the login gets the font, a name with both doesn’t', async () => {
    chat(row('1', '노라'));
    await run(quiet({ names: { display: 'login' } }));
    expect(names()[0]!.dataset.cyextvFont).toBe('login');
    app!.stop();
    await run(quiet({ names: { display: 'loginDisplay' } }));
    expect(names()[0]!.dataset.cyextvName).toBe('loginDisplay');
    expect(font()).toBeNull();
  });

  it('a nickname keeps the site’s font; taking it off brings the font', async () => {
    chat(row('1', 'Nora'));
    notes.replace({ 'twitch:nora': { nick: 'Boss', note: '' } });
    await run();
    expect(names()[0]!.dataset.cyextvNick).toBe('Boss');
    expect(asked).toEqual([]);
    notes.replace({});
    await settle();
    expect(font()).not.toBeNull();
  });

  it('keeps the normal name while a font doesn’t load, and asks again later', async () => {
    fail = true;
    chat(row('1', 'Nora'), row('1', 'Nora'));
    await run();
    expect(font()).toBeNull();
    expect(asked).toHaveLength(1);
    fail = false;
    await vi.advanceTimersByTimeAsync(FONT_RETRY_MS[0]!);
    expect(asked).toHaveLength(2);
    expect(font()).not.toBeNull();
  });

  it('an answer that never comes counts as a failure', async () => {
    chat(row('1', 'Nora'));
    let calls = 0;
    await run(undefined, { send: (m: { type?: string }) => (m.type === FONT_MESSAGE && ++calls === 1 ? new Promise(() => {}) : Promise.resolve(btoa('wOF2'))) });
    expect(font()).toBeNull();
    await vi.advanceTimersByTimeAsync(FONT_TIMEOUT_MS + FONT_RETRY_MS[0]!);
    expect(calls).toBe(2);
    expect(font()).not.toBeNull();
  });

  it('switched off: no names, no files, no downloads; on again: nothing is fetched twice', async () => {
    chat(row('1', 'Nora'));
    await run();
    const first = app!;
    const off = quiet({ nameFonts: false });
    app = make(off, { known: first.known(off) });
    first.stop({ keepDrawn: true });
    expect(document.querySelector('[data-cyextv-font],[data-cyextv-font-box]')).toBeNull();
    expect(names()[0]!.getAttribute('style')).not.toContain('--cyextv-font');
    expect(faces.size).toBe(0);
    app.start();
    await settle();
    expect(font()).toBeNull();
    expect(names()[0]!.dataset.cyextvPaint).toBe('cyextv:P1');
    app.stop();
    await run();
    expect(font()).not.toBeNull();
    expect(asked).toHaveLength(1);
  });

  it('a file that arrives after a stop is not put on the page', async () => {
    chat(row('1', 'Nora'));
    let arrive = (_: unknown) => {};
    await run(undefined, { send: async (m: { type?: string }) => (m.type === FONT_MESSAGE ? new Promise((r) => (arrive = r)) : null) });
    app!.stop();
    arrive(btoa('wOF2'));
    await settle();
    expect(faces.size).toBe(0);
    expect(font()).toBeNull();
  });

  it('follows live changes and a new catalog', async () => {
    const all: { url: string; ws: SocketLike }[] = [];
    const sockets = (u: string) => {
      const ws = { readyState: 1, send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } as unknown as SocketLike;
      all.push({ url: u, ws });
      return ws;
    };
    users = { 1: { paint_id: 'P1' } };
    chat(row('1', 'Nora'));
    await run(undefined, { sockets });
    const ws = all.find((s) => s.url === CYEXTV_EVENTS)!.ws;
    const receive = (d: unknown) => ws.onmessage?.({ data: JSON.stringify(d) } as never);
    const pick = (font_id: string | null) => receive({ op: 'dispatch', d: { type: 'user.cosmetics_updated', data: { topic: 'user:twitch:1', badge_id: null, paint_id: null, font_id } } });
    ws.onopen?.({} as never);
    receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    expect(font()).toBeNull();
    pick('retro');
    await settle();
    const before = font();
    expect(before).not.toBeNull();
    fonts = [{ ...RETRO, url: url(++page) }];
    await app!.loadCatalog(true);
    await settle();
    expect(font()).not.toBeNull();
    expect(font()).not.toBe(before);
    pick(null);
    expect(font()).toBeNull();
  });

  it('chat replay follows its own switch', async () => {
    document.body.innerHTML = `<ul><li><div class="vod-message" data-cyextv-uid="1"><div class="video-chat__message"><a class="video-chat__message-author" href="/nora"><span class="chat-author__display-name">Nora</span></a><div class="video-chat__message"><span class="message"><span class="text-fragment" data-a-target="chat-message-text">hi</span></span></div></div></div></li></ul>`;
    await run(quiet({ page: { replay: false } }));
    expect(font()).toBeNull();
    app!.stop();
    await run();
    expect(font()).not.toBeNull();
  });

  it('a painted mention shows it too', async () => {
    chat(row('1', 'Nora'));
    await run(quiet({ lines: { mentionStyle: 'painted' } }));
    document.querySelector('[data-test-selector]')!.insertAdjacentHTML('beforeend', row('2', 'olga', 'hey @nora !') + row('1', 'Nora') + row('2', 'olga', 'hey @nora !'));
    await settle();
    const at = [...document.querySelectorAll<HTMLElement>('[data-cyextv-mention]')].at(-1)!;
    expect(at.textContent).toBe('@nora');
    expect(at.dataset.cyextvFont).toBe('name');
    expect(at.style.getPropertyValue('--cyextv-font')).toContain(font()!);
    app!.stop();
    expect(document.querySelector('[data-cyextv-font]')).toBeNull();
  });

  it('Kick’s name is a box and keeps its line height', async () => {
    const kickSite = { ...kick, channel: async () => ({ platform: 'kick' as const, id: '5', login: 'x' }) };
    document.body.innerHTML = `<div id="chatroom-messages"><div class="no-scrollbar"><div data-index="0" data-cyextv-uid="1"><div class="inline-flex"><button class="inline font-bold truncate" title="nora">nora</button></div><span aria-hidden="true">:&nbsp;</span><span>hi</span></div></div></div>`;
    await run(undefined, { site: kickSite });
    const name = document.querySelector<HTMLElement>('button[title]')!;
    expect(font(name)).not.toBeNull();
    expect(name.hasAttribute('data-cyextv-font-box')).toBe(true);
  });
});
