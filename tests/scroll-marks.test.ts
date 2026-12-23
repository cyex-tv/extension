// @vitest-environment jsdom
// Scroll marks: the ticks sit inside the chat's own layout (so they move with it and stay under the
// site's cards), keep off the scrollbar, follow lines the site removes or un-highlights, and a jump
// sticks while chatPause holds chat.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { scrollMarks } from '../src/features/lines/marks';
import { chatPause } from '../src/features/scroll/pause';
import type { Feature, FeatureContext } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

let clock = 1_000_000;
const fctx = (): FeatureContext => ({ doc: document, site: twitch, settings: DEFAULTS, index: new EmoteIndex(DEFAULT_ORDER), now: () => clock, channel: () => ({ platform: 'twitch', id: '1', login: 'chan' }), others: () => [], local: null });
const line = (text: string, login: string, attrs = '') =>
  `<div data-a-target="chat-line-message" data-a-user="${login}" ${attrs}><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}">${login}</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const chatList = () => document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!;
function say(fs: Feature[], text: string, login = 'nora', attrs = ''): HTMLElement {
  chatList().insertAdjacentHTML('beforeend', line(text, login, attrs));
  const m = chatList().lastElementChild as HTMLElement;
  for (const f of fs) f.message?.(m, { sender: null, login, text, at: clock });
  return m;
}
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const host = () => document.getElementById('cyextv-scroll-marks');
const ticks = () => [...(host()?.shadowRoot?.querySelectorAll<HTMLButtonElement>('.tick') ?? [])];
/** Mutation records, then the throttle's timer and frame. */
const settle = async () => {
  await Promise.resolve();
  vi.advanceTimersByTime(1000);
};

let panel: HTMLElement;
let box: HTMLElement;
let top = 500;
beforeEach(() => {
  clock = 1_000_000;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  document.head.innerHTML = '';
  document.body.innerHTML = `<div class="panel"><div class="simplebar-scroll-content" style="overflow-y:auto"><div class="wrap"><div data-test-selector="chat-scrollable-area__message-container">${line('one', 'ivy')}</div></div></div></div>`;
  panel = document.querySelector('.panel')!;
  box = document.querySelector('.simplebar-scroll-content')!;
  top = 500;
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 500 });
  Object.defineProperty(box, 'clientWidth', { configurable: true, get: () => 290 });
  Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => void (top = Math.min(500, Math.max(0, v))) });
  panel.getBoundingClientRect = () => rect(100, 50, 300, 600);
  box.getBoundingClientRect = () => rect(100, 70, 300, 500);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('scroll marks placement', () => {
  it('sit next to the scroller inside the chat, make a static parent a containing block, and undo it all on stop', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    expect(host()!.parentElement).toBe(panel);
    expect(host()!.previousElementSibling).toBe(box);
    expect(panel.style.position).toBe('relative');
    f.stop!();
    expect(host()).toBeNull();
    expect(panel.style.position).toBe('');
  });

  it('end where the scrollbar starts, so they never cover it', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const h = host()!;
    // The scroller starts 20px into the panel; its 10px scrollbar starts at 290.
    expect(h.style.top).toBe('20px');
    expect(h.style.height).toBe('500px');
    const right = parseFloat(h.style.left) + 10;
    expect(right).toBe(290);
    f.stop!();
  });

  it('end at Twitch’s own scroll track when the site draws one beside the scroller', async () => {
    const track = document.createElement('div');
    track.className = 'simplebar-track vertical';
    panel.append(track);
    Object.defineProperty(track, 'offsetParent', { configurable: true, get: () => panel });
    track.getBoundingClientRect = () => rect(385, 70, 15, 500);
    // The native bar is hidden: the scroller's inner width runs to its edge.
    Object.defineProperty(box, 'clientWidth', { configurable: true, get: () => 300 });
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    expect(parseFloat(host()!.style.left) + 10).toBe(285);
    f.stop!();
  });

  it('stack just above the list, under the site’s cards and menus', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const css = host()!.shadowRoot!.querySelector('style')!.textContent!;
    const z = Number(/z-index:\s*(\d+)/.exec(css)?.[1]);
    expect(z).toBeGreaterThan(0);
    expect(z).toBeLessThan(10);
    f.stop!();
  });

  it('hand a wheel over a tick to the chat', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const e = new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true, composed: true });
    ticks()[0]!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(top).toBe(380);
    f.stop!();
  });
});

describe('scroll marks follow the list', () => {
  it('drop a tick when its line is removed or un-highlighted, without a new message', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    const a = say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    const b = say([f], 'gg', 'ivy', 'data-cyextv-hl="word"');
    await settle();
    expect(ticks()).toHaveLength(2);
    a.remove();
    await settle();
    expect(ticks()).toHaveLength(1);
    expect(ticks()[0]!.getAttribute('aria-label')).toBe('Highlight from ivy');
    b.removeAttribute('data-cyextv-hl');
    await settle();
    expect(ticks()).toHaveLength(0);
    expect(host()!.style.display).toBe('none');
    f.stop!();
  });
});

describe('scroll marks pick up rows marked later', () => {
  it('give a notice row a tick when it gains the mark after it came in, once', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hello', 'ivy');
    await settle();
    // The site's notice row: never passed to `message`, named a frame later by noticeHighlights.
    chatList().insertAdjacentHTML('beforeend', '<div class="user-notice-line">Announcement: be nice</div>');
    const row = chatList().lastElementChild as HTMLElement;
    await settle();
    expect(ticks()).toHaveLength(0);
    row.dataset.cyextvHl = 'announcement';
    row.style.setProperty('--cyextv-hl', '#ff8800');
    await settle();
    expect(ticks()).toHaveLength(1);
    expect(ticks()[0]!.getAttribute('aria-label')).toBe('Announcement');
    expect(ticks()[0]!.style.getPropertyValue('--c')).toBe('#ff8800');
    // Set again (a restyle): still one tick.
    row.dataset.cyextvHl = 'announcement';
    await settle();
    expect(ticks()).toHaveLength(1);
    f.stop!();
  });
});

describe('scroll marks on a chat that already has highlights', () => {
  it('give rows marked before they started a tick, with no new line', async () => {
    chatList().insertAdjacentHTML('beforeend', '<div class="user-notice-line" data-cyextv-hl="sub">Sub: ivy</div>');
    const f = scrollMarks();
    f.start!(fctx());
    await settle();
    expect(ticks()).toHaveLength(1);
    expect(ticks()[0]!.getAttribute('aria-label')).toBe('Sub');
    f.stop!();
  });
});

describe('scroll marks when the site swaps its list', () => {
  it('drop the old list’s ticks without a new message, and watch the new list', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    expect(ticks()).toHaveLength(1);
    const fresh = document.createElement('div');
    fresh.setAttribute('data-test-selector', 'chat-scrollable-area__message-container');
    chatList().replaceWith(fresh);
    await settle();
    expect(ticks()).toHaveLength(0);
    expect(host()!.style.display).toBe('none');
    // Re-attached: a row marked in the new list gets its tick, still without a message.
    fresh.insertAdjacentHTML('beforeend', '<div>Sub</div>');
    (fresh.lastElementChild as HTMLElement).dataset.cyextvHl = 'sub';
    await settle();
    expect(ticks()).toHaveLength(1);
    f.stop!();
  });
});

describe('scroll marks keep their line', () => {
  it('a tick never moves to another line when the cap rolls', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    const lines: HTMLElement[] = [];
    for (let i = 0; i < 60; i++) lines.push(say([f], 'hey @me', `u${i}`, 'data-cyextv-hl="mention"'));
    await settle();
    expect(ticks()).toHaveLength(60);
    const t = ticks().find((x) => x.getAttribute('aria-label') === 'Mention from u30')!;
    t.focus();
    say([f], 'hey @me', 'late', 'data-cyextv-hl="mention"');
    await settle();
    expect(ticks()).toHaveLength(60);
    expect(t.isConnected).toBe(true);
    expect(host()!.shadowRoot!.activeElement).toBe(t);
    expect(t.getAttribute('aria-label')).toBe('Mention from u30');
    lines[30]!.scrollIntoView = vi.fn();
    t.click();
    expect(lines[30]!.scrollIntoView).toHaveBeenCalled();
    // The oldest line's tick went, and the newest got its own, last.
    expect(ticks().some((x) => x.getAttribute('aria-label') === 'Mention from u0')).toBe(false);
    expect(ticks().at(-1)!.getAttribute('aria-label')).toBe('Mention from late');
    f.stop!();
  });
});

describe('scroll marks jump without chatPause', () => {
  it('land at once and say it was the user’s scroll, so the site’s next snap keeps it', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    const m = say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const seen: string[] = [];
    box.addEventListener('wheel', () => seen.push('wheel'));
    box.addEventListener('scroll', () => seen.push('scroll'));
    m.scrollIntoView = vi.fn(() => void seen.push('jump'));
    ticks()[0]!.click();
    expect(m.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    expect(seen).toEqual(['wheel', 'jump', 'scroll']);
    f.stop!();
  });
});

describe('scroll marks while chat is paused', () => {
  it('a jump sticks while chatPause holds the view', async () => {
    const pause = chatPause();
    const marks = scrollMarks();
    pause.start!(fctx());
    marks.start!(fctx());
    const fs = [pause, marks];
    chatList().firstElementChild!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    const m = say(fs, 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    // The browser would centre the line: here it sits at 100.
    m.scrollIntoView = vi.fn(() => void (box.scrollTop = 100));
    await settle();
    expect(top).toBe(500);
    ticks()[0]!.click();
    expect(top).toBe(100);
    // The browser's own scroll event, then a line that comes in: the view stays at the jump.
    box.dispatchEvent(new Event('scroll'));
    expect(top).toBe(100);
    say(fs, 'more', 'ivy');
    await Promise.resolve();
    await Promise.resolve();
    expect(top).toBe(100);
    // Long after the jump, a scroll by the site is pinned back to it, not to the old place.
    vi.advanceTimersByTime(1000);
    clock += 1000;
    top = 500;
    box.dispatchEvent(new Event('scroll'));
    expect(top).toBe(100);
    // At once: a smooth scroll would outlast the time pause counts it as the user's.
    expect(m.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    marks.stop!();
    pause.stop!();
  });
});
