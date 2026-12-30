// @vitest-environment jsdom
// Chat looks: timestamps, deleted messages, readable colours, line styles, last read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleted } from '../src/features/looks/deleted';
import { lastRead } from '../src/features/looks/lastread';
import { lineCss, lineStyles } from '../src/features/looks/lines';
import { contrast, parseColor, readable, readableColors } from '../src/features/looks/readable';
import { formatTime, printedEarlier, readSiteTime, sentAt, timestamps } from '../src/features/looks/timestamps';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { CHAT_DEFAULTS, DEFAULTS, type ChatSettings } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const info: MessageInfo = { sender: null, login: null, text: '', at: new Date(2026, 10, 17, 9, 5, 7).getTime() };

function ctxFor(site: Site, chat: Partial<ChatSettings>, now = () => new Date(2026, 10, 17, 9, 5, 7).getTime()): FeatureContext {
  return {
    doc: document,
    site,
    settings: { ...DEFAULTS, chat: { ...CHAT_DEFAULTS, ...chat } },
    index: null as never,
    now,
    channel: () => null,
    others: () => [],
    local: null,
  };
}

const twitchLine = (text = 'hello', color = '#0000ff') =>
  `<div class="chat-line__message" data-a-target="chat-line-message"><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" style="color:${color}">nora</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const twitchList = (...lines: string[]) => `<div data-test-selector="chat-scrollable-area__message-container">${lines.join('')}</div>`;
const kickList = (...n: string[]) =>
  `<div id="chatroom-messages">${n.map((t, i) => `<div data-index="${i}"><div><span>02:06 AM</span><div><button title="nora">nora</button></div><span aria-hidden="true">:&nbsp;</span><span class="font-normal">${t}</span></div></div>`).join('')}</div>`;

const run = (f: Feature, m: Element) => {
  f.prepare?.(m, info);
  f.message?.(m, info);
};

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});
afterEach(() => {
  document.head.innerHTML = '';
});

describe('formatTime', () => {
  const d = (h: number, m = 5, s = 7) => new Date(2026, 10, 17, h, m, s);
  it('24h pads the hour', () => {
    expect(formatTime(d(9), '24h', false)).toBe('09:05');
    expect(formatTime(d(9), '24h', true)).toBe('09:05:07');
    expect(formatTime(d(0), '24h', false)).toBe('00:05');
  });
  it('12h has no leading zero and lower case am/pm', () => {
    expect(formatTime(d(9), '12h', false)).toBe('9:05 am');
    expect(formatTime(d(13, 30, 9), '12h', true)).toBe('1:30:09 pm');
    expect(formatTime(d(0), '12h', false)).toBe('12:05 am');
    expect(formatTime(d(12), '12h', false)).toBe('12:05 pm');
  });
});

describe('timestamps', () => {
  for (const [name, site, html] of [
    ['twitch', twitch, twitchList(twitchLine())],
    ['kick', kick, kickList('hi')],
  ] as const) {
    it(`adds a time before the name on ${name} and stop() removes it`, () => {
      document.body.innerHTML = html;
      const f = timestamps();
      f.start!(ctxFor(site, { timestamps: true, seconds: true, clock: '12h' }));
      const m = site.messages(document)[0]!;
      run(f, m);
      run(f, m);
      const t = m.querySelectorAll('.cyextv-time');
      expect(t).toHaveLength(1);
      expect(t[0]!.textContent).toBe('9:05:07 am');
      expect((t[0] as HTMLElement).title).toBe('2026/11/17 09:05:07');
      expect(t[0]!.nextElementSibling).toBe(site.timeSlot(m));
      expect(document.getElementById('cyextv-timestamps')).not.toBeNull();
      f.stop!();
      expect(document.querySelector('.cyextv-time')).toBeNull();
      expect(document.getElementById('cyextv-timestamps')).toBeNull();
    });
  }
  it('redraws the time Kick printed on a line from before the start, so old and new lines match', () => {
    document.body.innerHTML = kickList('hi');
    const f = timestamps();
    f.start!(ctxFor(kick, { timestamps: true, seconds: true, clock: '24h' }));
    const m = kick.messages(document)[0]!;
    f.message!(m, { ...info, at: 0 });
    // Kick printed no seconds, so none are made up.
    expect(m.querySelector('.cyextv-time')!.textContent).toBe('02:06');
    expect(kick.siteTime!(m)!.hasAttribute('data-cyextv-site-time')).toBe(true);
    f.stop!();
  });
  it('reads the times sites print, and nothing else', () => {
    const day = new Date(2026, 10, 17);
    const at = (t: string) => readSiteTime(t, day)?.at.getHours();
    expect(at('11:44 PM')).toBe(23);
    expect(at('12:05 AM')).toBe(0);
    expect(at('12:05 pm')).toBe(12);
    expect(at('23:44')).toBe(23);
    expect(readSiteTime('9:05:07 a.m.', day)).toMatchObject({ seconds: true });
    for (const bad of ['', 'hi', '25:00', '13:00 PM', '9:61', 'Today at 9:05']) expect(readSiteTime(bad, day)).toBeNull();
  });
  it('tells an earlier printed minute from this one, across midnight', () => {
    const at = (h: number, m: number) => new Date(2026, 11, 23, h, m, 30);
    expect(printedEarlier('8:50 AM', at(8, 56))).toBe(true);
    expect(printedEarlier('08:56 AM', at(8, 56))).toBe(false);
    expect(printedEarlier('08:57 AM', at(8, 56))).toBe(false);
    expect(printedEarlier('11:59 PM', at(0, 1))).toBe(true);
    expect(printedEarlier('', at(8, 56))).toBe(false);
    // The same, as the moment it was sent (what the usercard's messages show).
    expect(sentAt('8:50 AM', +at(8, 56))).toBe(+new Date(2026, 11, 23, 8, 50));
    expect(sentAt('08:56 AM', +at(8, 56))).toBe(+at(8, 56));
    expect(sentAt('11:59 PM', +at(0, 1))).toBe(+new Date(2026, 11, 22, 23, 59));
  });
  it('does nothing without a slot', () => {
    document.body.innerHTML = '<div data-a-target="chat-line-message">x</div>';
    const f = timestamps();
    f.start!(ctxFor(twitch, {}));
    run(f, twitch.messages(document)[0]!);
    expect(document.querySelector('.cyextv-time')).toBeNull();
    f.stop!();
  });
});

describe('contrast and readable', () => {
  const bg = parseColor('#18181b')!;
  it('parses hex and rgb', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseColor('rgba(1,2,3,0.5)')).toEqual([1, 2, 3]);
    expect(parseColor('nope')).toBeNull();
  });
  it('contrast is symmetric, 21 for black on white', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast([10, 20, 30], bg)).toBeCloseTo(contrast(bg, [10, 20, 30]), 8);
  });
  it('lightens a dark colour on a dark background to 4.5:1', () => {
    const out = readable([0, 0, 255], bg);
    expect(contrast(out, bg)).toBeGreaterThanOrEqual(4.5);
    expect(out[0]).toBeGreaterThan(0);
  });
  it('leaves a readable colour alone and goes white at worst', () => {
    expect(readable([255, 200, 0], bg)).toEqual([255, 200, 0]);
    expect(readable([24, 24, 27], bg)[0]).toBeGreaterThan(100);
  });
  it('darkens on a light background', () => {
    const light: [number, number, number] = [255, 255, 255];
    const out = readable([255, 255, 0], light);
    expect(contrast(out, light)).toBeGreaterThanOrEqual(4.5);
    expect(out[2]).toBeLessThan(255);
  });
});

describe('readableColors', () => {
  it('raises a dark name colour, skips paints, and stop() restores', () => {
    document.body.innerHTML = twitchList(twitchLine('a', '#0000ff'), twitchLine('b', '#ffffff'), twitchLine('c', '#0000ff'));
    const f = readableColors();
    f.start!(ctxFor(twitch, {}));
    const ms = twitch.messages(document);
    ms[2]!.querySelector<HTMLElement>('.chat-author__display-name')!.dataset.cyextvPaint = 'p1';
    ms.forEach((m) => run(f, m));
    const names = ms.map((m) => twitch.nameElement(m)!);
    expect(names[0]!.style.color).not.toBe('rgb(0, 0, 255)');
    expect(contrast(parseColor(names[0]!.style.color)!, [0x18, 0x18, 0x1b])).toBeGreaterThanOrEqual(4.5);
    expect(names[1]!.style.color).toBe('rgb(255, 255, 255)');
    expect(names[2]!.style.color).toBe('rgb(0, 0, 255)');
    f.stop!();
    expect(names[0]!.style.color).toBe('rgb(0, 0, 255)');
    expect(names[0]!.dataset.cyextvReadable).toBeUndefined();
  });
  it('ignores names without an inline colour, and works on kick', () => {
    document.body.innerHTML = kickList('x');
    const f = readableColors();
    f.start!(ctxFor(kick, {}));
    const m = kick.messages(document)[0]!;
    run(f, m);
    expect(kick.nameElement(m)!.style.color).toBe('');
    kick.nameElement(m)!.style.color = 'rgb(10, 10, 200)';
    run(f, m);
    expect(kick.nameElement(m)!.style.color).not.toBe('rgb(10, 10, 200)');
    f.stop!();
  });
});

describe('readableColors on a theme switch', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.className = '';
  });

  it('colours the names on screen again for the new background, without a new line', async () => {
    document.head.innerHTML = '<style>[data-test-selector]{background-color:rgb(24,24,27)} .tw-root--theme-light [data-test-selector]{background-color:rgb(255,255,255)}</style>';
    document.body.innerHTML = twitchList(twitchLine('a', '#0000ff'), twitchLine('b', '#ffff00'), twitchLine('c', '#0000ff'));
    const f = readableColors();
    f.start!(ctxFor(twitch, {}));
    const names = twitch.messages(document).map((m) => (run(f, m), twitch.nameElement(m)!));
    // The third name's colour is changed by the site itself.
    names[2]!.style.color = 'rgb(0, 255, 0)';
    vi.useFakeTimers();
    document.documentElement.className = 'tw-root--theme-light';
    await vi.advanceTimersByTimeAsync(200);
    // Blue reads on white: its own colour is back. Yellow now needs darkening.
    expect(names[0]!.style.color).toBe('rgb(0, 0, 255)');
    for (const n of names) expect(contrast(parseColor(n.style.color)!, [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    f.stop!();
    expect(names[1]!.style.color).toBe('rgb(255, 255, 0)');
    expect(names[2]!.style.color).toBe('rgb(0, 255, 0)');
  });
});

describe('lineStyles', () => {
  it('builds css only for what is on', () => {
    expect(lineCss('.m', { alternate: false, separators: false, fontSize: 0 })).toBe('');
    const css = lineCss('.m', { alternate: true, separators: true, fontSize: 16 });
    expect(css).toContain('.m{font-size:16px}');
    expect(css).toContain('border-bottom:1px solid color-mix(in srgb,currentColor 12%');
    expect(css).toContain('[data-cyextv-odd]');
  });
  it('says how much bigger emotes are, for the room their effects take', () => {
    const size = (emoteScale: number) => {
      const f = lineStyles();
      f.start!(ctxFor(twitch, { emoteScale }));
      const css = document.getElementById('cyextv-lineStyles')!.textContent!;
      f.stop!();
      return /--cyextv-size:([\d.]+)/.exec(css)?.[1];
    };
    expect([size(200), size(100), size(50)]).toEqual(['2', undefined, undefined]);
  });
  it('never stripes over a line tinted for another reason', () => {
    document.head.innerHTML = '';
    const css = lineCss('.m', { alternate: true, separators: false, fontSize: 0 });
    const sel = css.slice(0, css.indexOf('{'));
    document.body.innerHTML = '<p class="m" data-cyextv-odd=""></p><p class="m" data-cyextv-odd="" data-cyextv-line=""></p><p class="m" data-cyextv-odd="" data-cyextv-modflag="held"></p><p class="m" data-cyextv-odd="" data-cyextv-lastread=""></p>';
    expect([...document.querySelectorAll('.m')].map((e) => e.matches(sel))).toEqual([true, false, false, false]);
  });

  it('stripes by a running counter and cleans up', () => {
    document.body.innerHTML = twitchList(twitchLine(), twitchLine(), twitchLine(), twitchLine());
    const f = lineStyles();
    f.start!(ctxFor(twitch, { alternate: true }));
    const ms = twitch.messages(document);
    ms.forEach((m) => run(f, m));
    expect(ms.map((m) => m.hasAttribute('data-cyextv-odd'))).toEqual([false, true, false, true]);
    // Old lines dropping off must not shift the rest.
    ms[0]!.remove();
    const extra = document.createElement('div');
    extra.setAttribute('data-a-target', 'chat-line-message');
    document.querySelector('[data-test-selector]')!.append(extra);
    run(f, extra);
    expect(ms[1]!.hasAttribute('data-cyextv-odd')).toBe(true);
    expect(extra.hasAttribute('data-cyextv-odd')).toBe(false);
    f.stop!();
    expect(document.querySelector('[data-cyextv-odd]')).toBeNull();
    expect(document.getElementById('cyextv-lineStyles')).toBeNull();
  });
  it('keeps every stripe through a settings change, and new lines go on alternating', () => {
    document.body.innerHTML = twitchList(twitchLine(), twitchLine(), twitchLine(), twitchLine());
    const odd = () => twitch.messages(document).map((m) => m.hasAttribute('data-cyextv-odd'));
    const first = lineStyles();
    first.start!(ctxFor(twitch, { alternate: true }));
    twitch.messages(document).forEach((m) => run(first, m));
    twitch.messages(document)[0]!.remove();
    expect(odd()).toEqual([true, false, true]);
    first.stop!();
    const f = lineStyles();
    f.start!(ctxFor(twitch, { alternate: true, fontSize: 16 }));
    document.querySelector('[data-test-selector]')!.insertAdjacentHTML('beforeend', twitchLine());
    twitch.messages(document).forEach((m) => run(f, m));
    expect(odd()).toEqual([true, false, true, false]);
    f.stop!();
  });
  it('on Kick the stripe belongs to the message: rows drawn again, above or renumbered keep alternating', () => {
    const rows = (from: number, to: number, shift = 0) =>
      Array.from({ length: to - from }, (_, i) => `<div data-index="${from + i - shift}" data-cyextv-sent="1798064941000 msg-${from + i}"><div><div><button title="nora">nora</button></div><span aria-hidden="true">:</span><span>hi</span></div></div>`).join('');
    const f = lineStyles();
    f.start!(ctxFor(kick, { alternate: true }));
    const draw = (html: string, where: 'replace' | 'afterbegin' | 'beforeend' = 'replace') => {
      const list = document.querySelector('#chatroom-messages')!;
      const old = new Set(where === 'replace' ? [] : list.children);
      if (where === 'replace') list.innerHTML = html;
      else list.insertAdjacentHTML(where, html);
      for (const m of [...list.children]) if (!old.has(m)) run(f, m);
      return new Map([...list.children].map((m) => [m.getAttribute('data-cyextv-sent')!.split(' ')[1]!, m.hasAttribute('data-cyextv-odd')]));
    };
    const alternates = (m: Map<string, boolean>) => [...m.values()].every((v, i, all) => !i || v !== all[i - 1]);
    document.body.innerHTML = '<div id="chatroom-messages"></div>';
    const first = draw(rows(20, 27));
    expect(alternates(first)).toBe(true);
    // Scrolled up by an odd number of rows: the ones above fit on to those on screen.
    const up = draw(rows(17, 20), 'afterbegin');
    expect(alternates(up)).toBe(true);
    for (const [id, odd] of first) expect(up.get(id)).toBe(odd);
    // Taken out and drawn again, numbered anew by an odd step, starting at another row.
    const again = draw(rows(21, 30, 5));
    expect(alternates(again)).toBe(true);
    for (const [id, odd] of again) if (first.has(id)) expect(odd).toBe(first.get(id));
    // A hidden line in between doesn't count.
    const list = document.querySelector('#chatroom-messages')!;
    list.insertAdjacentHTML('beforeend', '<div data-index="25" data-cyextv-sent="1798064941000 msg-30" data-cyextv-hidden=""></div>');
    const last = draw(rows(31, 32, 5), 'beforeend');
    expect(last.get('msg-31')).toBe(!last.get('msg-29'));
    f.stop!();
  });
  it('uses the kick selector and is enabled by any option', () => {
    const f = lineStyles();
    // Alternate lines are on by default (cyex deck's); with them off, nothing to draw.
    expect(f.enabled({ ...DEFAULTS, chat: { ...CHAT_DEFAULTS } })).toBe(true);
    expect(f.enabled({ ...DEFAULTS, chat: { ...CHAT_DEFAULTS, alternate: false } })).toBe(false);
    expect(f.enabled({ ...DEFAULTS, chat: { ...CHAT_DEFAULTS, fontSize: 18 } })).toBe(true);
    f.start!(ctxFor(kick, { fontSize: 18 }));
    expect(document.getElementById('cyextv-lineStyles')!.textContent).toContain('#chatroom-messages [data-index]{font-size:18px;--chatroom-font-size:18px}');
    f.stop!();
  });
});

describe('lastRead', () => {
  const setHidden = (v: boolean) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  afterEach(() => setHidden(false));
  it('marks the last message when hidden, moves it, and clears when nothing new came', () => {
    document.body.innerHTML = twitchList(twitchLine('a'), twitchLine('b'));
    const f = lastRead();
    f.start!(ctxFor(twitch, {}));
    const list = document.querySelector('[data-test-selector]')!;
    setHidden(true);
    expect(document.querySelectorAll('[data-cyextv-lastread]')).toHaveLength(1);
    expect(twitch.messages(document)[1]!.hasAttribute('data-cyextv-lastread')).toBe(true);
    setHidden(false);
    expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
    setHidden(true);
    list.insertAdjacentHTML('beforeend', twitchLine('c'));
    setHidden(false);
    expect(twitch.messages(document)[1]!.hasAttribute('data-cyextv-lastread')).toBe(true);
    setHidden(true);
    expect(document.querySelectorAll('[data-cyextv-lastread]')).toHaveLength(1);
    expect(twitch.messages(document)[2]!.hasAttribute('data-cyextv-lastread')).toBe(true);
    f.stop!();
    expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
    setHidden(true);
    expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
  });
  it('is a neutral fill, clearly stronger than the alternating lines', () => {
    const f = lastRead();
    f.start!(ctxFor(twitch, {}));
    const share = /\[data-cyextv-lastread\]\{background:color-mix\(in srgb,currentColor (\d+)%,transparent\)\}/.exec(document.getElementById('cyextv-lastRead')!.textContent!);
    expect(Number(share?.[1])).toBeGreaterThanOrEqual(12);
    f.stop!();
  });
  it('reacts to window blur on kick; empty chat is fine', () => {
    document.body.innerHTML = kickList();
    const f = lastRead();
    f.start!(ctxFor(kick, {}));
    window.dispatchEvent(new Event('blur'));
    expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
    document.body.innerHTML = kickList('a', 'b');
    window.dispatchEvent(new Event('blur'));
    expect(kick.messages(document)[1]!.hasAttribute('data-cyextv-lastread')).toBe(true);
    window.dispatchEvent(new Event('focus'));
    expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
    f.stop!();
  });
});

describe('deleted', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const fire = async (mode: 'strike' | 'faded' | 'hidden') => {
    document.body.innerHTML = twitchList(twitchLine('secret text'));
    const f = deleted();
    f.start!(ctxFor(twitch, { deleted: mode }));
    const m = twitch.messages(document)[0]!;
    run(f, m);
    const body = twitch.body(m)!;
    // The site swaps the body for its notice.
    body.insertAdjacentHTML('afterend', '<span data-a-target="chat-deleted-message-placeholder">message deleted</span>');
    await tick();
    return { f, m, body };
  };
  it.each(['strike', 'faded', 'hidden'] as const)('preserves native notices and their tags in %s mode', (mode) => {
    const kinds = ['sub', 'announcement', 'raid', 'streak', ''];
    document.body.innerHTML = twitchList(kinds.map(kind =>
      `<div class="user-notice-line" data-cyextv-notice="${kind}">Native notice</div>`).join(''));
    const f = deleted();
    f.start!(ctxFor(twitch, { deleted: mode }));
    const rows = [...document.querySelectorAll('.user-notice-line')];
    expect(rows).toHaveLength(kinds.length);
    for (const row of rows) expect(getComputedStyle(row).display).not.toBe('none');
    f.stop!();
    expect(rows.map(row => row.getAttribute('data-cyextv-notice'))).toEqual(kinds);
  });

  it('keeps copies outside the page (their pictures hold nothing), and brings only a deleted line’s in', async () => {
    const imports = vi.spyOn(Document.prototype, 'importNode');
    const { f, m } = await fire('strike');
    const copy = imports.mock.results[0]!.value as Element;
    expect(imports.mock.contexts[0]).not.toBe(document);
    expect(copy.ownerDocument).toBe(document);
    expect(m.querySelector('.cyextv-kept')!.contains(copy)).toBe(true);
    imports.mockRestore();
    f.stop!();
  });

  it('keeps the text after the notice and hides the notice (strike)', async () => {
    const { f, m, body } = await fire('strike');
    expect(m.hasAttribute('data-cyextv-deleted')).toBe(true);
    expect(m.classList.contains('cyextv-deleted')).toBe(true);
    const notice = twitch.deletedNotice(m)!;
    expect(notice.hasAttribute('data-cyextv-deleted-placeholder')).toBe(true);
    const kept = m.querySelector('.cyextv-kept')!;
    expect(kept.textContent).toBe('secret text');
    expect(notice.nextElementSibling).toBe(kept);
    expect(kept.nextElementSibling!.textContent).toBe('(deleted)');
    expect(body.isConnected).toBe(true);
    expect(document.getElementById('cyextv-deleted')!.textContent).toContain('line-through');
    f.stop!();
    expect(m.querySelector('.cyextv-kept, .cyextv-deleted-note')).toBeNull();
    expect(m.hasAttribute('data-cyextv-deleted')).toBe(false);
    expect(notice.hasAttribute('data-cyextv-deleted-placeholder')).toBe(false);
    expect(document.getElementById('cyextv-deleted')).toBeNull();
  });
  it('faded and hidden styles', async () => {
    let r = await fire('faded');
    expect(document.getElementById('cyextv-deleted')!.textContent).toContain('opacity:.4');
    r.f.stop!();
    r = await fire('hidden');
    expect(document.getElementById('cyextv-deleted')!.textContent).toContain('display:none');
    r.f.stop!();
  });
  it('only handles a notice once and ignores messages it never saw', async () => {
    const { f, m } = await fire('strike');
    m.querySelector('.cyextv-kept')!.insertAdjacentHTML('beforeend', '<i>x</i>');
    await tick();
    expect(m.querySelectorAll('.cyextv-kept')).toHaveLength(1);
    document.querySelector('[data-test-selector]')!.insertAdjacentHTML('beforeend', '<div data-a-target="chat-line-message"><span data-a-target="chat-deleted-message-placeholder">x</span></div>');
    await tick();
    expect(document.querySelectorAll('.cyextv-kept')).toHaveLength(1);
    f.stop!();
  });
  it('follows a replaced list', async () => {
    document.body.innerHTML = twitchList(twitchLine('one'));
    const f = deleted();
    f.start!(ctxFor(twitch, { deleted: 'strike' }));
    document.body.innerHTML = twitchList(twitchLine('two'));
    await tick();
    const m = twitch.messages(document)[0]!;
    run(f, m);
    twitch.body(m)!.insertAdjacentHTML('afterend', '<span class="chat-line__message--deleted-notice">gone</span>');
    await tick();
    expect(m.querySelector('.cyextv-kept')!.textContent).toBe('two');
    f.stop!();
  });
  it('works on kick with its line-through notice; off for "site"', async () => {
    document.body.innerHTML = kickList('kicked words');
    const f = deleted();
    expect(f.enabled({ ...DEFAULTS, chat: { ...CHAT_DEFAULTS, deleted: 'site' } })).toBe(false);
    f.start!(ctxFor(kick, { deleted: 'strike' }));
    const m = kick.messages(document)[0]!;
    run(f, m);
    kick.body(m)!.insertAdjacentHTML('afterend', '<span class="line-through">deleted</span>');
    await tick();
    expect(m.querySelector('.cyextv-kept')!.textContent).toBe('kicked words');
    f.stop!();
  });
});
