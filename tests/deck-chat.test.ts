// @vitest-environment jsdom
// Deck parity, chat part: a lighter chat observer, pause on hover or a held key, the built-in
// highlights and rule conditions, look-alike letters, filters, emote changes, plain names, own
// colours, hotkeys and the new defaults.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, ROOT_CHECK_MS } from '../src/content/app';
import type { Feature, MessageInfo } from '../src/features/types';
import { twitchExtras, twitchNotice } from '../src/main/react';
import type { FetchJson } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const LIST = '<div class="wrap"><div data-test-selector="chat-scrollable-area__message-container"></div></div>';
const line = (text: string, login = 'nora') =>
  `<div data-a-target="chat-line-message" data-a-user="${login}"><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}">${login}</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const empty: FetchJson = async () => ({});

/** A feature that only notes the lines it was shown. */
function spy(): Feature & { seen: string[] } {
  const seen: string[] = [];
  return { id: 'spy', seen, enabled: () => true, message: (_m: Element, info: MessageInfo) => void seen.push(info.text) };
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-cyextv-channel');
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lighter chat observer', () => {
  it('watches the chat list (with what sits next to it), not the whole page', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = LIST;
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    expect(app.watching()).toEqual({ roots: 1, broad: false });
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.insertAdjacentHTML('beforeend', line('in chat'));
    // A line outside chat (the site redrawing something else) isn't looked at.
    document.body.insertAdjacentHTML('beforeend', line('elsewhere'));
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['in chat']);
    app.stop();
  });

  it('follows a chat list the site swapped, and takes the lines it already has', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = LIST;
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    await vi.advanceTimersByTimeAsync(50);
    document.body.innerHTML = `<div class="wrap2"><div data-test-selector="chat-scrollable-area__message-container">${line('new list')}</div></div>`;
    await vi.advanceTimersByTimeAsync(ROOT_CHECK_MS + 50);
    expect(f.seen).toEqual(['new list']);
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.insertAdjacentHTML('beforeend', line('after'));
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['new list', 'after']);
    app.stop();
  });

  it('watches the whole page until chat shows, then narrows', async () => {
    vi.useFakeTimers();
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    expect(app.watching()).toEqual({ roots: 0, broad: true });
    document.body.insertAdjacentHTML('beforeend', `<div class="wrap"><div data-test-selector="chat-scrollable-area__message-container">${line('first')}</div></div>`);
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['first']);
    expect(app.watching()).toEqual({ roots: 1, broad: false });
    app.stop();
    expect(app.watching()).toEqual({ roots: 0, broad: false });
  });
});

describe('page script readers', () => {
  const fiber = (el: Element, props: Record<string, unknown>) => {
    (el as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: {}, return: { memoizedProps: props } };
    return el;
  };
  it('reads who a line replies to and channel-point highlights', () => {
    const el = fiber(document.createElement('div'), { message: { user: { userID: '1' }, reply: { parentUserLogin: 'Nora' }, isHighlighted: true } });
    expect(twitchExtras(el)).toEqual({ reply: 'nora', redeemed: true });
    const tagged = fiber(document.createElement('div'), { message: { user: {}, tags: { 'msg-id': 'highlighted-message' } } });
    expect(twitchExtras(tagged)).toEqual({ reply: null, redeemed: true });
    const plain = fiber(document.createElement('div'), { message: { user: {}, reply: { parentUserLogin: 'not a login!' } } });
    expect(twitchExtras(plain)).toEqual({ reply: null, redeemed: false });
  });
  it('names notice rows from their IRC notice id', () => {
    expect(twitchNotice(fiber(document.createElement('div'), { message: { msgId: 'resub' } }))).toBe('sub');
    expect(twitchNotice(fiber(document.createElement('div'), { notice: { tags: { 'msg-id': 'announcement' } } }))).toBe('announcement');
    expect(twitchNotice(fiber(document.createElement('div'), { type: 'viewermilestone' }))).toBe('streak');
    expect(twitchNotice(fiber(document.createElement('div'), { type: 'raid' }))).toBeNull();
  });
});

// --- Shared helpers for the feature tests below -------------------------------------------------
import { EmoteIndex } from '../src/chat/index';
import type { FeatureContext } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { type Settings, compact, merge } from '../src/settings';
import type { Site } from '../src/sites/index';

let clock = 1_000_000;
const withS = (over: Record<string, unknown>): Settings => merge({ ...compact(DEFAULTS), ...JSON.parse(JSON.stringify(over)) });
function fctx(settings: Settings = DEFAULTS, site: Site = twitch, extra: Partial<FeatureContext> = {}): FeatureContext {
  return { doc: document, site, settings, index: new EmoteIndex(DEFAULT_ORDER), now: () => clock, channel: () => ({ platform: site.platform, id: '1', login: 'chan' }), others: () => [], local: null, ...extra };
}
const chatList = () => document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!;
function say(f: Feature, text: string, login = 'nora', over: Partial<MessageInfo> = {}, attrs = ''): HTMLElement {
  chatList().insertAdjacentHTML('beforeend', line(text, login).replace('data-a-target="chat-line-message"', `data-a-target="chat-line-message" ${attrs}`));
  const m = chatList().lastElementChild as HTMLElement;
  f.prepare?.(m, { sender: null, login, text, at: clock, ...over });
  f.message?.(m, { sender: null, login, text, at: clock, ...over });
  return m;
}

// --- Pause ---------------------------------------------------------------------------------------
import { chatPause, holdChat, pausedText } from '../src/features/scroll/pause';

describe('pause chat', () => {
  let box: HTMLElement;
  let top = 0;
  beforeEach(() => {
    document.body.innerHTML = `<div class="simplebar-scroll-content"><div class="wrap"><div data-test-selector="chat-scrollable-area__message-container">${line('one')}</div></div></div>`;
    box = document.querySelector('.simplebar-scroll-content')!;
    top = 500;
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 500 });
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => void (top = Math.min(500, Math.max(0, v))) });
  });
  const over = (t: Element) => t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  const leave = () => document.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null }));

  it('holds the view while the pointer is over chat, counts new lines, and goes back to live chat', () => {
    const f = chatPause();
    f.start!(fctx());
    over(chatList().firstElementChild!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('Chat paused');
    // Twitch scrolls to the bottom for a new line; the view goes back.
    top = 400;
    box.dispatchEvent(new Event('scroll'));
    expect(top).toBe(500);
    say(f, 'two');
    say(f, 'three');
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('2 new messages');
    // Only the chat's own list gets the pill, right after it.
    expect(document.querySelector('.cyextv-paused')!.previousElementSibling).toBe(chatList());
    top = 300;
    leave();
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    expect(document.querySelector('.cyextv-paused')).toBeNull();
    expect(top).toBe(500);
    f.stop!();
  });

  it('leaves your own scrolling alone, and doesn’t jump back after it', () => {
    clock = 1_000_000;
    const f = chatPause();
    f.start!(fctx());
    over(chatList().firstElementChild!);
    box.dispatchEvent(new WheelEvent('wheel'));
    top = 200;
    box.dispatchEvent(new Event('scroll'));
    expect(top).toBe(200);
    leave();
    expect(top).toBe(200);
    f.stop!();
  });

  it('doesn’t pin when you had scrolled up already (the site holds chat then)', () => {
    top = 100;
    const f = chatPause();
    f.start!(fctx());
    over(chatList().firstElementChild!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    f.stop!();
  });

  it('holds chat while the key is held, and for other features', () => {
    const f = chatPause();
    f.start!(fctx(withS({ chat: { pauseOnHover: false, pauseKey: 'ctrl' } })));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    holdChat('select', true);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    holdChat('select', false);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    // Hover is off here.
    over(chatList().firstElementChild!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    f.stop!();
    holdChat('select', true);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
  });

  it('moves on once the pointer rests for the set time, and the pill takes you back', () => {
    vi.useFakeTimers();
    const f = chatPause();
    f.start!(fctx(withS({ chat: { pauseStill: 2 } })));
    chatList().firstElementChild!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    vi.advanceTimersByTime(2100);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    over(chatList().firstElementChild!);
    (document.querySelector('.cyextv-paused button') as HTMLButtonElement).click();
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    // Still over chat: no pause again until the pointer leaves and comes back.
    over(chatList().firstElementChild!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    f.stop!();
  });

  it('words the pill', () => {
    expect(pausedText(0)).toBe('Chat paused');
    expect(pausedText(1)).toBe('1 new message');
    expect(pausedText(5000)).toBe('999+ new messages');
  });
});

// --- History cap and messages kept ---------------------------------------------------------------------
import { RECENT_URL, loadHistory, trim } from '../src/features/history/index';
import { HISTORY_MAX } from '../src/settings';

describe('history cap and messages kept', () => {
  const priv = (n: number, at: number) => `@id=m${n};tmi-sent-ts=${at};user-id=${n} :u${n}!u${n}@u${n} PRIVMSG #chan :line ${n}`;
  it('asks for deck’s range (50 to 2000, 500 by default) and keeps lines in range', () => {
    expect(DEFAULTS.history.lines).toBe(500);
    expect(HISTORY_MAX).toBe(2000);
    expect(merge({ history: { lines: 10 } }).history.lines).toBe(50);
    expect(merge({ history: { lines: 99999 } }).history.lines).toBe(2000);
    expect(DEFAULTS.chat.scrollback).toBe(1000);
    expect(merge({ chat: { scrollback: 5 } }).chat.scrollback).toBe(100);
    expect(merge({ chat: { scrollback: 1e9 } }).chat.scrollback).toBe(8000);
  });

  it('past the service’s 800, the older part comes from logs.cyex.app (when allowed)', async () => {
    const recent = Array.from({ length: 800 }, (_, i) => priv(1000 + i, 2_000_000 + i));
    const logs = { messages: Array.from({ length: 300 }, (_, i) => ({ raw: priv(i, 1_000_000 + i) })).reverse() };
    const asked: string[] = [];
    const fetch: FetchJson = async (url) => {
      asked.push(url);
      return url.startsWith(RECENT_URL) ? { messages: recent } : logs;
    };
    const got = await loadHistory(fetch, 'chan', 1000, true, 3_000_000);
    expect(asked[0]).toContain('limit=800');
    expect(got.lines).toHaveLength(1000);
    expect(got.lines[0]!.text).toBe('line 100');
    expect(got.lines[999]!.text).toBe('line 1799');
    expect(got.source).toBe('recent-messages and logs.cyex.app');
    // Without gap filling: what the service has.
    const only = await loadHistory(fetch, 'chan', 1000, false, 3_000_000);
    expect(only.lines).toHaveLength(800);
  });

  it('the History block gives up its oldest lines first', () => {
    const block = document.createElement('div');
    block.innerHTML = '<div class="head"></div>' + Array.from({ length: 5 }, (_, i) => `<div data-cyextv-history>${i}</div>`).join('') + '<div class="foot"></div>';
    expect(trim(block, 3)).toBe(2);
    expect([...block.querySelectorAll('[data-cyextv-history]')].map((l) => l.textContent)).toEqual(['2', '3', '4']);
    expect(trim(block, -10)).toBe(3);
    expect(block.querySelectorAll('[data-cyextv-history]')).toHaveLength(0);
    expect(block.children).toHaveLength(2);
  });
});
