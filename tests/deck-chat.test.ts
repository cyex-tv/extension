// @vitest-environment jsdom
// Deck parity, chat part: a lighter chat observer, pause on hover or a held key, the built-in
// highlights and rule conditions, look-alike letters, filters, emote changes, plain names, own
// colours, hotkeys and the new defaults.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, ROOT_CHECK_MS } from '../src/content/app';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { twitchExtras, twitchNotice } from '../src/main/react';
import type { EmoteSet, FetchJson } from '../src/providers/types';
import { twitch } from '../src/sites/twitch';
import { EmoteIndex } from '../src/chat/index';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS, HISTORY_MAX, type Settings, compact, hiddenInRule, merge, personRule } from '../src/settings';
import type { Site } from '../src/sites/index';
import { chatPause, holdChat, pausedText } from '../src/features/scroll/pause';
import { NOT_NOW_KEY, RECENT_URL, history, loadHistory, trim } from '../src/features/history/index';
import { compileIgnores, compilePattern, compileRules } from '../src/features/highlights/match';
import { fold, foldMap } from '../src/features/highlights/lookalike';
import { WhenSense, holds, readWhen } from '../src/features/highlights/when';
import { highlights } from '../src/features/highlights/highlights';
import { ignores } from '../src/features/highlights/ignores';
import { badgeHighlights, badgeMatch } from '../src/features/highlights/badges';
import { noticeHighlights } from '../src/features/highlights/notices';
import { INBOX_KEY } from '../src/features/highlights/inbox';
import { readNotifyRequest } from '../src/features/notify/rules';
import { itemNode } from '../src/menu/items';
import { type Item, findSection } from '../src/options/schema';
import { SIMILAR_FLIP, flipSimilar, similarCss, similarMessages } from '../src/features/lines/similar';
import { EMOTE_CHANGES_EVENT, LINES_KEPT, changeText, emoteChange, emoteChanges } from '../src/features/emotes/changes';
import { nameClicks } from '../src/features/names/clicks';
import { plainNameLinks, plainNames } from '../src/features/names/plain';
import { userColors } from '../src/features/people/colors';
import { NotesStore, readNotes } from '../src/features/people/notes';
import { buildNotes } from '../src/features/people/notes-card';
import { SEVENTV_GLOBAL } from './fixtures';
import { shortcuts } from '../src/features/people/shortcuts';
import { lineSelect } from '../src/features/scroll/select';
import { timestamps } from '../src/features/looks/timestamps';
import { kick } from '../src/sites/kick';
import { KICK_LIVE, kickLiveList } from './site-fixtures';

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
  it('yields between slices on a cold load and cancels the backlog on stop', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = LIST;
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.innerHTML =
      Array.from({length: 150}, (_, i) => line(String(i))).join('');
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    await vi.advanceTimersByTimeAsync(20);
    expect(f.seen.length).toBeGreaterThan(0);
    expect(f.seen.length).toBeLessThan(150);
    await vi.advanceTimersByTimeAsync(300);
    expect(new Set(f.seen).size).toBe(150);
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.innerHTML =
      Array.from({length: 150}, (_, i) => line('after' + i)).join('');
    await vi.advanceTimersByTimeAsync(20);
    const count = f.seen.length;
    app.stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(f.seen.length).toBe(count);
    expect(app.queued()).toBe(0);
  });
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
    expect(twitchNotice(fiber(document.createElement('div'), { type: 'raid' }))).toBe('raid');
    expect(twitchNotice(fiber(document.createElement('div'), { message: { tags: { msgId: 'viewer_milestone' } } }))).toBe('streak');
  });
});

// --- Shared helpers for the feature tests below -------------------------------------------------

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

  /** The site puts a new list in the old one's place. */
  const replaceList = () => {
    const next = box.cloneNode(true) as HTMLElement;
    next.querySelector('.cyextv-paused')?.remove();
    for (const [k, v] of [['scrollHeight', 1000], ['clientHeight', 500]] as const) Object.defineProperty(next, k, { configurable: true, get: () => v });
    let at = 500;
    Object.defineProperty(next, 'scrollTop', { configurable: true, get: () => at, set: (v: number) => void (at = Math.min(500, Math.max(0, v))) });
    box.replaceWith(next);
    return next;
  };
  it.each(['the pointer moves', 'a message comes'])('holds the new list when the site replaces it during a pause (%s)', (how) => {
    const f = chatPause();
    f.start!(fctx());
    over(chatList().firstElementChild!);
    say(f, 'two');
    const next = replaceList();
    // What a new list comes with isn't news: nothing is held yet.
    say(f, 'backlog', 'nora', { at: 0 });
    expect(document.querySelector('.cyextv-paused')).toBeNull();
    if (how === 'a message comes') say(f, 'three');
    else over(chatList().firstElementChild!);
    expect(document.querySelector('.cyextv-paused')!.previousElementSibling).toBe(chatList());
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe(how === 'a message comes' ? '1 new message' : 'Chat paused');
    next.scrollTop = 400;
    next.dispatchEvent(new Event('scroll'));
    expect(next.scrollTop).toBe(500);
    leave();
    expect(document.querySelector('.cyextv-paused')).toBeNull();
    f.stop!();
  });

  /** Twitch's list: keeps `max` lines, scrolls to the newest unless paused, pauses on a wheel turn off the bottom. */
  const fakeTwitch = (f: Feature, max: number, canPause = true) => {
    const list = chatList() as HTMLElement;
    const paused = 'chat-scrollable-area__message-container--paused';
    const state = { asks: 0, held: false, unread: 0 };
    const viewport = document.createElement('div');
    viewport.className = 'chat-list--default';
    document.body.append(viewport);
    viewport.append(box);
    viewport.insertAdjacentHTML('beforeend', '<div class="chat-paused-footer"><button>Chat paused due to scroll</button></div>');
    document.querySelector<HTMLElement>('.chat-paused-footer button')!.onclick = () => { state.held = false; list.classList.remove(paused); };
    // 25px a line, in a 500px view.
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => list.childElementCount * 25 });
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => void (top = Math.max(0, Math.min(list.childElementCount * 25 - 500, v))) });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const at = this.parentElement === list ? [...list.children].indexOf(this) * 25 - top : 0;
      return new DOMRect(0, at, 300, this.parentElement === list ? 25 : 500);
    });
    box.addEventListener('wheel', () => {
      if (list.childElementCount * 25 - top - 500 <= 10) return;
      state.asks++;
      if (canPause) { state.held = true; list.classList.add(paused); }
    });
    const arrive = async (n: number) => {
      for (let i = 0; i < n; i++) {
        if (state.held) { state.unread++; continue; }
        say(f, `m${i}`);
        while (list.childElementCount > max) list.firstElementChild!.remove();
        box.scrollTop = 1e6;
        await Promise.resolve();
      }
    };
    return { list, state, arrive };
  };
  const firstShown = (list: Element) => list.children[Math.round(top / 25)];

  it('keeps the same line in view in a fast chat: Twitch’s own pause takes over before that line is trimmed', async () => {
    const f = chatPause();
    const { list, state, arrive } = fakeTwitch(f, 150);
    f.start!(fctx());
    await arrive(200);
    over(list.lastElementChild!);
    const held = firstShown(list)!;
    await arrive(60);
    // Far from being trimmed: chat goes on drawing, and counting, new lines.
    expect(state.asks).toBe(0);
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('60 new messages');
    await arrive(400);
    expect(state.held).toBe(true);
    expect(held.isConnected).toBe(true);
    expect(firstShown(list)).toBe(held);
    await vi.waitFor(() => expect(document.querySelector('.cyextv-paused')!.textContent).toMatch(/^\d+\+ new messages$/));
    // Leaving lets Twitch go on, at the newest line.
    leave();
    expect(state.held).toBe(false);
    expect(top).toBe(list.childElementCount * 25 - 500);
    f.stop!();
    vi.restoreAllMocks();
  });

  it('holds what shows now, and counts from there, when the held line is trimmed after all', async () => {
    const f = chatPause();
    const { list, arrive } = fakeTwitch(f, 150, false);
    f.start!(fctx());
    await arrive(200);
    over(list.lastElementChild!);
    const first = firstShown(list)!;
    await arrive(131);
    expect(first.isConnected).toBe(false);
    const held = firstShown(list)!;
    await arrive(20);
    expect(firstShown(list)).toBe(held);
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('20 new messages');
    f.stop!();
    vi.restoreAllMocks();
  });

  it('does not count lines judged again after a settings change as new', () => {
    const f = chatPause();
    const c = fctx();
    f.start!(c);
    over(chatList().firstElementChild!);
    const row = chatList().firstElementChild!;
    f.message!(row, { sender: null, login: 'a', text: 'one', at: c.now() - 60_000 });
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('Chat paused');
    f.message!(row, { sender: null, login: 'a', text: 'two', at: c.now() });
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('1 new message');
    f.stop!();
  });

  it('explicit resume clears a manual scroll and Twitch pause together, even on empty chat', () => {
    const viewport = document.createElement('div');
    viewport.className = 'chat-list--default';
    const native = document.createElement('button');
    native.dataset.cxScrollNotice = '';
    const clicked = vi.fn();
    native.onclick = clicked;
    document.body.append(viewport);
    viewport.append(box, native);
    chatList().replaceChildren();
    const f = chatPause();
    f.start!(fctx());
    over(box);
    box.dispatchEvent(new WheelEvent('wheel'));
    top = 120;
    box.dispatchEvent(new Event('scroll'));
    const button = viewport.querySelector<HTMLButtonElement>(':scope > .cyextv-paused button')!;
    over(button);
    button.click();
    expect(top).toBe(500);
    expect(clicked).toHaveBeenCalledTimes(1);
    over(box);
    expect(viewport.querySelector('.cyextv-paused')).toBeNull();
    f.stop!();
  });

  it('hands focus on after a keyboard resume: the message box, else the scroller; not after a mouse click', () => {
    const input = document.createElement('textarea');
    input.dataset.aTarget = 'chat-input';
    document.body.append(input);
    const f = chatPause();
    f.start!(fctx());
    const press = (detail: number) => {
      leave();
      over(chatList().firstElementChild!);
      const pill = document.querySelector<HTMLButtonElement>('.cyextv-paused button')!;
      pill.focus();
      pill.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    };
    press(1);
    expect(document.activeElement).toBe(document.body);
    press(0);
    expect(document.activeElement).toBe(input);
    input.remove();
    press(0);
    expect(document.activeElement).toBe(box);
    box.blur();
    expect(box.hasAttribute('tabindex')).toBe(false);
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

  it('keeps your scroll when a line arrives before the next frame', async () => {
    clock = 1_000_000;
    const f = chatPause();
    f.start!(fctx());
    over(chatList().firstElementChild!);
    box.dispatchEvent(new WheelEvent('wheel'));
    top = 200;
    box.dispatchEvent(new Event('scroll'));
    // A line comes in the same frame: holding chat must not put the old place back.
    chatList().insertAdjacentHTML('beforeend', line('new'));
    f.message!(chatList().lastElementChild!, { sender: null, login: 'nora', text: 'new', at: clock });
    await Promise.resolve();
    await Promise.resolve();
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
    // It moves again: paused again.
    chatList().firstElementChild!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 5 }));
    (document.querySelector('.cyextv-paused button') as HTMLButtonElement).click();
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    // Still over chat: no pause again until the pointer leaves and comes back.
    over(chatList().firstElementChild!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    f.stop!();
  });

  it('does not hold chat for the mouse events a tap makes, and still does for a mouse', () => {
    const f = chatPause();
    f.start!(fctx());
    const name = chatList().firstElementChild!;
    const pointer = (type: string, pointerType: string) =>
      name.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }));
    pointer('pointerover', 'touch');
    pointer('pointerdown', 'touch');
    over(name);
    name.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    pointer('pointermove', 'mouse');
    over(name);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    f.stop!();
  });

  it('words the pill', () => {
    expect(pausedText(0)).toBe('Chat paused');
    expect(pausedText(1)).toBe('1 new message');
    expect(pausedText(5000)).toBe('999+ new messages');
  });
});

// --- History cap and messages kept ---------------------------------------------------------------------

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

  it('offers recent history once: "Not now" is kept on this device, without moving chat', async () => {
    const data: Record<string, unknown> = {};
    const fetch = vi.fn(async () => { throw new Error('no_permission'); });
    const open = vi.fn();
    const start = async () => {
      document.body.innerHTML = LIST;
      const f = history();
      f.start!(fctx(DEFAULTS, twitch, { fetch, local: memory(data), openUsercardSettings: open }));
      await vi.waitFor(() => expect(document.querySelector('.cyextv-history')).not.toBeNull());
      return { f, block: document.querySelector<HTMLElement>('.cyextv-history')! };
    };
    const first = await start();
    expect(first.block.hidden).toBe(false);
    const [allow, later] = [...first.block.querySelectorAll('button')];
    expect(allow!.textContent).toBe('Allow recent chat history');
    allow!.click();
    expect(open).toHaveBeenCalledWith('history.enabled');
    later!.click();
    // Its room stays while this chat is open.
    expect(first.block.isConnected && !first.block.hidden).toBe(true);
    expect(first.block.style.visibility).toBe('hidden');
    expect(data[NOT_NOW_KEY]).toBe(true);
    first.f.stop!();
    await Promise.resolve();
    const next = await start();
    expect(next.block.hidden).toBe(true);
    // The hidden block stands for this chat: the service isn't asked again on every look.
    const asked = fetch.mock.calls.length;
    await new Promise((r) => setTimeout(r, 1100));
    expect(fetch.mock.calls.length).toBe(asked);
    next.f.stop!();
    await Promise.resolve();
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

// --- Highlights: look-alikes, conditions, built-ins, per-rule alerts, silent chats ---------------------

const memory = (data: Record<string, unknown> = {}): ExtStorageArea & { data: Record<string, unknown> } => ({
  data,
  get: async (k: string | string[] | null) => (typeof k === 'string' ? (k in data ? { [k]: data[k] } : {}) : { ...data }),
  set: async (o: Record<string, unknown>) => void Object.assign(data, o),
  remove: async () => {},
} as unknown as ExtStorageArea & { data: Record<string, unknown> });
const ENV = { channel: 'chan', role: null, live: null, first: false } as const;

describe('look-alike letters', () => {
  it('folds Cyrillic, fullwidth, maths letters and accents to ASCII, and leaves the rest', () => {
    expect(fold('рау раl')).toBe('pay pal');
    expect(fold('ＦＲＥＥ ２')).toBe('FREE 2');
    expect(fold('𝐟𝐚𝐧𝐜𝐲 𝟎')).toBe('fancy 0');
    expect(fold('Gräfin 日本')).toBe('Grafin 日本');
    expect(fold('plain ascii 123')).toBe('plain ascii 123');
  });
  it('keeps where each folded letter came from, so marks land on the original text', () => {
    const { folded, map } = foldMap('a𝐟b');
    expect(folded).toBe('afb');
    expect(map).toEqual([0, 1, 3, 4]);
    const m = compilePattern('fancy', { regex: false, wholeWord: true, matchCase: false, lookalikes: true })!;
    const text = 'so 𝐟𝐚𝐧𝐜𝐲 here';
    const [[a, b]] = m.ranges(text) as [[number, number]];
    expect(text.slice(a, b)).toBe('𝐟𝐚𝐧𝐜𝐲');
    expect(compilePattern('fancy', { regex: false, wholeWord: true, matchCase: false })!.ranges(text)).toEqual([]);
  });
  it('ignores use them when switched on, swapping the original letters', () => {
    const chat = merge({ chat: { ignores: [{ pattern: 'paypal', hide: false, swap: '***' }] } }).chat;
    expect(compileIgnores(chat, null, { lookalikes: true }).swap('pay at раураl now')).toBe('pay at *** now');
    expect(compileIgnores(chat, null).swap('pay at раураl now')).toBe('pay at раураl now');
  });
});

describe('rule conditions', () => {
  it('cleans what is stored and drops a rule’s empty conditions', () => {
    expect(readWhen({ channels: ' #Nora, bad-name!, lumen_fox ', notChannels: true, role: 'mod', live: 'nope' })).toEqual({ channels: ['nora', 'lumen_fox'], notChannels: true, role: 'mod' });
    expect(readWhen({ notChannels: true, channels: [] })).toBeUndefined();
    expect(readWhen('x')).toBeUndefined();
  });
  it('holds only when every condition does; unknown never holds', () => {
    expect(holds(undefined, ENV)).toBe(true);
    expect(holds({ channels: ['chan'] }, ENV)).toBe(true);
    expect(holds({ channels: ['chan'], notChannels: true }, ENV)).toBe(false);
    expect(holds({ channels: ['other'], notChannels: true }, ENV)).toBe(true);
    expect(holds({ role: 'vip' }, ENV)).toBe(false);
    expect(holds({ role: 'vip' }, { ...ENV, role: 'mod' })).toBe(true);
    expect(holds({ role: 'broadcaster' }, { ...ENV, role: 'mod' })).toBe(false);
    expect(holds({ firstOnly: true }, { ...ENV, first: true })).toBe(true);
    expect(holds({ live: 'live' }, ENV)).toBe(false);
    expect(holds({ live: 'offline' }, { ...ENV, live: false })).toBe(true);
  });
  it('reads your role from the page and your own badges, and live from the page', () => {
    document.body.innerHTML = '<div class="video-player"></div>';
    const sense = new WhenSense(document, twitch, () => clock);
    expect(sense.env('chan', false)).toEqual({ channel: 'chan', role: null, live: false, first: false });
    sense.sawOwn(['vip', 'subscriber']);
    expect(sense.role()).toBe('vip');
    document.documentElement.dataset.cyextvRole = 'mod';
    expect(sense.role()).toBe('mod');
    delete document.documentElement.dataset.cyextvRole;
  });
  it('applies to word, people and badge rules, and to ignores', () => {
    const chat = merge({
      chat: {
        highlights: [{ pattern: 'hey', when: { channels: ['elsewhere'] } }],
        people: [{ name: 'nora', when: { role: 'mod' } }],
        ignores: [{ pattern: 'spoiler', hide: true, when: { live: 'live' } }],
      },
    }).chat;
    const rules = compileRules(chat, 'me');
    expect(rules.classify({ login: 'x', text: 'hey' }, false, ENV)).toBeNull();
    expect(rules.classify({ login: 'x', text: 'hey' }, false, { ...ENV, channel: 'elsewhere' })?.kind).toBe('word');
    expect(rules.classify({ login: 'nora', text: 'hi' }, false, ENV)).toBeNull();
    expect(rules.classify({ login: 'nora', text: 'hi' }, false, { ...ENV, role: 'broadcaster' })?.kind).toBe('person');
    const ig = compileIgnores(chat, 'me');
    expect(ig.hides({ login: 'x', text: 'spoiler' }, ENV)).toBe(false);
    expect(ig.hides({ login: 'x', text: 'spoiler' }, { ...ENV, live: true })).toBe(true);
    const badge = { badge: 'vip', color: '', sound: false, when: { channels: ['chan'] } };
    expect(badgeMatch([badge], ['vip'])).toBeNull();
    expect(badgeMatch([badge], ['vip'], ENV)).toBe(badge);
  });
});

describe('built-in highlights and rule extras', () => {
  it('replies to you and channel-point highlights, with deck’s colours; regex people', () => {
    const s = merge({ chat: { people: [{ name: '^bot_', regex: true, color: '#00ff00' }] } });
    const rules = compileRules(s.chat, 'me', s.highlight);
    const reply = rules.classify({ login: 'nora', text: 'sure', replyTo: 'me' }, false, ENV)!;
    expect(reply).toMatchObject({ kind: 'reply', color: '#3d7bff', show: true });
    expect(rules.classify({ login: 'nora', text: 'sure', replyTo: 'someone' }, false, ENV)).toBeNull();
    expect(rules.classify({ login: 'nora', text: 'look', redeemed: true }, false, ENV)).toMatchObject({ kind: 'redeemed', color: '#a970ff', show: false });
    expect(rules.classify({ login: 'bot_x', text: 'hi' }, false, ENV)).toMatchObject({ kind: 'person', color: '#00ff00' });
    expect(rules.classify({ login: 'robot_x', text: 'hi' }, false, ENV)).toBeNull();
    // Switched off, they're plain lines again.
    const off = merge({ highlight: { builtins: { replies: { on: false }, redeemed: { on: false } } } });
    const r2 = compileRules(off.chat, 'me', off.highlight);
    expect(r2.classify({ login: 'nora', text: 'sure', replyTo: 'me' }, false, ENV)).toBeNull();
    expect(r2.classify({ login: 'nora', text: 'look', redeemed: true }, false, ENV)).toBeNull();
  });
  it('defaults: all five on, replies in the mentions list, no sounds', () => {
    const b = DEFAULTS.highlight.builtins;
    expect(Object.values(b).every((x) => x.on && !x.sound && !x.notify)).toBe(true);
    expect(b.replies.show).toBe(true);
    expect(b.subs.show).toBe(false);
  });
  it('stores a rule’s extras only when set, so synced storage stays small', () => {
    const s = merge({ chat: { highlights: [{ pattern: 'a', show: false, notify: false, when: { channels: [] } }, { pattern: 'b', show: true, when: { firstOnly: true } }] } });
    expect(s.chat.highlights[0]).toEqual({ pattern: 'a', regex: false, wholeWord: true, matchCase: false, color: '', sound: false, wordsOnly: false });
    expect(s.chat.highlights[1]).toMatchObject({ show: true, when: { firstOnly: true } });
    const stored = compact({ ...s, chat: { ...s.chat, highlights: [{ ...s.chat.highlights[0]!, show: false } as never] } }) as { chat: { highlights: object[] } };
    expect(stored.chat.highlights[0]).not.toHaveProperty('show');
    expect(personRule({ name: '^Bot_', regex: true })).toEqual({ name: '^Bot_', color: '', sound: false, regex: true });
  });
  it('a word rule with List and Notify goes to the mentions list and asks for a notification', async () => {
    const local = memory();
    const sent: unknown[] = [];
    const s = merge({ chat: { highlights: [{ pattern: 'gg', show: true, notify: true }] }, notify: { mentions: true, onlyUnfocused: false } });
    const f = highlights();
    document.body.innerHTML = LIST;
    f.start!(fctx(s, twitch, { local, send: async (m) => void sent.push(m) }));
    clock += 5000;
    const m = say(f, 'gg wp');
    expect(m.dataset.cyextvHl).toBe('word');
    f.stop!();
    await new Promise((r) => setTimeout(r, 1100));
    expect((local.data[INBOX_KEY] as { text: string }[])[0]!.text).toBe('gg wp');
    expect(sent).toHaveLength(1);
    expect((sent[0] as { request: { kind: string } }).request.kind).toBe('highlight');
  });
  it('notifies a line that arrives right at the start, but not one judged again that came before it', () => {
    const sent: unknown[] = [];
    const s = merge({ chat: { highlights: [{ pattern: 'gg', notify: true }] }, notify: { mentions: true, onlyUnfocused: false } });
    const f = highlights();
    document.body.innerHTML = LIST;
    f.start!(fctx(s, twitch, { send: async (m) => void sent.push(m) }));
    say(f, 'gg live');
    expect(sent).toHaveLength(1);
    clock += 20_000;
    say(f, 'gg again, an older line drawn again after a restart', 'ivy', { at: clock - 30_000 });
    expect(sent).toHaveLength(1);
    f.stop!();
  });

  it('silent chats never notify', () => {
    const sent: unknown[] = [];
    const s = merge({ chat: { highlights: [{ pattern: 'gg', notify: true }] }, notify: { mentions: true, onlyUnfocused: false }, highlight: { muted: ['chan'] } });
    const f = highlights();
    document.body.innerHTML = LIST;
    f.start!(fctx(s, twitch, { send: async (m) => void sent.push(m) }));
    const m = say(f, 'gg');
    expect(m.dataset.cyextvHl).toBe('word');
    expect(sent).toHaveLength(0);
    f.stop!();
  });
  it('reads replies and channel points from the page script’s tags on the line', () => {
    const f = highlights();
    document.body.innerHTML = LIST;
    f.start!(fctx(merge({}), { ...twitch, self: () => 'me' }));
    expect(say(f, 'yes', 'nora', {}, 'data-cyextv-reply="me"').dataset.cyextvHl).toBe('reply');
    expect(say(f, 'look here', 'nora', {}, 'data-cyextv-redeemed').dataset.cyextvHl).toBe('redeemed');
    f.stop!();
  });
  it('the background takes a highlight notification and titles it without "mentioned you"', () => {
    expect(readNotifyRequest({ kind: 'highlight', platform: 'twitch', channel: 'chan', login: 'nora', text: 'gg' })).toEqual({ kind: 'highlight', platform: 'twitch', channel: 'chan', login: 'nora', text: 'gg' });
    expect(readNotifyRequest({ kind: 'other', platform: 'twitch', channel: 'chan', login: 'nora', text: 'gg' })).toBeNull();
  });
  it('badge rules can go to the list too', async () => {
    const local = memory();
    const s = merge({ highlight: { badges: [{ badge: 'vip', show: true }] } });
    const f = badgeHighlights();
    document.body.innerHTML = LIST;
    f.start!(fctx(s, twitch, { local }));
    say(f, 'hello', 'nora', {}, 'data-cyextv-badges="vip"');
    f.stop!();
    await new Promise((r) => setTimeout(r, 1100));
    expect((local.data[INBOX_KEY] as { text: string }[])[0]!.text).toBe('hello');
  });
});

describe('notice rows: subs, announcements, watch streaks', () => {
  it('recognizes standalone, delayed and nested streaks while leaving regular chat alone', async () => {
    document.body.innerHTML = LIST;
    const f = noticeHighlights();
    f.start!(fctx(merge({ chat: { hide: { userNotices: true } } })));
    chatList().innerHTML = '<div data-test-selector="viewer-milestone"></div><div class="user-notice-line"></div>' +
      '<div class="user-notice-line"><span class="watch-streak"></span></div>' +
      '<div data-a-target="chat-line-message">a watch streak</div><div class="user-notice-line">nora subscribed</div>';
    const lit = () => [...chatList().children].map(r => r.getAttribute('data-cyextv-hl'));
    await vi.waitFor(() => expect(lit()).toEqual(['streak', null, 'streak', null, null]), { timeout: 5000 });
    chatList().children[1]!.textContent = 'Shared a watch streak';
    await vi.waitFor(() => expect(lit()).toEqual(['streak', 'streak', 'streak', null, null]), { timeout: 5000 });
    expect(chatList().querySelectorAll('[data-cyextv-hl]')).toHaveLength(3);
    f.stop!();
  });

  it('colours new notice rows by kind, from the page script’s tag or the markup', async () => {
    document.body.innerHTML = LIST;
    const f = noticeHighlights();
    f.start!(fctx());
    chatList().insertAdjacentHTML('beforeend', '<div class="user-notice-line" data-cyextv-notice="sub">nora subscribed</div>');
    chatList().insertAdjacentHTML('beforeend', '<div data-test-selector="user-notice-line" data-cyextv-notice="">Announcement hello all</div>');
    chatList().insertAdjacentHTML('beforeend', '<div class="user-notice-line" data-cyextv-notice="">nora is raiding with 5 viewers</div>');
    const rows = [...chatList().children] as HTMLElement[];
    await vi.waitFor(() => expect(rows.map((r) => r.dataset.cyextvHl ?? null)).toEqual(['sub', 'announcement', null]), { timeout: 5000 });
    expect(rows[0]!.style.getPropertyValue('--cyextv-hl')).toBe('#a970ff');
    f.stop!();
    expect(rows[0]!.dataset.cyextvHl).toBeUndefined();
  });
  it('one switched off stays plain', async () => {
    document.body.innerHTML = LIST;
    const f = noticeHighlights();
    f.start!(fctx(merge({ highlight: { builtins: { subs: { on: false } } } })));
    chatList().insertAdjacentHTML('beforeend', '<div class="user-notice-line" data-cyextv-notice="streak">nora shared a watch streak</div><div class="user-notice-line" data-cyextv-notice="sub">x</div>');
    const rows = [...chatList().children] as HTMLElement[];
    await vi.waitFor(() => expect(rows.map((r) => r.dataset.cyextvHl ?? null)).toEqual(['streak', null]), { timeout: 5000 });
    expect(rows[0]!.style.getPropertyValue('--cyextv-hl')).toBe('#4fd6ff');
    f.stop!();
  });
});

describe('filters: hidden in one chat', () => {
  it('reads "name in channel" and hides only there', () => {
    expect(hiddenInRule({ name: 'Nora in #Lumen_Fox' })).toEqual({ name: 'nora', channel: 'lumen_fox' });
    expect(hiddenInRule({ name: 'nora', channel: 'chan' })).toEqual({ name: 'nora', channel: 'chan' });
    expect(hiddenInRule({ name: 'nora in some-name' })).toEqual({ name: 'nora', channel: 'some-name' });
    expect(hiddenInRule({ name: 'nora' })).toBeNull();
    const chat = merge({ chat: { hiddenIn: [{ name: 'nora', channel: 'chan' }] } }).chat;
    const ig = compileIgnores(chat, null);
    expect(ig.hides({ login: 'nora', text: 'hi' }, ENV)).toBe(true);
    expect(ig.hides({ login: 'nora', text: 'hi' }, { ...ENV, channel: 'other' })).toBe(false);
  });
  it('the ignores feature hides them in that chat', () => {
    document.body.innerHTML = LIST;
    const f = ignores();
    const s = merge({ chat: { hiddenIn: [{ name: 'nora', channel: 'chan' }] } });
    expect(f.enabled(s)).toBe(true);
    f.start!(fctx(s));
    const m = say(f, 'hi');
    expect(m.hasAttribute('data-cyextv-hidden')).toBe(true);
    f.stop!();
  });
});

// --- Settings page: rule conditions fold under the row, built-ins are one row each ---------------------

describe('settings page rows for rules and built-ins', () => {
  const ictx = (settings: Settings, update: (s: Settings) => void) =>
    ({
      settings: () => settings,
      update: async (next: Settings) => (update(next), true),
      apply: async () => true,
      toast: () => {},
      notes: null as never,
      hidden: null as never,
      ruleError: null,
      refuse: () => {},
      openPage: null,
      permissions: 'request',
      permissionNote: null,
      notePermission: () => {},
      doc: document,
    }) as Parameters<typeof itemNode>[0];

  it('folds a rule’s conditions into “Only when”, counts the set ones, and saves them nested', () => {
    let saved: Settings | null = null;
    const s = merge({ chat: { highlights: [{ pattern: 'gg', when: { channels: ['chan'] } }] } });
    const item = findSection('highlights', 'Words')!.items[0] as Item;
    document.body.innerHTML = '';
    document.body.append(itemNode(ictx(s, (n) => (saved = n)), item));
    const summary = document.querySelector('.rule-group > summary')!;
    expect(summary.textContent).toBe('Only when (1)');
    const role = document.querySelector<HTMLSelectElement>('.rule-group select')!;
    role.value = 'mod';
    role.dispatchEvent(new Event('change'));
    expect(merge(saved).chat.highlights[0]!.when).toEqual({ channels: ['chan'], role: 'mod' });
    const channels = document.querySelector<HTMLInputElement>('.rule-group input[aria-label="Channels, Words rule 1"]')!;
    expect(channels.value).toBe('chan');
    channels.value = 'a_b, c_d';
    channels.dispatchEvent(new Event('change'));
    expect(merge(saved).chat.highlights[0]!.when?.channels).toEqual(['a_b', 'c_d']);
  });

  it('draws a built-in as one row whose switches save that field', () => {
    let saved: Settings | null = null;
    const item = findSection('highlights', 'More built in')!.items[0] as Item;
    document.body.innerHTML = '';
    document.body.append(itemNode(ictx(DEFAULTS, (n) => (saved = n)), item));
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.flags input[type="checkbox"]')];
    expect(boxes.map((b) => b.checked)).toEqual([true, false, true, false]);
    boxes[1]!.checked = true;
    boxes[1]!.dispatchEvent(new Event('change'));
    expect(merge(saved).highlight.builtins.replies.sound).toBe(true);
  });
});

// --- Near-duplicates: wider ranges, your own lines, Ctrl+H flip -------------------------------------

describe('near-duplicates', () => {
  it('reaches back up to 10 minutes and can check your own lines', () => {
    expect(merge({ similar: { maxAge: 9999 } }).similar.maxAge).toBe(600);
    document.body.innerHTML = LIST;
    const f = similarMessages();
    f.start!(fctx(merge({ similar: { mode: 'dim', maxAge: 600, own: true, sameUser: false } }), { ...twitch, self: () => 'me' }));
    say(f, 'the same old words', 'me');
    clock += 500_000;
    expect(say(f, 'the same old words', 'me').getAttribute('data-cyextv-similar')).toBe('dim');
    f.stop!();
    // Without "Check your own messages", yours are left alone.
    const g = similarMessages();
    g.start!(fctx(merge({ similar: { mode: 'dim', sameUser: false } }), { ...twitch, self: () => 'me' }));
    say(g, 'the same old words', 'me');
    expect(say(g, 'the same old words', 'me').hasAttribute('data-cyextv-similar')).toBe(false);
    g.stop!();
  });

  it('while off it still marks near copies (shortcuts on), shown only once Ctrl+H flips it', () => {
    document.body.innerHTML = LIST;
    const f = similarMessages();
    expect(f.enabled(DEFAULTS)).toBe(true);
    expect(f.enabled(merge({ chat: { shortcuts: false } }))).toBe(false);
    f.start!(fctx(merge({ similar: { sameUser: false } })));
    say(f, 'buy my followers today', 'a');
    expect(say(f, 'buy my followers today!', 'b').getAttribute('data-cyextv-similar')).toBe('hide');
    expect(similarCss('off')).toContain(`html[${SIMILAR_FLIP}] [data-cyextv-similar="hide"]{display:none!important}`);
    expect(similarCss('hide')).toContain(`html:not([${SIMILAR_FLIP}]) [data-cyextv-similar="hide"]`);
    expect(flipSimilar(document)).toBe(true);
    expect(flipSimilar(document)).toBe(false);
    f.stop!();
  });
});

// --- Chat: emote changes, plain names, your colour for a name ---------------------------------------

describe('emote changes', () => {
  const set = (...e: [string, string][]): EmoteSet => ({ provider: '7tv', scope: 'channel', emotes: e.map(([id, name]) => ({ provider: '7tv', id, name, zeroWidth: false, animated: false, images: [] })) });
  it('tells added, removed and renamed emotes apart by id', () => {
    const c = emoteChange(set(['1', 'catJAM'], ['2', 'Old']), set(['1', 'catJAM'], ['2', 'New'], ['3', 'Kappa2']))!;
    expect(c).toEqual({ provider: '7tv', added: ['Kappa2'], removed: [], renamed: [['Old', 'New']] });
    expect(changeText(c)).toBe('7TV emotes: added Kappa2; renamed Old to New.');
    expect(emoteChange(set(['1', 'a']), set(['1', 'a']))).toBeNull();
    const many = emoteChange(set(), set(...Array.from({ length: 10 }, (_, i): [string, string] => [String(i), `e${i}`])))!;
    expect(changeText(many)).toBe('7TV emotes: added e0, e1, e2, e3, e4, e5, e6, e7 and 2 more.');
  });
  it('draws a line after the last chat line, and keeps only the latest few', () => {
    document.body.innerHTML = LIST;
    const f = emoteChanges();
    f.start!(fctx());
    for (let i = 0; i < LINES_KEPT + 3; i++) document.dispatchEvent(new CustomEvent(EMOTE_CHANGES_EVENT, { detail: { provider: 'bttv', added: [`x${i}`], removed: [], renamed: [] } }));
    const lines = chatList().querySelectorAll('.cyextv-emote-change');
    expect(lines).toHaveLength(LINES_KEPT);
    expect(lines[LINES_KEPT - 1]!.textContent).toBe(`BTTV emotes: added x${LINES_KEPT + 2}.`);
    f.stop!();
    document.dispatchEvent(new CustomEvent(EMOTE_CHANGES_EVENT, { detail: { provider: 'bttv', added: ['late'], removed: [], renamed: [] } }));
    expect(chatList().querySelectorAll('.cyextv-emote-change')).toHaveLength(LINES_KEPT);
  });
  it('the app sends what changed when a live update reloads the channel', async () => {
    let user: unknown = { emote_set: { id: 'S', emotes: [SEVENTV_GLOBAL.emotes[0]] } };
    const fetch: FetchJson = async (url) => (url.startsWith('https://7tv.io/v3/users/') ? user : {});
    const s = merge({ emotes: { cyextv: false, bttv: false, ffz: false } });
    const app = new App({ site: twitch, fetch, settings: s, sockets: null, features: [] });
    const ch = { platform: 'twitch' as const, id: '42', login: 'chan' };
    const seen: unknown[] = [];
    document.addEventListener(EMOTE_CHANGES_EVENT, (e) => seen.push((e as CustomEvent).detail));
    const load = (fresh: boolean) => (app as unknown as { loadChannel(c: unknown, f: boolean): Promise<boolean> }).loadChannel(ch, fresh);
    (app as unknown as { channel: unknown }).channel = ch;
    await load(false);
    expect(seen).toHaveLength(0);
    user = { emote_set: { id: 'S', emotes: [SEVENTV_GLOBAL.emotes[0], SEVENTV_GLOBAL.emotes[1]] } };
    await load(true);
    expect(seen).toEqual([{ provider: '7tv', added: ['RainTime'], removed: [], renamed: [] }]);
  });
});

describe('names typed without @', () => {
  it('finds whole words that are names seen here, not after @, not the sender', () => {
    const known = new Map([['nora', 1], ['lumen_fox', 1]]);
    expect(plainNames('hey nora and @lumen_fox, Lumen_Fox!', known, 'me')).toEqual([[4, 8, 'nora'], [25, 34, 'lumen_fox']]);
    expect(plainNames('noranora nora_x xnora', known, null)).toEqual([]);
    expect(plainNames('i am nora', known, 'nora')).toEqual([]);
  });
  it('a click on such a word opens the card from their latest line', () => {
    document.body.innerHTML = LIST;
    const f = plainNameLinks();
    f.start!(fctx());
    const first = say(f, 'hello', 'lumen_fox');
    const clicked = vi.fn();
    first.querySelector('.chat-author__display-name')!.addEventListener('click', clicked);
    const m = say(f, 'thanks lumen_fox', 'nora');
    const text = m.querySelector('.text-fragment')!.firstChild!;
    const doc = document as Document & { caretRangeFromPoint?: unknown };
    doc.caretRangeFromPoint = () => {
      const r = document.createRange();
      r.setStart(text, 9);
      return r;
    };
    m.querySelector('.text-fragment')!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(clicked).toHaveBeenCalledTimes(1);
    // A click elsewhere in the line is left to the site.
    doc.caretRangeFromPoint = () => {
      const r = document.createRange();
      r.setStart(text, 2);
      return r;
    };
    m.querySelector('.text-fragment')!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(clicked).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(doc, 'caretRangeFromPoint');
    f.stop!();
  });
  it('a line the site uses again for someone else opens nobody’s card', () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain, KICK_LIVE.plain]);
    const [reused, m] = kick.messages(document) as [Element, Element];
    const f = plainNameLinks();
    f.start!({ ...fctx(), site: kick });
    const name = kick.nameElement(reused)!;
    const clicked = vi.fn();
    name.addEventListener('click', clicked);
    const tell = (row: Element, login: string, shown = login) => {
      const el = kick.nameElement(row)!;
      el.title = login;
      el.textContent = shown;
      f.message!(row, { sender: null, login, text: '', at: 0 });
    };
    tell(reused, 'lumen_fox', 'lumen');
    kick.body(m)!.textContent = 'thanks lumen_fox and lumen';
    tell(m, 'nora');
    const text = kick.body(m)!.firstChild!;
    const doc = document as Document & { caretRangeFromPoint?: unknown };
    const click = (at: number) => {
      doc.caretRangeFromPoint = () => {
        const r = document.createRange();
        r.setStart(text, at);
        return r;
      };
      kick.body(m)!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    };
    try {
      click(9);
      click(24);
      expect(clicked).toHaveBeenCalledTimes(2);
      name.title = 'viewer9';
      click(9);
      click(24);
      expect(clicked).toHaveBeenCalledTimes(2);
      // Dropped, not only passed over.
      name.title = 'lumen_fox';
      click(9);
      expect(clicked).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(doc, 'caretRangeFromPoint');
      f.stop!();
    }
  });
  it.each(['timeout', 'ban', 'mention', 'reply', 'none'] as const)('opens the card when a click on a name is set to “%s” too', (action) => {
    document.body.innerHTML = `${LIST}<div data-a-target="chat-input" contenteditable="true"></div>`;
    document.documentElement.dataset.cyextvRole = 'mod';
    const settings = merge({ names: { click: { plain: action } } });
    const links = plainNameLinks();
    const clicks = nameClicks();
    for (const f of [links, clicks]) f.start!(fctx(settings));
    const first = say(links, 'hello', 'lena');
    const opened = vi.fn();
    first.querySelector('.chat-author__display-name')!.addEventListener('click', opened);
    const m = say(links, 'thanks lena', 'nora');
    const doc = document as Document & { caretRangeFromPoint?: unknown };
    doc.caretRangeFromPoint = () => {
      const r = document.createRange();
      r.setStart(m.querySelector('.text-fragment')!.firstChild!, 9);
      return r;
    };
    try {
      m.querySelector('.text-fragment')!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('');
      expect(document.querySelector('.cyextv-ban-ask')).toBeNull();
      // Your own click on the name itself does what you set.
      Reflect.deleteProperty(doc, 'caretRangeFromPoint');
      first.querySelector('.chat-author__display-name')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      expect(opened).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(doc, 'caretRangeFromPoint');
      delete document.documentElement.dataset.cyextvRole;
      for (const f of [links, clicks]) f.stop!();
    }
  });
});

describe('your colour for a name', () => {
  it('is kept with the notes, checked', () => {
    expect(readNotes({ 'twitch:nora': { nick: '', note: '', color: '#FF0000' } })).toEqual({ 'twitch:nora': { nick: '', note: '', color: '#ff0000' } });
    expect(readNotes({ 'twitch:nora': { nick: '', note: '', color: 'red' } })).toEqual({});
  });
  it('goes on their name in chat, and off again', async () => {
    document.body.innerHTML = LIST;
    const store = new NotesStore();
    const f = userColors(store);
    f.start!(fctx());
    const m = say(f, 'hi', 'nora');
    const name = m.querySelector<HTMLElement>('.chat-author__display-name')!;
    expect(name.hasAttribute('data-cyextv-ucolor')).toBe(false);
    await store.set('twitch', 'nora', { nick: '', note: '', color: '#00aa00' });
    expect(name.style.getPropertyValue('--cyextv-ucolor')).toBe('#00aa00');
    await store.set('twitch', 'nora', { nick: '', note: '', color: '' });
    expect(name.hasAttribute('data-cyextv-ucolor')).toBe(false);
    f.stop!();
  });
  it('can be picked on the user card next to the nickname', async () => {
    const store = new NotesStore();
    const card = buildNotes(document, 'twitch', 'nora', store);
    const input = card.querySelector<HTMLInputElement>('input[type="color"]')!;
    input.value = '#123456';
    input.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(store.get('twitch', 'nora')).toEqual({ nick: '', note: '', color: '#123456' });
    card.querySelector<HTMLButtonElement>('.cyextv-nc-clear')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.get('twitch', 'nora')).toBeNull();
  });
});

describe('settings shape', () => {
  it('merging the defaults gives them back key for key (the review and diff compare JSON)', () => {
    expect(JSON.stringify(merge(DEFAULTS))).toBe(JSON.stringify(DEFAULTS));
  });
});

// --- Hotkeys: Ctrl+H, picking lines ------------------------------------------------------------------

describe('hotkeys', () => {
  const key = (k: string, extra: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, bubbles: true, cancelable: true, ...extra }));

  it('Ctrl+H flips near-duplicates for the tab and says so', () => {
    document.body.innerHTML = LIST;
    const f = shortcuts();
    f.start!(fctx());
    key('h', { ctrlKey: true });
    expect(document.documentElement.hasAttribute(SIMILAR_FLIP)).toBe(true);
    expect(document.getElementById('cyextv-shortcut-note')!.textContent).toBe('Similar messages hidden');
    key('h', { ctrlKey: true });
    expect(document.documentElement.hasAttribute(SIMILAR_FLIP)).toBe(false);
    expect(document.getElementById('cyextv-shortcut-note')!.textContent).toBe('Similar messages shown');
    f.stop!();
  });

  it('Alt+Up picks the newest line, then older ones; chat holds still meanwhile', () => {
    document.body.innerHTML = LIST + '<div data-a-target="chat-input" contenteditable="true"></div>';
    const pause = chatPause();
    pause.start!(fctx());
    const f = lineSelect();
    f.start!(fctx());
    const a = say(f, 'first', 'a');
    const b = say(f, 'second', 'b');
    key('ArrowUp', { altKey: true });
    expect(b.hasAttribute('data-cyextv-selected')).toBe(true);
    key('ArrowUp', { altKey: true });
    expect(a.hasAttribute('data-cyextv-selected')).toBe(true);
    expect(b.hasAttribute('data-cyextv-selected')).toBe(false);
    key('ArrowDown', { altKey: true });
    key('ArrowDown', { altKey: true });
    expect(document.querySelector('[data-cyextv-selected]')).toBeNull();
    key('ArrowUp', { altKey: true });
    key('Escape');
    expect(document.querySelector('[data-cyextv-selected]')).toBeNull();
    f.stop!();
    pause.stop!();
  });

  it('R replies with the site’s own button, M mentions, C copies, P pins for mods only', async () => {
    document.body.innerHTML = LIST + '<div data-a-target="chat-input" contenteditable="true"></div>';
    const f = lineSelect();
    f.start!(fctx());
    const m = say(f, 'hello there', 'nora');
    m.insertAdjacentHTML('beforeend', '<button data-a-target="chat-reply-button"></button><button aria-label="Pin message"></button>');
    const reply = vi.fn();
    m.querySelector('[data-a-target="chat-reply-button"]')!.addEventListener('click', reply);
    key('ArrowUp', { altKey: true });
    key('r');
    expect(reply).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-cyextv-selected]')).toBeNull();
    key('ArrowUp', { altKey: true });
    key('m');
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toContain('@nora ');
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    (document.activeElement as HTMLElement | null)?.blur();
    key('ArrowUp', { altKey: true });
    key('c');
    expect(writeText).toHaveBeenCalledWith('hello there');
    const pin = vi.fn();
    m.querySelector('[aria-label="Pin message"]')!.addEventListener('click', pin);
    key('ArrowUp', { altKey: true });
    key('p');
    expect(pin).not.toHaveBeenCalled();
    document.documentElement.dataset.cyextvRole = 'mod';
    key('p');
    expect(pin).toHaveBeenCalledTimes(1);
    delete document.documentElement.dataset.cyextvRole;
    f.stop!();
  });

  it('leaves Alt+Up to another text field that has focus', () => {
    document.body.innerHTML = LIST + '<input id="other">';
    const f = lineSelect();
    f.start!(fctx());
    say(f, 'hi', 'nora');
    const other = document.getElementById('other') as HTMLInputElement;
    other.focus();
    key('ArrowUp', { altKey: true });
    expect(document.querySelector('[data-cyextv-selected]')).toBeNull();
    f.stop!();
  });
});

// --- Defaults moved to cyex deck's ---------------------------------------------------------------------

describe('defaults as cyex deck', () => {
  it('alternate lines, timestamps, name clicks, same chatter only, follower presets, history 500', () => {
    expect(DEFAULTS.chat.alternate).toBe(true);
    expect(DEFAULTS.chat.timestamps).toBe(true);
    expect(DEFAULTS.names.click).toEqual({ plain: 'card', ctrl: 'card', shift: 'card', middle: 'none' });
    expect(DEFAULTS.similar.sameUser).toBe(true);
    expect(DEFAULTS.mod.followerPresets).toEqual([0, 10, 30, 60, 1440, 10080, 43200, 129600]);
    expect(DEFAULTS.chat.pauseOnHover).toBe(true);
    expect(DEFAULTS.chat.pauseKey).toBe('alt');
    // Sounds and permission features stay off.
    expect(DEFAULTS.chat.mentionSound).toBe(false);
    expect(DEFAULTS.history.enabled).toBe(true);
    expect(DEFAULTS.notify).toEqual({ mentions: false, onlyUnfocused: true, live: false });
  });
  it('what someone changed stays: settings are kept as a diff from the defaults', () => {
    const before = { chat: { alternate: false, timestamps: false }, names: { click: { ctrl: 'mention', middle: 'card' } } };
    const s = merge(before);
    expect(s.chat.alternate).toBe(false);
    expect(s.chat.timestamps).toBe(false);
    expect(s.names.click).toEqual({ plain: 'card', ctrl: 'mention', shift: 'card', middle: 'card' });
  });
  it('ours replace the site’s own time on the lines we time, and give it back on stop', () => {
    document.body.innerHTML = LIST;
    const f = timestamps();
    f.start!(fctx());
    chatList().insertAdjacentHTML('beforeend', line('hi').replace('<span class="chat-line__username-container">', '<span class="chat-line__timestamp">9:05</span><span class="chat-line__username-container">'));
    const m = chatList().lastElementChild!;
    f.message!(m, { sender: null, login: 'nora', text: 'hi', at: clock });
    expect(m.querySelector('.cyextv-time')).not.toBeNull();
    expect(m.querySelector('.chat-line__timestamp')!.hasAttribute('data-cyextv-site-time')).toBe(true);
    // A line from before we started keeps the site's (we have no time for it).
    chatList().insertAdjacentHTML('beforeend', line('old').replace('<span class="chat-line__username-container">', '<span class="chat-line__timestamp">9:00</span><span class="chat-line__username-container">'));
    const old = chatList().lastElementChild!;
    f.message!(old, { sender: null, login: 'nora', text: 'old', at: 0 });
    expect(old.querySelector('.chat-line__timestamp')!.hasAttribute('data-cyextv-site-time')).toBe(false);
    f.stop!();
    expect(m.querySelector('.chat-line__timestamp')!.hasAttribute('data-cyextv-site-time')).toBe(false);
  });
  it('finds Kick’s own time at the start of a line', () => {
    document.body.innerHTML = '<div id="chatroom-messages"><div data-index="0"><div><span>02:06 AM</span><div><button title="nora">nora</button></div><span class="font-normal">hi</span></div></div></div>';
    const m = document.querySelector('[data-index]')!;
    expect(kick.siteTime!(m)!.textContent).toBe('02:06 AM');
    m.querySelector('span')!.textContent = 'not a time';
    expect(kick.siteTime!(m)).toBeNull();
  });
});

describe('Esc in the card’s note fields', () => {
  it('saves what was typed and lets the card’s own Esc handling see it', async () => {
    const store = new NotesStore();
    const card = buildNotes(document, 'twitch', 'nora', store);
    document.body.append(card);
    const seen = vi.fn();
    document.body.addEventListener('keydown', seen);
    const press = (el: Element, key: string, isComposing = false) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, isComposing }));
    for (const [selector, field] of [['textarea', 'note'], ['input[type="text"]', 'nick']] as const) {
      const el = card.querySelector<HTMLInputElement>(selector)!;
      el.value = `typed ${field}`;
      el.dispatchEvent(new Event('input'));
      press(el, 'a');
      press(el, 'Escape', true);
      expect(seen).not.toHaveBeenCalled();
      press(el, 'Escape');
      await new Promise((r) => setTimeout(r, 0));
      expect(seen).toHaveBeenCalledTimes(1);
      expect(store.get('twitch', 'nora')?.[field]).toBe(`typed ${field}`);
      seen.mockClear();
    }
    document.body.removeEventListener('keydown', seen);
    card.remove();
  });
});
