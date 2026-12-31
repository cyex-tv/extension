// @vitest-environment jsdom
// Your own personal emotes: looked up when you open a chat, offered in the menu, by Tab and after ":".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { App } from '../src/content/app';
import { emoteMenu } from '../src/features/composer/menu';
import { makeLists } from '../src/features/composer/lists';
import { emoteSuggest } from '../src/features/composer/suggest';
import { tabComplete } from '../src/features/composer/tab';
import type { Feature, FeatureContext } from '../src/features/types';
import { CYEXTV_EVENTS } from '../src/live/sources';
import { kickSelf } from '../src/main/react';
import { DEFAULT_ORDER } from '../src/providers';
import type { Emote } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import * as F from './fixtures';

const API = 'https://api.cyex.tv/v1';
const LOOKUP = `${API}/personal-sets/lookup`;
const member = (id: string, name: string) => ({ name, zero_width: false, emote: { id, name, animated: false, host: `https://cdn.cyex.tv/emotes/${id}`, files: [{ name: '1x.webp', format: 'webp', width: 32, height: 32, is_static: false }] } });
const emote = (id: string, name: string): Emote => ({ provider: 'cyextv', id, name, zeroWidth: false, animated: false, images: [{ scale: 1, url: `https://cdn.cyex.tv/emote/${id}/1x.webp`, width: 32, height: 32 }] });
const html = document.documentElement;

beforeEach(() => {
  vi.useFakeTimers();
  document.cookie = 'login=viewer1';
});
afterEach(() => {
  vi.useRealTimers();
  document.cookie = 'login=; max-age=0';
  delete html.dataset.cyextvSelfId;
  delete html.dataset.cyextvSelf;
  document.body.replaceChildren();
});

describe('the index', () => {
  it('offers the viewer’s personal emotes first, one per name, and nobody else’s', () => {
    const index = new EmoteIndex(DEFAULT_ORDER);
    index.setSets([
      { provider: 'cyextv', scope: 'channel', emotes: [emote('C1', 'shared'), emote('C2', 'here')] },
      { provider: 'cyextv', scope: 'global', emotes: [emote('G1', 'here'), emote('G2', 'world')] },
    ]);
    index.setPersonal('7', [{ provider: 'cyextv', scope: 'personal', emotes: [emote('P1', 'shared'), emote('P2', 'mine')] }]);
    index.setPersonal('8', [{ provider: 'cyextv', scope: 'personal', emotes: [emote('X1', 'theirs')] }]);
    const ids = () => index.all().map((e) => e.id);
    expect(ids()).toEqual(['C1', 'C2', 'G2']);
    index.setSelf('7');
    expect(ids()).toEqual(['P1', 'P2', 'C2', 'G2']);
    expect(index.all().filter((e) => index.isOwn(e)).map((e) => e.id)).toEqual(['P1', 'P2']);
    expect(index.mine('shared')?.id).toBe('P1');
    expect(index.find('shared')?.id).toBe('C1');
    index.setSelf(null);
    expect(ids()).toEqual(['C1', 'C2', 'G2']);
  });
});

describe('opening a chat', () => {
  let answers: Record<string, unknown>;
  let asked: string[][];
  let down = false;
  class Socket {
    static all: Socket[] = [];
    readyState = 0;
    sent: { op: string; d?: { topics?: string[] } }[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: { code: number }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(readonly url: string) { Socket.all.push(this); }
    send(d: string) { this.sent.push(JSON.parse(d)); }
    close() { this.readyState = 3; }
    receive(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }); }
  }
  const fetch = async (url: string, init?: { body?: unknown }) => {
    if (url === LOOKUP) {
      asked.push((init?.body as { user_ids: string[] }).user_ids);
      if (down) throw new Error('timeout');
    }
    return answers[url] ?? null;
  };
  const apps: App[] = [];
  async function open() {
    const app = new App({ site: { ...twitch, channel: async () => ({ platform: 'twitch', id: '141981764', login: 'forsen' }) } as never, fetch: fetch as never, settings: DEFAULTS, sockets: ((u: string) => new Socket(u)) as never });
    apps.push(app);
    await app.loadGlobals();
    await app.syncChannel();
    await app.channelLoad;
    app.start();
    return app;
  }
  const names = (app: App) => app.index.all().map((e) => e.name);

  beforeEach(() => {
    asked = [];
    down = false;
    Socket.all = [];
    answers = {
      [`${API}/channels/twitch/141981764`]: { ...F.CYEX_CHANNEL, allow_personal_emotes: true },
      [`${API}/sets/S1`]: F.CYEX_SET,
      [LOOKUP]: { sets: [{ platform_user_id: '7', set: { emotes: [member('P1', 'mine')] } }] },
    };
  });
  afterEach(() => { for (const a of apps.splice(0)) a.stop(); });

  it('looks them up before the viewer has said anything', async () => {
    html.dataset.cyextvSelfId = '7';
    const app = await open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toEqual([['7']]);
    expect(names(app)).toContain('mine');
  });

  it('does so when the page names the viewer later, once', async () => {
    const app = await open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toEqual([]);
    html.dataset.cyextvSelfId = '7';
    await vi.advanceTimersByTimeAsync(3000);
    html.setAttribute('data-cyextv-self-id', '7');
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toEqual([['7']]);
    expect(names(app)).toContain('mine');
  });

  it('asks nothing where the channel shows no personal emotes, signed out, or for an odd ID', async () => {
    html.dataset.cyextvSelfId = '7';
    answers[`${API}/channels/twitch/141981764`] = { ...F.CYEX_CHANNEL, allow_personal_emotes: false };
    const closed = await open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(names(closed)).not.toContain('mine');
    answers[`${API}/channels/twitch/141981764`] = { ...F.CYEX_CHANNEL, allow_personal_emotes: true };
    html.dataset.cyextvSelfId = '7;x';
    await open();
    await vi.advanceTimersByTimeAsync(3000);
    html.dataset.cyextvSelfId = '7';
    document.cookie = 'login=; max-age=0';
    for (const a of apps.splice(0)) a.stop();
    await open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toEqual([]);
  });

  it('follows a change with no line of the viewer’s on screen', async () => {
    html.dataset.cyextvSelfId = '7';
    const app = await open();
    const ws = Socket.all.filter((s) => s.url === CYEXTV_EVENTS);
    for (const s of ws) { s.readyState = 1; s.onopen?.(); s.receive({ op: 'hello', d: { heartbeat_interval: 20000 } }); }
    await vi.advanceTimersByTimeAsync(3000);
    const chat = ws.find((s) => s.sent.some((m) => m.d?.topics?.includes('user:twitch:7')))!;
    expect(chat).toBeDefined();
    answers[LOOKUP] = { sets: [{ platform_user_id: '7', set: { emotes: [member('P2', 'newer')] } }] };
    chat.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:7', set_id: '1' } } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(names(app)).toContain('newer');
    expect(names(app)).not.toContain('mine');
  });

  it('tries again by itself after a failure, not often', async () => {
    html.dataset.cyextvSelfId = '7';
    down = true;
    const app = await open();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(asked).toHaveLength(1);
    down = false;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(asked).toHaveLength(2);
    expect(names(app)).toContain('mine');
  });
});

describe('offered while typing', () => {
  let feature: Feature | undefined;
  afterEach(() => { feature?.stop?.(); feature = undefined; });
  function start(f: Feature) {
    document.body.innerHTML = '<div class="chat-input"><div><div data-a-target="chat-input" contenteditable="true"></div></div><div><button data-a-target="emote-picker-button"></button></div></div>';
    const index = new EmoteIndex(DEFAULT_ORDER);
    index.setSets([{ provider: 'cyextv', scope: 'channel', emotes: [emote('C1', 'channelOne')] }]);
    index.setPersonal('7', [{ provider: 'cyextv', scope: 'personal', emotes: [emote('P1', 'mineOnly')] }]);
    index.setSelf('7');
    const ctx: FeatureContext = { doc: document, site: twitch, settings: DEFAULTS, index, now: () => 0, channel: () => ({ platform: 'twitch', id: '1', login: 'x' }), others: () => [], local: null };
    feature = f;
    f.start!(ctx);
  }
  const box = () => twitch.chatInput(document)!;
  function type(text: string) {
    box().textContent = text;
    document.getSelection()!.collapse(box().firstChild!, text.length);
    box().dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(1);
  }
  const options = () => [...(document.getElementById('cyextv-suggest')?.shadowRoot!.querySelectorAll('[role="option"]') ?? [])].map((o) => o.children[1]!.textContent);

  it('after ":", also with a modifier', () => {
    start(emoteSuggest(makeLists()));
    type(':mineo');
    expect(options()).toEqual(['mineOnly']);
    type('mineOnly+');
    expect(options().length).toBeGreaterThan(0);
  });

  it('by Tab', () => {
    const seen: unknown[] = [];
    document.execCommand = ((_c: string, _u: boolean, text: string) => { seen.push(text); return true; }) as never;
    start(tabComplete());
    type('mineO');
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(5);
    expect(`${box().textContent}${seen.join('')}`).toContain('mineOnly');
  });

  it('in the menu, under Personal', () => {
    start(emoteMenu());
    vi.advanceTimersByTime(3000);
    document.querySelector<HTMLElement>('.cyextv-em-btn')!.click();
    vi.advanceTimersByTime(50);
    const roots = [document as ParentNode, ...[...document.querySelectorAll('*')].flatMap((e) => (e.shadowRoot ? [e.shadowRoot] : []))];
    const titles = roots.flatMap((r) => [...r.querySelectorAll('.cyextv-em-title')].map((t) => t.textContent));
    expect(titles).toEqual(['Personal', 'Channel']);
  });
});

it('Kick’s page script notes the ID beside the name, digits only', async () => {
  const answer = (b: unknown) => (async () => new Response(JSON.stringify(b))) as never;
  await kickSelf(html, answer({ id: 42, username: 'Viewer1' }));
  expect([html.dataset.cyextvSelfId, html.dataset.cyextvSelf]).toEqual(['42', 'viewer1']);
  delete html.dataset.cyextvSelfId;
  await kickSelf(html, answer({ id: '4;2', username: 'Viewer1' }));
  expect(html.dataset.cyextvSelfId).toBeUndefined();
});
