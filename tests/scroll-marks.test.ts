// @vitest-environment jsdom
// Scroll marks: the ticks sit inside the chat's own layout (so they move with it and stay under the
// site's cards), keep off the scrollbar, follow lines the site removes or un-highlights, and a jump
// sticks while chatPause holds chat. The ticks are one Tab stop, and the feature stays off on Kick.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { scrollMarks } from '../src/features/lines/marks';
import { chatPause } from '../src/features/scroll/pause';
import type { Feature, FeatureContext } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS } from '../src/settings';
import { kick } from '../src/sites/kick';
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

/** jsdom has no layout: offsetParent as a browser finds it (null under display: none). */
const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
function layoutOffsetParent(this: HTMLElement): Element | null {
  for (let n: HTMLElement | null = this; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return null;
  if (!this.isConnected) return null;
  for (let n = this.parentElement; n && n !== document.body; n = n.parentElement) if (!['', 'static'].includes(getComputedStyle(n).position)) return n;
  return document.body;
}

let panel: HTMLElement;
let box: HTMLElement;
let top = 500;
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: layoutOffsetParent });
  clock = 1_000_000;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  document.head.innerHTML = '';
  // Twitch: .chat-list--default > .scrollable-area (positioned) > .simplebar-scroll-content > list.
  document.body.innerHTML = `<div class="chat-list--default"><div class="panel" style="position:relative"><div class="simplebar-scroll-content" style="overflow-y:auto"><div class="wrap"><div data-test-selector="chat-scrollable-area__message-container">${line('one', 'ivy')}</div></div></div></div></div>`;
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
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
  vi.useRealTimers();
});

describe('scroll marks placement', () => {
  it('sit next to the scroller inside the chat, and go on stop', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    expect(host()!.parentElement).toBe(panel);
    expect(host()!.previousElementSibling).toBe(box);
    f.stop!();
    expect(host()).toBeNull();
  });

  it('leave a static parent as it is, and place against whatever the host’s containing block is', async () => {
    // Kick's frame also holds its own jump button, and chatPause sets its position while paused.
    panel.style.position = '';
    const outer = document.querySelector<HTMLElement>('.chat-list--default')!;
    outer.style.position = 'relative';
    outer.getBoundingClientRect = () => rect(80, 30, 340, 640);
    Object.defineProperty(outer, 'clientLeft', { configurable: true, get: () => 2 });
    Object.defineProperty(outer, 'clientTop', { configurable: true, get: () => 3 });
    Object.defineProperty(outer, 'scrollTop', { configurable: true, get: () => 7 });
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    expect(panel.style.position).toBe('');
    const h = host()!;
    // The scroller's top (70) and scrollbar (390) on the page, against the outer box's padding edge,
    // which is scrolled by 7.
    expect(h.style.top).toBe(`${70 - 30 - 3 + 7}px`);
    expect(parseFloat(h.style.left) + 10).toBe(390 - 80 - 2);
    // Nothing positioned above: the page's own box (the page not scrolled).
    outer.style.position = '';
    say([f], 'again @me', 'ivy', 'data-cyextv-hl="mention"');
    await settle();
    expect(h.style.top).toBe('70px');
    expect(parseFloat(h.style.left) + 10).toBe(390);
    f.stop!();
  });

  it('stay where they were while chat itself is hidden, and keep their ticks', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const h = host()!;
    const was = [h.style.left, h.style.top, h.style.height];
    // Hidden above: every box reads as zero, and there is no containing block to place against.
    document.querySelector<HTMLElement>('.chat-list--default')!.style.display = 'none';
    panel.getBoundingClientRect = box.getBoundingClientRect = () => rect(0, 0, 0, 0);
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 0 });
    Object.defineProperty(box, 'clientWidth', { configurable: true, get: () => 0 });
    say([f], 'again @me', 'ivy', 'data-cyextv-hl="mention"');
    await settle();
    expect([h.style.left, h.style.top, h.style.height]).toEqual(was);
    expect(ticks()).toHaveLength(2);
    f.stop!();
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

  it('leave Ctrl + wheel (zoom, a pinch) to the browser', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
    await settle();
    const e = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true, composed: true });
    ticks()[0]!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(top).toBe(500);
    f.stop!();
  });
});

describe('scroll marks and the keyboard', () => {
  const key = (el: Element, k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true });
    el.dispatchEvent(e);
    return e;
  };
  const focused = () => host()!.shadowRoot!.activeElement;

  it('are one Tab stop (the newest, then the last focused), walked with the arrows', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    const rows = ['a', 'b', 'c'].map((who) => say([f], 'hey @me', who, 'data-cyextv-hl="mention"'));
    // Top to bottom c, a, b on the track; c came in last.
    const tops: Record<string, number> = { c: 100, a: 300, b: 600 };
    for (const r of rows) r.getBoundingClientRect = () => rect(100, tops[r.dataset.aUser!]! + 70 - top, 300, 20);
    await settle();
    expect(host()!.getAttribute('role')).toBe('group');
    expect(host()!.getAttribute('aria-label')).toBe('Highlights in chat');
    const label = (t: Element | null | undefined) => t?.getAttribute('aria-label');
    expect(ticks().map(label)).toEqual(['Mention from c', 'Mention from a', 'Mention from b']);
    expect(ticks().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    ticks()[2]!.focus();
    expect(ticks().map((t) => t.tabIndex)).toEqual([-1, -1, 0]);
    expect(key(ticks()[2]!, 'ArrowUp').defaultPrevented).toBe(true);
    expect(label(focused())).toBe('Mention from a');
    key(focused()!, 'Home');
    expect(label(focused())).toBe('Mention from c');
    key(focused()!, 'ArrowUp');
    expect(label(focused())).toBe('Mention from c');
    key(focused()!, 'ArrowRight');
    expect(label(focused())).toBe('Mention from a');
    key(focused()!, 'End');
    expect(label(focused())).toBe('Mention from b');
    key(focused()!, 'ArrowLeft');
    key(focused()!, 'ArrowDown');
    key(focused()!, 'ArrowUp');
    expect(label(focused())).toBe('Mention from a');
    expect(ticks().map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    // A newer line doesn't take the stop from the one last focused.
    (focused() as HTMLElement).blur();
    say([f], 'hey @me', 'd', 'data-cyextv-hl="mention"');
    await settle();
    expect(ticks().filter((t) => t.tabIndex === 0).map(label)).toEqual(['Mention from a']);
    // Its line gone: back to the newest.
    rows[0]!.remove();
    await settle();
    expect(ticks().filter((t) => t.tabIndex === 0).map(label)).toEqual(['Mention from d']);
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

describe('scroll marks when the whole chat is remounted', () => {
  it('re-attach on the next line, even with nothing marked yet', async () => {
    const f = scrollMarks();
    f.start!(fctx());
    say([f], 'hello', 'ivy');
    await settle();
    expect(host()!.parentElement).toBe(panel);
    // The frame itself is swapped (no channel change): the observer on it never hears of it.
    const fresh = panel.cloneNode(true) as HTMLElement;
    fresh.querySelector('#cyextv-scroll-marks')?.remove();
    panel.replaceWith(fresh);
    say([f], 'hi', 'nora');
    await settle();
    expect(host()!.parentElement).toBe(fresh);
    // Watching the new list: a row marked there gets its tick without a message.
    (chatList().lastElementChild as HTMLElement).dataset.cyextvHl = 'word';
    await settle();
    expect(ticks()).toHaveLength(1);
    f.stop!();
  });
});

describe('scroll marks on Kick', () => {
  it('stay off: its list is virtualised, so far lines would have no tick', async () => {
    document.body.innerHTML = `<div id="channel-chatroom"><div data-chat-entries="true"><div id="chatroom-messages" style="overflow-y:auto"><div><div data-index="0" data-cyextv-hl="mention"><div>hey @me</div></div></div></div></div></div>`;
    const f = scrollMarks();
    f.start!({ ...fctx(), site: kick, channel: () => ({ platform: 'kick', id: '1', login: 'chan' }) });
    await settle();
    const row = document.querySelector<HTMLElement>('[data-index="0"]')!;
    f.message!(row, { sender: null, login: 'nora', text: 'hey @me', at: clock });
    await settle();
    expect(host()).toBeNull();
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
    // The pointer moves onto the tick (beside the scroller, still in Twitch's chat): still paused.
    ticks()[0]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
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

describe('scroll marks read positions after the frame is laid out', () => {
  // A read in a frame callback can run before chat's own drawing in that frame: on a long list the
  // browser then lays everything out twice. The read waits for the frame's layout instead.
  it('waits for the frame’s layout (a new ResizeObserver’s first report), then draws once', async () => {
    const observers: { cb: () => void; observed: Element[]; off: boolean }[] = [];
    vi.stubGlobal('ResizeObserver', class {
      o: { cb: () => void; observed: Element[]; off: boolean };
      constructor(cb: () => void) { this.o = { cb, observed: [], off: false }; observers.push(this.o); }
      observe(e: Element) { this.o.observed.push(e); }
      disconnect() { this.o.off = true; }
    });
    try {
      const f = scrollMarks();
      f.start!(fctx());
      await settle();
      say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
      const reads = vi.spyOn(box, 'getBoundingClientRect');
      await Promise.resolve();
      // Past the throttle's wait, short of the fallback.
      vi.advanceTimersByTime(300);
      // The frame came, but no layout report yet: nothing read, nothing drawn.
      expect(reads).not.toHaveBeenCalled();
      expect(ticks()).toHaveLength(0);
      const once = observers.find((o) => o.observed.includes(document.documentElement) && !o.off)!;
      expect(once).toBeDefined();
      once.cb();
      expect(reads).toHaveBeenCalled();
      expect(ticks()).toHaveLength(1);
      expect(once.off).toBe(true);
      // A second report (none should come) draws nothing more, and the fallback timer is gone.
      reads.mockClear();
      once.cb();
      vi.advanceTimersByTime(1000);
      expect(reads).not.toHaveBeenCalled();
      f.stop!();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws anyway when no layout report comes (a tab hidden meanwhile)', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    try {
      const f = scrollMarks();
      f.start!(fctx());
      say([f], 'hey @me', 'nora', 'data-cyextv-hl="mention"');
      await settle();
      expect(ticks()).toHaveLength(1);
      f.stop!();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
