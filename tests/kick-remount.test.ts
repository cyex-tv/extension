// @vitest-environment jsdom
// With a full list Kick takes all its rows out and makes them anew on every message: the same
// message ID on a new element, with no time of arrival. What a line showed has to come back.
// @ts-expect-error node's own module: the project has no node types
import { setFlagsFromString } from 'node:v8';
// @ts-expect-error node's own module: the project has no node types
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { richTooltips } from '../src/features/cleanup/rich-tooltips';
import { chatBox } from '../src/features/composer/box';
import { daySeparators } from '../src/features/lines/messages';
import { similarMessages } from '../src/features/lines/similar';
import { linkPreviews } from '../src/features/links/index';
import { lastRead } from '../src/features/looks/lastread';
import { repeats } from '../src/features/looks/repeats';
import { lineSelect } from '../src/features/scroll/select';
import { translate } from '../src/features/translate/index';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { DEFAULTS, merge } from '../src/settings';
import { kick } from '../src/sites/kick';

type Line = { id: string; login: string; text: string; sent: number };
const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);
let clock = T0;
let serial = 0;
let running: Feature[] = [];
let lines: Line[] = [];

const list = () => document.getElementById('chatroom-messages')!;
const rowOf = (l: Line) => [...list().children].find((r) => r.getAttribute('data-cyextv-sent')?.endsWith(` ${l.id}`))!;
const infoOf = (l: Line, at: number): MessageInfo => ({ sender: null, login: l.login, text: l.text, at, id: l.id, sent: l.sent });
function draw(l: Line, at: number) {
  list().insertAdjacentHTML(
    'beforeend',
    `<div data-index="${list().childElementCount}" data-cyextv-sent="${l.sent} ${l.id}"><div><span>02:06</span><div><button title="${l.login}">${l.login}</button></div><span aria-hidden="true">:&nbsp;</span><span class="font-normal">${l.text}</span></div></div>`,
  );
  const row = list().lastElementChild!;
  for (const f of running) f.message?.(row, infoOf(l, at));
  return row;
}
/** A new message, on its new row. */
function say(text: string, login: string): Line {
  clock += 1000;
  const l = { id: `r-${++serial}`, login, text, sent: clock };
  lines.push(l);
  draw(l, clock);
  return l;
}
/** Kick makes every row of `now` anew. */
function remount(now = lines) {
  lines = now;
  list().replaceChildren();
  for (const l of lines) draw(l, 0);
}

function start(f: Feature, settings: Record<string, unknown> = {}, more: Partial<FeatureContext> = {}): Feature {
  f.start!({
    doc: document, site: kick, settings: merge(settings as never), index: null as never, now: () => clock,
    channel: () => null, others: () => [], local: null, ...more,
  });
  running.push(f);
  return f;
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="chatroom-messages"></div><div data-testid="chat-input" contenteditable="true"></div>';
  lines = [];
  running = [];
  clock += 60_000;
});
afterEach(() => {
  running.forEach((f) => f.stop?.());
  vi.useRealTimers();
});

describe('similar messages', () => {
  const on = { similar: { ...DEFAULTS.similar, mode: 'hide', sameUser: false } };
  const mark = (l: Line) => rowOf(l).getAttribute('data-cyextv-similar');

  it('keep a near copy hidden, also after a settings change', () => {
    const f = start(similarMessages(), on);
    const a = say('check out my channel please', 'a');
    const b = say('Check out my channel, please!', 'b');
    expect([mark(a), mark(b)]).toEqual([null, 'hide']);
    remount();
    expect([mark(a), mark(b)]).toEqual([null, 'hide']);
    f.stop!();
    running = [];
    start(similarMessages(), on);
    remount();
    expect([mark(a), mark(b)]).toEqual([null, 'hide']);
    // What came before is still known, though no line came through again with its time.
    expect(mark(say('check out my channel please', 'c'))).toBe('hide');
  });
});

describe('repeats', () => {
  const on = { chat: { repeats: 'count' } };
  const mark = (l: Line) => rowOf(l).getAttribute('data-cyextv-repeat');
  const counter = (l: Line) => rowOf(l).querySelector('.cyextv-repeat-count')?.textContent ?? null;

  it('keep the count and the hidden repeats, and go on counting', async () => {
    start(repeats(), on);
    const a = say('that was close', 'a');
    const b = say('That was CLOSE!', 'b');
    remount();
    // The observer hears of the rows that went.
    await Promise.resolve();
    expect([mark(a), counter(a), mark(b)]).toEqual([null, '×2', 'hidden']);
    const c = say('that was close', 'c');
    remount();
    expect([counter(a), mark(b), mark(c)]).toEqual(['×3', 'hidden', 'hidden']);
    expect(document.querySelectorAll('.cyextv-repeat-count')).toHaveLength(1);
  });

  it('stay folded while the first one is only out of view, and show when it is gone from chat', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    start(repeats(), on);
    const before = say('hello', 'z');
    const a = say('that was close', 'a');
    const b = say('that was close', 'b');
    remount([b]);
    await Promise.resolve();
    vi.advanceTimersByTime(5000);
    expect(mark(b)).toBe('hidden');
    // An older line is drawn and it isn't: its writer was banned.
    remount([before, b]);
    await Promise.resolve();
    vi.advanceTimersByTime(5000);
    expect(mark(b)).toBeNull();
    remount([before, b]);
    expect(mark(b)).toBeNull();
    expect(a.id).not.toBe(b.id);
  });

  it('stay folded when you scroll up past them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    start(repeats(), on);
    const before = say('hello', 'z');
    const a = say('that was close', 'a');
    const b = say('that was close', 'b');
    const all = [...lines];
    // Only older lines are drawn: the first one is further down, not gone.
    remount([before]);
    await Promise.resolve();
    vi.advanceTimersByTime(5000);
    remount([before, a]);
    expect(counter(a)).toBe('×2');
    remount(all);
    expect([mark(a), counter(a), mark(b)]).toEqual([null, '×2', 'hidden']);
  });

  it('don’t hold on to the rows Kick took out', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    start(repeats(), on);
    const rows: WeakRef<Element>[] = [];
    for (let i = 0; i < 20; i++) rows.push(new WeakRef(rowOf(say(i % 2 ? 'again and again' : `something else ${i}`, `n${i}`))));
    list().replaceChildren();
    // The observer lets go of what it was told of, and the timers have run.
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 0));
      gc();
    }
    expect(rows.filter((r) => r.deref()).length).toBeLessThan(5);
  });

  it('show again when only the first one leaves a quiet chat', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    start(repeats(), on);
    say('hello', 'z');
    const a = say('that was close', 'a');
    const b = say('that was close', 'b');
    expect(mark(b)).toBe('hidden');
    rowOf(a).remove();
    await Promise.resolve();
    vi.advanceTimersByTime(5000);
    expect(mark(b)).toBeNull();
  });

  it('show again when the first one was deleted', () => {
    start(repeats(), on);
    const a = say('that was close', 'a');
    const b = say('that was close', 'b');
    list().replaceChildren();
    draw({ ...a, text: '' }, 0);
    // As the app draws it: Kick's note stands in for the words.
    rowOf(a).remove();
    list().insertAdjacentHTML('beforeend', `<div data-index="0" data-cyextv-sent="${a.sent} ${a.id}" data-cyextv-hidden=""><div><button title="a">a</button><span class="font-normal">x</span></div></div>`);
    for (const f of running) f.message?.(list().lastElementChild!, infoOf(a, 0));
    draw(b, 0);
    expect(mark(b)).toBeNull();
  });
});

it('the day separator comes back', () => {
  start(daySeparators());
  clock = new Date(2026, 11, 24, 23, 59, 0).getTime();
  const a = say('old day', 'a');
  clock += 120_000;
  const b = say('new day', 'b');
  remount();
  expect(rowOf(a).querySelector('.cyextv-day')).toBeNull();
  expect(rowOf(b).querySelector('.cyextv-day')?.textContent).toBe('2026/12/25');
});

describe('a translation', () => {
  const button = (l: Line) => rowOf(l).querySelector<HTMLButtonElement>('[data-action="translate"]')!;
  const shown = (l: Line) => rowOf(l).querySelector('.cyextv-translation');

  it('stays open, on its line only, until it is closed', async () => {
    start(translate(), { translate: { enabled: true } }, { fetch: (async () => [[['hallo', 'hello']], null, 'de']) as never });
    const [a, b] = [say('guten tag', 'a'), say('servus', 'b')];
    button(a).click();
    await vi.waitFor(() => expect(shown(a)).not.toBeNull());
    remount();
    expect(shown(a)).not.toBeNull();
    expect(button(a).getAttribute('aria-pressed')).toBe('true');
    expect(shown(b)).toBeNull();
    button(a).click();
    remount();
    expect(shown(a)).toBeNull();
  });

  it('arrives on the new row when the old one went meanwhile', async () => {
    let answer: (v: unknown) => void = () => {};
    const fetch = vi.fn(() => new Promise((r) => (answer = r)));
    start(translate(), { translate: { enabled: true } }, { fetch: fetch as never });
    const a = say('guten tag', 'a');
    button(a).click();
    remount();
    button(a).click();
    expect(fetch).toHaveBeenCalledTimes(1);
    answer([[['hallo', 'hello']], null, 'de']);
    await vi.waitFor(() => expect(shown(a)).not.toBeNull());
    expect(button(a).hasAttribute('aria-busy')).toBe(false);
  });
});

it('the last-read mark stays on its message, and goes when nothing new came', () => {
  start(lastRead());
  const a = say('a', 'a');
  window.dispatchEvent(new Event('blur'));
  remount();
  expect(rowOf(a).hasAttribute('data-cyextv-lastread')).toBe(true);
  const b = say('b', 'b');
  window.dispatchEvent(new Event('focus'));
  remount();
  expect([a, b].map((l) => rowOf(l).hasAttribute('data-cyextv-lastread'))).toEqual([true, false]);
  window.dispatchEvent(new Event('blur'));
  remount();
  window.dispatchEvent(new Event('focus'));
  expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
});

it('the picked line stays picked, and the keys go on from it', () => {
  start(lineSelect());
  const [a, b] = [say('a', 'a'), say('b', 'b')];
  const up = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
  const picked = () => [a, b].map((l) => rowOf(l).hasAttribute('data-cyextv-selected'));
  up();
  remount();
  expect(picked()).toEqual([false, true]);
  up();
  remount();
  expect(picked()).toEqual([true, false]);
});

describe('cards at the pointer', () => {
  const over = (el: Element) => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

  it('the link preview stays on the same link, and goes when the line did', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const send = vi.fn(async () => ({ ok: true, url: 'https://example.com/a', host: 'example.com', via: '', kind: '', site: '', title: 'A', lines: [], image: '', nsfw: false, from: 'cyex' }));
    start(linkPreviews(), { links: { enabled: true } }, { send });
    const a = say('<a href="https://example.com/a">example.com/a</a>', 'a');
    const link = () => rowOf(a).querySelector('a')!;
    const card = () => document.getElementById('cyextv-link-card');
    over(link());
    // Made anew before the card was asked for, and after.
    remount();
    over(link());
    await vi.advanceTimersByTimeAsync(400);
    const first = card();
    expect(first).not.toBeNull();
    remount();
    over(link());
    await vi.advanceTimersByTimeAsync(1000);
    expect(card()).toBe(first);
    expect(link().getAttribute('aria-describedby')).toBe('cyextv-link-card');
    expect(send).toHaveBeenCalledTimes(1);
    remount([]);
    over(document.body);
    await vi.advanceTimersByTimeAsync(1000);
    expect(card()).toBeNull();
  });

  it('the emote card stays on the same emote', () => {
    start(richTooltips());
    const emote = (id: string) => `<span class="cyextv-emote" data-provider="7tv" data-id="${id}" data-name="${id}" title="${id}">${id}</span>`;
    const a = say(emote('KEKW') + emote('Wave'), 'a');
    const at = (i: number) => rowOf(a).querySelectorAll('.cyextv-emote')[i]!;
    over(at(0));
    const card = document.querySelector('.cyextv-tip');
    remount();
    over(at(0));
    expect(document.querySelector('.cyextv-tip')).toBe(card);
    expect(at(0).hasAttribute('title')).toBe(false);
    remount();
    over(at(1));
    expect(document.querySelector('.cyextv-tip-name')!.textContent).toBe('Wave');
  });
});

it('Arrow Up knows each of your messages once, also when its row is made anew', () => {
  window.history.replaceState(null, '', '/chan');
  const f = start(chatBox({ storage: null }), { chat: { myNames: ['me'] } }, { site: { ...kick, self: () => null }, channel: () => ({ platform: 'kick', id: '1', login: 'chan' }) });
  const own = (id: string, text: string) => f.message!(document.createElement('div'), { sender: null, login: 'me', text, at: clock + 1, id });
  own('1', 'A');
  own('2', 'B');
  // Confirmed under another ID on the row: the app still says which message it is, and when it came.
  own('1', 'A');
  const box = document.querySelector<HTMLElement>('[data-testid="chat-input"]')!;
  const up = () => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    return box.textContent;
  };
  expect([up(), up()]).toEqual(['B', 'A']);
  window.history.replaceState(null, '', '/');
});
