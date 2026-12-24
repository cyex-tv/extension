import { readSiteTime } from '../src/features/looks/timestamps';
// @vitest-environment jsdom
// Kick's chat look: pause on hover with Kick's absolutely placed rows, its jump button, the chat
// layout, corners and accent, 7TV badges and presence, highlights and mentions, the pin, and the
// lighter observers. Fixtures are Kick's markup as captured live (tests/site-fixtures.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, later } from '../src/content/app';
import { EmoteIndex } from '../src/chat/index';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS, type Settings, compact, merge } from '../src/settings';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { kickCss } from '../src/sites/kick-appearance';
import { AFTER_MS, PILL_ARM_MS, USER_SCROLL_MS, chatMoved, chatPause, firstBelow, topIn } from '../src/features/scroll/pause';
import { chatLayout } from '../src/features/scroll/chat-layout';
import { highlights } from '../src/features/highlights/highlights';
import { mentionStyle } from '../src/features/lines/messages';
import { KICK_PIN, modCss } from '../src/features/moderation/style';
import { pinFromMenu } from '../src/features/moderation/pin';
import { SevenPresence } from '../src/live/presence';
import { BUTTON_ID, RECHECK_MS, startMenuButton } from '../src/menu/button';
import { accentOn } from '../src/sites/accent';
import { HYDRATED_EVENT } from '../src/sites/hydrated';
import { contrast, parseColor } from '../src/features/looks/readable';
import { KICK_LIVE, KICK_PAUSED, KICK_TOP_BAR, KICK_USERCARD, kickLiveList } from './site-fixtures';

const withS = (over: Record<string, unknown>): Settings => merge({ ...compact(DEFAULTS), ...JSON.parse(JSON.stringify(over)) });
let clock = 1_000_000;
function fctx(settings: Settings = DEFAULTS, site: Site = kick): FeatureContext {
  return { doc: document, site, settings, index: new EmoteIndex(DEFAULT_ORDER), now: () => clock, channel: () => ({ platform: 'kick', id: '1', login: 'chan' }), others: () => [], local: null };
}
const info = (login: string, text: string, over: Partial<MessageInfo> = {}): MessageInfo => ({ sender: null, login, text, at: clock, ...over });

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  for (const a of ['data-cyextv-paused', 'data-cyextv-corners', 'data-cyextv-self', 'data-cyextv-channel']) document.documentElement.removeAttribute(a);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// Kick's rows: `top: 0` plus `translateY(N)`, 30px tall, so `offsetTop` is 0 for every one.
function kickGeometry(box: HTMLElement, state: { top: number }) {
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 300 });
  Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => state.top, set: (v: number) => void (state.top = Math.min(700, Math.max(0, v))) });
  const reads = { rows: 0 };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === box) return DOMRect.fromRect({ x: 0, y: 100, width: 340, height: 300 });
    const y = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec((this as HTMLElement).getAttribute('style') ?? '');
    if (y) {
      reads.rows++;
      return DOMRect.fromRect({ x: 0, y: 100 + Number(y[1]) - state.top, width: 340, height: 30 });
    }
    return DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 });
  });
  return reads;
}

const rowsHtml = (n: number) => Array.from({ length: n }, (_, i) =>
  `<div data-index="${i}" class="absolute inset-x-0 top-0" style="transform: translateY(${i * 30}px);"><div class="group/message"><div class="rounded-lg"><div class="inline-flex"><div class="inline-flex"><button title="viewer${i}">viewer${i}</button></div><span aria-hidden="true">:&nbsp;</span></div><span>line ${i}</span></div></div></div>`).join('');

describe('pause on hover on Kick', () => {
  let box: HTMLElement;
  const state = { top: 700 };
  let reads: { rows: number };
  const jump = '<button data-scope="button" data-part="root" class="next:bg-brand-bg-default"><span data-part="label">3 new messages ↓</span></button>';
  beforeEach(() => {
    document.body.innerHTML = `<div id="channel-chatroom" data-is-resizing="false"><div data-chat-entries="true"><div id="chatroom-messages" class="relative h-full w-full overflow-y-auto contain-strict"><div>${rowsHtml(30)}</div></div>${jump}</div></div>`;
    box = document.getElementById('chatroom-messages')!;
    state.top = 700;
    reads = kickGeometry(box, state);
  });
  const site: Site = { ...kick, chatScroller: (d) => d.getElementById('chatroom-messages') };
  const over = (t: Element) => t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

  it('reads positions from the rows’ boxes, not offsetTop', () => {
    const row = box.querySelector<HTMLElement>('[data-index="25"]')!;
    expect(row.offsetTop).toBe(0);
    expect(topIn(row, box)).toBe(750);
    const lines = kick.messages(document);
    reads.rows = 0;
    expect(firstBelow(lines, box, 700)).toBe(box.querySelector('[data-index="23"]'));
    // A binary search: a handful of reads for 30 rows.
    expect(reads.rows).toBeLessThanOrEqual(6);
  });

  it('pins the view by the top row even though every row has offsetTop 0, and follows it when rows move', () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    // Kick trims two rows above and moves the rest up by 60px; its list jumps to the bottom.
    for (const r of box.querySelectorAll<HTMLElement>('[data-index]')) {
      const y = Number(/translateY\((\d+)px\)/.exec(r.getAttribute('style')!)![1]);
      r.setAttribute('style', `transform: translateY(${y - 60}px);`);
    }
    state.top = 700;
    box.dispatchEvent(new Event('scroll'));
    // The same row (index 23) is still at the top: 700 - 60.
    expect(state.top).toBe(640);
    f.stop!();
  });

  it('asks Kick to hold chat itself, so it neither scrolls nor draws its rows anew, and lets it go after', () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    const turns: number[] = [];
    box.addEventListener('wheel', (e) => turns.push(e.deltaY));
    over(box.querySelector('[data-index="28"]')!);
    expect(turns).toEqual([-1]);
    // Kick follows live chat all the same (too short to hold a moment ago): put back, and asked again.
    state.top = 760;
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(700);
    expect(turns).toEqual([-1, -1]);
    over(document.body);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    expect(turns).toEqual([-1, -1, 1]);
    f.stop!();
  });

  /** The user scrolls to `top`: a turn of the wheel (or none, for the scroll bar) and the scroll it makes. */
  const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)));
  const scrollTo = async (top: number, wheel = true) => {
    if (wheel) box.dispatchEvent(new WheelEvent('wheel'));
    state.top = top;
    box.dispatchEvent(new Event('scroll'));
    await frame();
  };

  it('goes back to live chat after a look further up that ended at the bottom again', async () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    await scrollTo(500);
    await scrollTo(700);
    clock += USER_SCROLL_MS + 1;
    // More lines came in meanwhile: the held view isn't at the bottom any more.
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1200 });
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => state.top, set: (v: number) => void (state.top = Math.min(900, Math.max(0, v))) });
    over(document.body);
    expect(state.top).toBe(900);
    f.stop!();
  });

  it('keeps Kick’s own button away for the moment it takes to leave after a pause, and only then', () => {
    vi.useFakeTimers();
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    box.parentElement!.insertAdjacentHTML('beforeend', KICK_PAUSED);
    const native = document.querySelector<HTMLButtonElement>('.col-start-1 > button')!;
    over(box.querySelector('[data-index="28"]')!);
    expect(getComputedStyle(native).display).toBe('none');
    over(document.body);
    expect(document.querySelector('.cyextv-paused')).toBeNull();
    expect(getComputedStyle(native).display).toBe('none');
    vi.advanceTimersByTime(AFTER_MS);
    expect(getComputedStyle(native).display).not.toBe('none');
    f.stop!();
  });

  it('stays where you scrolled to when you leave from further up', async () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    await scrollTo(500);
    over(document.body);
    expect(state.top).toBe(500);
    f.stop!();
  });

  it('lets the scroll bar be dragged for as long as it takes', async () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    box.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, buttons: 1 }));
    clock += USER_SCROLL_MS + 1;
    await scrollTo(400, false);
    expect(state.top).toBe(400);
    // Let go: the site's own scrolling is put back again.
    document.body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 0 }));
    state.top = 700;
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(400);
    f.stop!();
  });

  it('holds a line further up that was scrolled to for you', () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    state.top = 300;
    chatMoved();
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(300);
    f.stop!();
  });

  it('does not pause again for lines moving under a pointer that rests', () => {
    vi.useFakeTimers();
    const f = chatPause();
    f.start!(fctx(withS({ chat: { pauseStill: 2 } }), site));
    const row = box.querySelector('[data-index="28"]')!;
    const at = (x: number) => row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: x, clientY: 200 }));
    const paused = () => document.documentElement.hasAttribute('data-cyextv-paused');
    at(50);
    vi.advanceTimersByTime(1500);
    at(50);
    vi.advanceTimersByTime(600);
    expect(paused()).toBe(false);
    clock += 1000;
    at(50);
    expect(paused()).toBe(false);
    at(51);
    expect(paused()).toBe(true);
    f.stop!();
  });

  it('follows the held line when Kick draws every row anew', () => {
    const rows = () => [...box.querySelectorAll<HTMLElement>('[data-index]')];
    rows().forEach((r, i) => r.setAttribute('data-cyextv-sent', `1798092660000 id-${i}`));
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(rows()[28]!);
    // The first message is trimmed, the rest move up one place, all as new elements.
    const list = rows()[0]!.parentElement!;
    list.innerHTML = rowsHtml(30);
    rows().forEach((r, i) => r.setAttribute('data-cyextv-sent', `1798092660000 id-${i + 1}`));
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(670);
    f.stop!();
  });

  /** Rows with Kick's IDs; `remove` takes some out, as a ban does, and moves the rest up. */
  const tagged = () => {
    const rows = () => [...box.querySelectorAll<HTMLElement>('[data-index]')];
    rows().forEach((r, i) => r.setAttribute('data-cyextv-sent', `1798092660000 id-${i}`));
    return {
      rows,
      remove(...which: number[]) {
        for (const i of which) box.querySelector(`[data-cyextv-sent$=" id-${i}"]`)!.remove();
        rows().forEach((r, i) => r.setAttribute('style', `transform: translateY(${i * 30}px);`));
      },
    };
  };

  it('holds the next line where it was when the held one is removed with others', () => {
    const { rows, remove } = tagged();
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(rows()[28]!);
    // A ban takes the held line (23), the one after it and three further up; line 25 was at 50px.
    remove(3, 7, 9, 23, 24);
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(550);
    // And that one is held from here on.
    remove(4);
    box.dispatchEvent(new Event('scroll'));
    expect(state.top).toBe(520);
    f.stop!();
  });

  it('puts the view back as soon as the list’s height changes, not at the next message', () => {
    const watched: { fn: () => void; on: Element[] }[] = [];
    vi.stubGlobal('ResizeObserver', class {
      private own = { fn: () => {}, on: [] as Element[] };
      constructor(fn: () => void) { this.own.fn = fn; watched.push(this.own); }
      observe(el: Element) { this.own.on.push(el); }
      disconnect() { this.own.on = []; }
    });
    const { rows, remove } = tagged();
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(rows()[28]!);
    const own = watched.find((w) => w.on.includes(rows()[0]!.parentElement!))!;
    remove(3);
    own.fn();
    expect(state.top).toBe(670);
    over(document.body);
    expect(own.on).toEqual([]);
    f.stop!();
    vi.unstubAllGlobals();
  });

  it('looks the top row up once a frame while you scroll, not on every scroll event', async () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    const lookups = vi.spyOn(site, 'messages');
    box.dispatchEvent(new WheelEvent('wheel'));
    for (let i = 0; i < 10; i++) {
      state.top = 600 - i * 10;
      box.dispatchEvent(new Event('scroll'));
    }
    expect(lookups).not.toHaveBeenCalled();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(lookups).toHaveBeenCalledTimes(1);
    f.stop!();
  });

  it('puts one pill in the entries block, hides Kick’s jump button meanwhile, and presses it on resume', async () => {
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    const native = document.querySelector<HTMLButtonElement>('button[data-part="root"]')!;
    const pressed = vi.fn();
    native.addEventListener('click', pressed);
    over(box.querySelector('[data-index="28"]')!);
    const pill = document.querySelector('[data-chat-entries] > .cyextv-paused')!;
    expect(pill).not.toBeNull();
    expect(native.hasAttribute('data-cx-scroll-notice')).toBe(true);
    // Just shown: a click on its way to the last line goes through to it.
    expect(pill.querySelector('button')!.style.pointerEvents).toBe('none');
    const css = document.getElementById('cyextv-pause')!.textContent!;
    expect(css).toContain('[data-cx-scroll-notice]');
    expect(css).toContain('[data-chat-entries] > .cyextv-paused');
    await new Promise((r) => setTimeout(r, PILL_ARM_MS + 20));
    expect(pill.querySelector('button')!.style.pointerEvents).toBe('');
    // Hovering our pill (outside the scroller) keeps chat paused.
    over(pill.querySelector('button')!);
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(true);
    pill.querySelector('button')!.click();
    expect(document.documentElement.hasAttribute('data-cyextv-paused')).toBe(false);
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(state.top).toBe(700);
    f.stop!();
    expect(native.hasAttribute('data-cx-scroll-notice')).toBe(false);
  });

  it('hides and presses the button Kick shows while its chat is held, even one drawn a moment ago', () => {
    document.querySelector('button[data-part="root"]')!.remove();
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    box.parentElement!.insertAdjacentHTML('beforeend', KICK_PAUSED);
    const native = document.querySelector<HTMLButtonElement>('.col-start-1 > button')!;
    expect(getComputedStyle(native).display).toBe('none');
    const pressed = vi.fn();
    native.addEventListener('click', pressed);
    document.querySelector<HTMLButtonElement>('.cyextv-paused button')!.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    f.stop!();
  });

  it('leaves Kick buttons that aren’t its jump button alone', () => {
    box.parentElement!.insertAdjacentHTML('beforeend', '<button data-part="root"><span data-part="label">Send</span></button>');
    const f = chatPause();
    f.start!(fctx(DEFAULTS, site));
    over(box.querySelector('[data-index="28"]')!);
    expect(document.querySelectorAll('[data-cx-scroll-notice]')).toHaveLength(1);
    f.stop!();
  });
});

describe('chat layout on Kick', () => {
  it('draws no grip of ours (Kick resizes chat itself) and keeps the live edge when the list shrinks', () => {
    let callback: () => void = () => {};
    const observed: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { callback = cb; } observe(e: Element) { observed.push(e); } disconnect() {} });
    document.body.innerHTML = kickLiveList();
    const box = document.getElementById('chatroom-messages')!;
    const state = { top: 700 };
    let height = 300;
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => height });
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => state.top, set: (v: number) => void (state.top = Math.min(1000 - height, v)) });
    const site: Site = { ...kick, chatScroller: (d) => d.getElementById('chatroom-messages') };
    const f = chatLayout();
    f.start!(fctx(DEFAULTS, site));
    expect(document.querySelector('.cyextv-chat-grip')).toBeNull();
    expect(observed).toEqual([box]);
    // The observer reports the size it starts from; nothing asks the page for it before.
    callback();
    // The composer grows a line: the list is 20px shorter, and still shows the newest line.
    height = 280;
    callback();
    expect(state.top).toBe(720);
    // While Kick's own width drag runs, it is left to Kick.
    document.getElementById('channel-chatroom')!.setAttribute('data-is-resizing', 'true');
    state.top = 720;
    height = 260;
    callback();
    expect(state.top).toBe(720);
    f.stop!();
    expect([...document.querySelectorAll('style')].some((s) => s.textContent?.includes('#chatroom-messages'))).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('corners and accent on Kick', () => {
  it('leaves Kick’s own look alone by default', () => {
    expect(kickCss(merge({}))).toBe('');
  });

  it('gives Sharp 3px corners all over Kick, through its own sizes, never to dots and switches', () => {
    const css = kickCss(merge({ corners: 'sharp' }));
    for (const size of ['--edge-radius-md', '--radius-lg', '--radius-xl', '--channel-card-radius']) expect(css).toContain(`${size}: 3px !important`);
    expect(css).not.toContain('--edge-radius-full');
    document.body.innerHTML = '<i id="card" class="rounded-[18px]"></i><i id="player" class="next:lg:rounded-[18px]"></i><i id="avatar" data-slot="avatar"></i><img id="face" class="rounded-full"><button id="heart" class="rounded-full"></button><button id="switch" role="switch" class="rounded-full"></button><i id="dot" class="h-2 w-2 rounded-full"></i><div data-theatre="true"><i id="theatre" class="next:lg:rounded-[18px]"></i></div>';
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    const square = [...document.body.querySelectorAll('[id]')].filter((e) => getComputedStyle(e).borderRadius === '3px').map((e) => e.id);
    expect(square).toEqual(['card', 'player', 'avatar', 'face', 'heart']);
  });

  it('puts the accent in place of Kick’s green everywhere, readable, and only a real colour', () => {
    const css = kickCss(merge({ twitchAccent: true, twitchColor: '#abcdef' }));
    expect(css).toContain('forced-colors: none');
    expect(css).toContain('--edge-color-kick-voltGreen-150: #abcdef !important');
    expect(css).toContain('--edge-color-brand-bg-default: #abcdef !important; --edge-color-brand-fg-default: #000 !important');
    expect(css).toContain('--edge-color-surface-fg-brand: #abcdef !important');
    // A dark accent: lifted until its buttons show on the page, white on them, lighter still as text.
    const dark = kickCss(merge({ twitchAccent: true, twitchColor: '#131313' }));
    expect(dark).toContain('--edge-color-brand-fg-default: #fff');
    const lifted = accentOn('#131313', [24, 27, 31])!;
    expect(contrast(parseColor(lifted.fill)!, [24, 27, 31])).toBeGreaterThanOrEqual(2);
    expect(contrast(parseColor(lifted.text)!, [24, 27, 31])).toBeGreaterThanOrEqual(4.5);
    expect(dark).toContain(`--edge-color-brand-bg-default: ${lifted.fill} !important`);
    expect(dark).toContain(`--edge-color-surface-fg-brand: ${lifted.text} !important`);
    expect(kickCss({ ...merge({}), twitchAccent: true, twitchColor: '#123456;}body{display:none' })).not.toContain('body{');
    // "Round chat buttons": pills in Rounded, squares in Sharp; our icon buttons beside them too.
    expect(kickCss(merge({ twitchCorners: true }))).toContain('--cx-r-i: 999px');
    expect(kickCss(merge({ twitchCorners: true }))).toContain('999px');
    expect(kickCss(merge({ twitchCorners: true, corners: 'sharp' }))).not.toContain('999px');
  });

  it('adds no rule that every element or new chat row has to be tried against', () => {
    const css = kickCss(merge({ corners: 'sharp', twitchAccent: true, twitchColor: '#abcdef', twitchCorners: true }));
    expect(css).not.toContain(':has(');
    expect(css).not.toContain('[class*=');
  });

  it('applies through the app once the channel is known, follows changes and goes on stop or a disabled channel', async () => {
    let ch = { platform: 'kick' as const, id: '1', login: 'one' };
    const settings = merge({ disabledChannels: ['kick:two'], corners: 'sharp' });
    const app = new App({ site: { ...kick, channel: async () => ch }, settings, fetch: async () => null, sockets: null });
    const styled = () => [...document.querySelectorAll('style')].some((s) => s.textContent?.includes('--edge-radius-md: 3px'));
    expect(styled()).toBe(false);
    await app.syncChannel();
    expect(styled()).toBe(true);
    expect(app.updateAppearance({ ...settings, corners: 'rounded' })).toBe(true);
    expect(styled()).toBe(false);
    app.updateAppearance(settings);
    ch = { ...ch, id: '2', login: 'two' };
    await app.syncChannel();
    expect(styled()).toBe(false);
    ch = { ...ch, id: '3', login: 'three' };
    await app.syncChannel();
    expect(styled()).toBe(true);
    app.stop();
    expect(styled()).toBe(false);
  });
});

describe('7TV on Kick', () => {
  it('keeps 7TV badges on Kick (cyex.tv and 7TV are keyed by Kick user IDs), not the Twitch-only sets', () => {
    const app = new App({ site: kick, settings: DEFAULTS, fetch: async () => null, sockets: null });
    expect(app.badgeProviders()).toEqual(['cyextv', '7tv']);
  });

  it('announces presence in a Kick room as KICK, from Kick’s own send button', async () => {
    const fetch = vi.fn(async (_url: string, _init?: unknown) => ({ id: '123', username: 'Tester', user: { id: '1234567890' } }));
    const listen = vi.spyOn(document, 'addEventListener');
    const presence = new SevenPresence(document, '987', fetch, () => 'tester', () => clock, 'kick');
    const click = listen.mock.calls.find(([type]) => type === 'click')![1] as EventListener;
    const send = document.createElement('button');
    send.id = 'send-message-button';
    click({ isTrusted: true, target: send } as unknown as Event);
    presence.message('tester', '123', clock);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(fetch).toHaveBeenCalledWith('https://7tv.io/v3/users/kick/123');
    expect(fetch).toHaveBeenLastCalledWith('https://7tv.io/v3/users/1234567890/presences', { method: 'POST', body: { kind: 1, data: { platform: 'KICK', id: '987' } } });
    presence.stop();
  });
});

describe('badges in Kick’s badge row', () => {
  const badges = (app: App) => (app as unknown as { badgesOf: (id: string) => unknown[] });
  const pic = { id: 'b', title: 'Badge', urls: ['https://x/1', 'https://x/2', 'https://x/3'] as const };

  it('go at the end of Kick’s own row, right before the name', () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.badged, KICK_LIVE.plain]);
    const app = new App({ site: kick, settings: DEFAULTS, fetch: async () => null, sockets: null });
    badges(app).badgesOf = () => [pic];
    const [badged, plain] = kick.messages(document);
    badged!.setAttribute('data-cyextv-uid', '11');
    plain!.setAttribute('data-cyextv-uid', '12');
    app.process(badged!);
    app.process(plain!);
    const ours = badged!.querySelector('.cyextv-badges')!;
    expect(ours.parentElement!.matches('div.self-center.pr-1')).toBe(true);
    expect(ours.nextElementSibling).toBeNull();
    expect(ours.parentElement!.nextElementSibling!.matches('button[title]')).toBe(true);
    // No Kick badges: the row the adapter made holds ours, still just before the name.
    const made = plain!.querySelector('.cyextv-badges')!;
    expect(made.parentElement!.getAttribute('data-cyextv')).toBe('badge-slot');
    expect(made.parentElement!.nextElementSibling!.matches('button[title]')).toBe(true);
    app.stop();
  });

  it('are spaced like Kick’s (4px gap, 4px before the name)', () => {
    const app = new App({ site: kick, settings: DEFAULTS, fetch: async () => null, sockets: null });
    app.start();
    const css = document.getElementById('cyextv-styles')!.textContent!;
    expect(css).toContain('#chatroom-messages .cyextv-badges{display:inline-flex;align-items:center;align-self:center;gap:4px}');
    expect(css).toContain('[data-cyextv="badge-slot"]>.cyextv-badges{margin-inline-end:4px}');
    app.stop();
  });
});

describe('the app on Kick’s chat', () => {
  const flush = async () => {
    // The app's own frames, queued after its work, so this can't end before the app has drawn.
    for (let i = 0; i < 3; i++) await new Promise<void>((r) => later(document, r));
  };

  it('makes no badge row on a Kick line unless there is a badge of ours for it, and removes made rows on stop', async () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain]);
    const app = new App({ site: kick, settings: DEFAULTS, features: [], fetch: async () => null, sockets: null });
    app.start();
    await flush();
    expect(document.querySelector('[data-cyextv="badge-slot"]')).toBeNull();
    // Asking without making (the health check) adds nothing.
    expect(kick.badgeSlot(document.querySelector('[data-index]')!, false)).not.toBeNull();
    expect(document.querySelector('[data-cyextv="badge-slot"]')).toBeNull();
    kick.badgeSlot(document.querySelector('[data-index]')!);
    expect(document.querySelector('[data-cyextv="badge-slot"]')).not.toBeNull();
    app.stop();
    expect(document.querySelector('[data-cyextv="badge-slot"]')).toBeNull();
  });

  it('gives features an old Kick row drawn again on scrolling back as backlog, and a new one its time', async () => {
    const row = (i: number) => KICK_LIVE.plain.replace(/data-index="\d+"/, `data-index="${i}"`);
    document.body.innerHTML = kickLiveList([row(5), row(6)]);
    // The minute printed on the rows: a new one was sent just now.
    const sent = readSiteTime(/\d{1,2}:\d{2} [AP]M/.exec(KICK_LIVE.plain)![0], new Date())!.at.getTime();
    const times: number[] = [];
    const spy: Feature = { id: 'at-spy', enabled: () => true, message: (_m, i) => void times.push(i.at) };
    const app = new App({ site: kick, settings: DEFAULTS, features: [spy], fetch: async () => null, sockets: null, now: () => sent });
    app.start();
    // Each row's draw is waited for, not a fixed number of ticks: a busy run draws later.
    await vi.waitFor(() => expect(times).toHaveLength(2));
    expect(times).toEqual([0, 0]);
    const list = document.querySelector('#chatroom-messages > div')!;
    list.insertAdjacentHTML('afterbegin', row(2));
    await vi.waitFor(() => expect(times).toHaveLength(3));
    expect(times.at(-1)).toBe(0);
    list.insertAdjacentHTML('beforeend', row(7));
    await vi.waitFor(() => expect(times).toHaveLength(4));
    expect(times.at(-1)).toBeGreaterThan(0);
    app.stop();
  });

  it('takes the earlier lines Kick loads into a chat it just opened as backlog, by the time printed on them', async () => {
    let now = new Date(2026, 11, 23, 8, 56, 20).getTime();
    const row = (i: number, time: string) => KICK_LIVE.plain.replace(/data-index="\d+"/, `data-index="${i}"`).replace(/\d{1,2}:\d{2} [AP]M/, time);
    expect(row(1, '08:50 AM')).toContain('08:50 AM');
    document.body.innerHTML = kickLiveList([row(0, '08:49 AM')]);
    const times: number[] = [];
    const spy: Feature = { id: 'at-spy', enabled: () => true, message: (_m, i) => void times.push(i.at) };
    const app = new App({ site: kick, settings: DEFAULTS, features: [spy], fetch: async () => null, sockets: null, now: () => now });
    app.start();
    await vi.waitFor(() => expect(times).toHaveLength(1));
    const list = document.querySelector('#chatroom-messages > div')!;
    list.insertAdjacentHTML('beforeend', row(1, '08:50 AM') + row(2, '08:56 AM'));
    await vi.waitFor(() => expect(times).toHaveLength(3));
    expect(times).toEqual([0, 0, now]);
    // Later on, a clock that runs fast doesn't turn live lines into old ones.
    now += 60_000;
    list.insertAdjacentHTML('beforeend', row(3, '08:52 AM'));
    await vi.waitFor(() => expect(times).toHaveLength(4));
    expect(times.at(-1)).toBe(now);
    app.stop();
  });

  it('only asks the adapter about added rows, not nodes added inside a row', async () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain]);
    const site: Site = { ...kick };
    const app = new App({ site, settings: DEFAULTS, features: [], fetch: async () => null, sockets: null });
    app.start();
    await flush();
    const lookups = vi.spyOn(site, 'messages');
    // Kick redraws a tooltip inside a row: nothing to ask.
    const row = document.querySelector('[data-index]')!;
    row.querySelector('span')!.append(document.createElement('div'));
    await flush();
    expect(lookups).not.toHaveBeenCalled();
    // A new row: asked once.
    document.querySelector('#chatroom-messages > div')!.insertAdjacentHTML('beforeend', KICK_LIVE.badged.replace('data-index="0"', 'data-index="9"'));
    await flush();
    expect(lookups).toHaveBeenCalledTimes(1);
    app.stop();
  });

  it('starts the features again when the signed-in login turns up, and judges the lines on screen again', async () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain]);
    const starts: (string | null)[] = [];
    const seen: string[] = [];
    const spy: Feature = {
      id: 'self-spy',
      enabled: () => true,
      start: (c) => void starts.push(c.site.self(c.doc)),
      message: (_m, i) => void seen.push(i.text),
    };
    const app = new App({ site: kick, settings: DEFAULTS, features: [spy], fetch: async () => null, sockets: null });
    app.start();
    await flush();
    expect(starts).toEqual([null]);
    expect(seen).toEqual(['no badges here']);
    document.documentElement.setAttribute('data-cyextv-self', 'viewer2');
    await flush();
    expect(starts).toEqual([null, 'viewer2']);
    expect(seen).toEqual(['no badges here', 'no badges here']);
    app.stop();
  });

  it('checks the badge lists against the chatters on screen once, for lists that arrive together', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain]);
    const app = new App({ site: kick, settings: DEFAULTS, features: [], fetch: async () => null, sockets: null });
    app.start();
    const all = vi.spyOn(document, 'querySelectorAll');
    const soon = (app as unknown as { relookScreenSoon(): void });
    soon.relookScreenSoon();
    soon.relookScreenSoon();
    soon.relookScreenSoon();
    vi.advanceTimersByTime(200);
    expect(all.mock.calls.filter(([s]) => s === '[data-cyextv-uid]')).toHaveLength(0);
    app.stop();
  });
});

describe('highlights and mentions on Kick', () => {
  it('highlights replies to you (from Kick’s "Replying to") on the line’s own block', () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.reply]);
    const f = highlights();
    f.start!(fctx(withS({ chat: { myNames: ['viewer2'] } })));
    const line = kick.messages(document)[0]!;
    expect(kick.replyTo!(line)).toBe('viewer2');
    f.message!(line, info('viewer3', 'agreed'));
    expect((line as HTMLElement).dataset.cyextvHl).toBe('reply');
    const css = document.getElementById('cyextv-highlights')!.textContent!;
    expect(css).toContain('#chatroom-messages [data-index][data-cyextv-line] > div > div:first-child');
    // Contrast themes drop the tint: an even outline in the system colour takes its place.
    expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*div:first-child \{ outline: 1px solid Highlight; outline-offset: -1px; \}/);
    f.stop!();
  });

  it('colours @mentions in Kick lines with the mentioned chatter’s colour, and puts the text back on stop', () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain, KICK_LIVE.badged.replace('hello', 'hello @Viewer2 hi')]);
    const f = mentionStyle();
    f.start!(fctx(withS({ lines: { mentionStyle: 'colored' } })));
    const [first, second] = kick.messages(document);
    f.message!(first!, info('viewer2', 'no badges here'));
    f.message!(second!, info('viewer1', 'hello @Viewer2 hi'));
    const at = second!.querySelector<HTMLElement>('[data-cyextv-mention]')!;
    expect(at.textContent).toBe('@Viewer2');
    expect(at.style.getPropertyValue('--cyextv-mc')).toBe('rgb(49, 214, 194)');
    // Kick's emote is left alone.
    expect(second!.querySelector('[data-emote-id] [data-cyextv-mn]')).toBeNull();
    f.stop!();
    expect(second!.querySelector('[data-cyextv-mn]')).toBeNull();
    expect(kick.body(second!)!.textContent).toContain('hello @Viewer2 hi');
  });
});

describe('pin on Kick', () => {
  it('styles the pin in Kick’s rows without giving them a position', () => {
    const css = modCss(DEFAULTS.mod);
    expect(css).toContain('#chatroom-messages [data-index] > button[data-cyextv-pin]{position:absolute');
    expect(css).not.toMatch(/#chatroom-messages \[data-index\][^{]*\{position:relative/);
  });

  it('presses Kick’s own Pin in the line’s hover row', async () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain]);
    const line = kick.messages(document)[0]!;
    line.firstElementChild!.insertAdjacentHTML('beforeend', '<div class="actions"><button aria-label="Reply"></button><button aria-label="Pin message"></button></div>');
    const pin = line.querySelector<HTMLButtonElement>('[aria-label="Pin message"]')!;
    const pressed = vi.fn();
    pin.addEventListener('click', pressed);
    expect(await pinFromMenu(document, line, (fn) => fn(), true)).toBe(true);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('never takes a chatter called “pin” for Kick’s Pin, and keeps their name shown', async () => {
    document.body.innerHTML = kickLiveList([KICK_LIVE.plain.replaceAll('viewer2', 'Pin')]);
    const line = kick.messages(document)[0]!;
    const name = line.querySelector<HTMLButtonElement>('button[title]')!;
    const opened = vi.fn();
    name.addEventListener('click', opened);
    expect(await pinFromMenu(document, line, (fn) => fn(), true)).toBe(false);
    expect(opened).not.toHaveBeenCalled();
    // The rule that hides Kick's own Pin while ours shows doesn't reach the name.
    expect(name.matches(KICK_PIN)).toBe(false);
    expect(modCss(DEFAULTS.mod)).toContain(KICK_PIN);
  });
});

describe('the menu button on Kick', () => {
  it('watches only its bar once placed: chat churn asks for no check, a redrawn bar does', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = KICK_TOP_BAR + kickLiveList();
    const ready = (e: Event) => e.preventDefault();
    document.addEventListener(HYDRATED_EVENT, ready);
    const s = startMenuButton(kick, document, () => {});
    expect(document.getElementById(BUTTON_ID)).not.toBeNull();
    const list = document.querySelector('#chatroom-messages > div')!;
    const usercard = document.createElement('div');
    for (let i = 0; i < 5; i++) list.append(document.createElement('div'));
    document.querySelector('#channel-chatroom')!.append(usercard);
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
    // Kick swaps the bar on navigation.
    const nav = document.querySelector('nav.z-\\[402\\]')!;
    const fresh = nav.cloneNode(true) as Element;
    fresh.querySelector(`#${BUTTON_ID}`)?.remove();
    nav.replaceWith(fresh);
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(RECHECK_MS);
    expect(document.getElementById(BUTTON_ID)!.closest('nav')).toBe(document.querySelector('nav.z-\\[402\\]'));
    s.stop();
    document.removeEventListener(HYDRATED_EVENT, ready);
  });
});
