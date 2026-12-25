// @vitest-environment jsdom
// A settings change stops the app and starts a new one over the lines on screen: what was kept,
// folded or marked stays, nothing old alerts again, and changed words follow the new settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textOf } from '../src/chat/render';
import { App } from '../src/content/app';
import type { FeatureFactory } from '../src/features/index';
import { badgeHighlights } from '../src/features/highlights/badges';
import { highlights } from '../src/features/highlights/highlights';
import { ignores } from '../src/features/highlights/ignores';
import { INBOX_FLUSH_MS } from '../src/features/highlights/inbox';
import { similarMessages } from '../src/features/lines/similar';
import { cleanMessages } from '../src/features/looks/clean';
import { deleted } from '../src/features/looks/deleted';
import { lastRead } from '../src/features/looks/lastread';
import { repeats } from '../src/features/looks/repeats';
import { keepOnClear } from '../src/features/moderation/keep';
import { usercardMessages } from '../src/features/people/usercard';
import { merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const EMOTE = { id: '1', name: 'Hydra', provider: '7tv', animated: false, zeroWidth: false, images: [{ url: 'https://cdn.7tv.app/emote/1/1x.webp', scale: 1, width: 28, height: 28 }] };
let clock = 1e9;
let app: App;
let factory: FeatureFactory;
const sends: unknown[] = [];
let stored: Record<string, unknown> = {};
const local = { get: async () => ({ ...stored }), set: async (v: object) => void Object.assign(stored, v) };
const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '1', login: 'chan' }) };
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
/** Every line on screen has been through the app (a busy machine takes longer than `settle`). */
const drawn = async () => {
  await vi.waitFor(() => {
    const { seen } = app as unknown as { seen: WeakSet<Element> };
    for (const m of site.messages(document)) expect(seen.has(m)).toBe(true);
  }, { timeout: 5000 });
  await settle();
};
const list = () => document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!;

/** As src/content/index.ts does it. */
function apply(settings: object) {
  const old = app;
  const next = merge(settings as never);
  const known = old?.known(next) ?? null;
  app = new App({ known, doc: document, settings: next, site, fetch: async () => null, sockets: null, now: () => clock, send: async (m: unknown) => void sends.push(m), local, features: [factory()] } as never);
  (app as unknown as { globals: Map<string, unknown> }).globals.set('7tv', { provider: '7tv', scope: 'global', emotes: [EMOTE] });
  (app as unknown as { rebuild(): void }).rebuild();
  old?.stop({ restoreText: true, keepDrawn: !!known?.keepDrawn });
  app.start();
}
async function run(f: FeatureFactory, settings: object) {
  factory = f;
  apply(settings);
  await drawn();
}
async function restart(settings: object) {
  apply(settings);
  await drawn();
}
async function say(text: string, login = 'nora', extra = '') {
  list().insertAdjacentHTML('beforeend', `<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="${login}" ${extra}><span class="chat-line__username"><span class="chat-author__display-name">${login}</span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`);
  await drawn();
  return list().lastElementChild as HTMLElement;
}
const words = (m: Element) => textOf(m.querySelector('.text-fragment')!);

beforeEach(() => {
  clock = 1e9;
  sends.length = 0;
  stored = {};
  app = undefined as never;
  document.head.innerHTML = '';
  document.body.innerHTML = '<div><div data-test-selector="chat-scrollable-area__message-container" class="chat-scrollable-area__message-container"></div></div>';
});
afterEach(() => {
  app?.stop({ restoreText: true });
  vi.restoreAllMocks();
});

describe('kept words', () => {
  it('keeps a deleted message, its emotes too, and gives the line back when switched off', async () => {
    await run(deleted, { chat: { deleted: 'strike' } });
    const m = await say('secret Hydra');
    const later = await say('second');
    m.querySelector('.text-fragment')!.parentElement!.outerHTML = '<span data-a-target="chat-deleted-message-placeholder">message deleted</span>';
    await settle();
    await restart({ theme: 'dark', chat: { deleted: 'faded' } });
    await restart({ theme: 'light', chat: { deleted: 'faded' } });
    expect(textOf(m.querySelector('.cyextv-kept')!)).toBe('secret Hydra');
    expect(m.querySelectorAll('.cyextv-kept .cyextv-emote')).toHaveLength(1);
    expect(m.querySelectorAll('.cyextv-deleted-note')).toHaveLength(1);
    expect(m.classList.contains('cyextv-deleted')).toBe(true);
    // Deleted in the moment before the new app has drawn the lines again.
    apply({ chat: { deleted: 'strike' } });
    twitch.body(later)!.outerHTML = '<span data-a-target="chat-deleted-message-placeholder">message deleted</span>';
    await settle();
    expect(later.querySelector('.cyextv-kept')?.textContent).toBe('second');
    await restart({ chat: { deleted: 'site' } });
    expect(m.querySelector('.cyextv-kept, .cyextv-deleted-note, [data-cyextv-deleted-placeholder]')).toBeNull();
    expect(m.hasAttribute('data-cyextv-deleted')).toBe(false);
  });

  it('keeps the lines of a cleared chat, not into another channel, and drops them when switched off', async () => {
    const o = { mod: { keepOnClear: true } };
    const clear = async () => {
      for (const x of ['Hydra', 'b', 'c']) await say(x);
      list().replaceChildren();
      await settle();
    };
    await run(keepOnClear, o);
    await clear();
    await restart({ ...o, theme: 'dark' });
    const box = document.querySelector('[data-cyextv-cleared]')!;
    expect(box.children).toHaveLength(4);
    expect(box.querySelectorAll('.cyextv-emote')).toHaveLength(1);
    expect(box.nextElementSibling).toBe(list());
    await restart({ mod: { keepOnClear: false } });
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    await restart(o);
    await clear();
    expect(document.querySelector('[data-cyextv-cleared]')).not.toBeNull();
    history.pushState(null, '', '/other');
    await restart({ ...o, theme: 'dark' });
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    history.pushState(null, '', '/');
  });
});

it('keeps the last read mark, and drops it when switched off', async () => {
  await run(lastRead, { chat: { lastRead: true } });
  const m = await say('hello');
  window.dispatchEvent(new Event('blur'));
  await say('new');
  await restart({ chat: { lastRead: true }, theme: 'dark' });
  expect(m.hasAttribute('data-cyextv-lastread')).toBe(true);
  // Still the new app's own mark: the next leave moves it.
  window.dispatchEvent(new Event('blur'));
  expect(document.querySelectorAll('[data-cyextv-lastread]')).toHaveLength(1);
  await restart({ chat: { lastRead: false } });
  expect(document.querySelector('[data-cyextv-lastread]')).toBeNull();
});

describe('repeats', () => {
  it('keeps folds, goes on counting, and shows all when switched off', async () => {
    await run(repeats, { chat: { repeats: 'count' } });
    const a = await say('same words here', 'a');
    const b = await say('same words here', 'b');
    await restart({ chat: { repeats: 'dim' } });
    expect(b.getAttribute('data-cyextv-repeat')).toBe('dim');
    expect(a.querySelectorAll('.cyextv-repeat-count')).toHaveLength(1);
    const c = await say('same words here', 'c');
    expect(c.getAttribute('data-cyextv-repeat')).toBe('dim');
    expect(a.querySelector('.cyextv-repeat-count')!.textContent).toBe('×3');
    await restart({ chat: { repeats: 'off' } });
    expect(document.querySelector('[data-cyextv-repeat], .cyextv-repeat-count')).toBeNull();
  });

  it('shows the copies when the first line is ignored now', async () => {
    await run(repeats, { chat: { repeats: 'count' } });
    const a = await say('same words here', 'a');
    const b = await say('same words here', 'b');
    a.setAttribute('data-cyextv-hidden', 'ignore');
    await settle();
    expect(b.hasAttribute('data-cyextv-repeat')).toBe(false);
  });
});

it('does not take lines minutes apart for similar ones', async () => {
  const o = { similar: { mode: 'hide' } };
  await run(similarMessages, o);
  await say('good morning everyone', 'a');
  clock += 60_000;
  const b = await say('good morning everyone', 'a');
  clock += 1000;
  const c = await say('good morning everyone', 'a');
  await restart({ ...o, theme: 'dark' });
  expect(b.hasAttribute('data-cyextv-similar')).toBe(false);
  expect(c.hasAttribute('data-cyextv-similar')).toBe(true);
});

describe('old lines', () => {
  it('are not counted for emote use a second time', async () => {
    await run(cleanMessages, {});
    await say('Hydra');
    clock += 1000;
    apply({ theme: 'dark' });
    vi.spyOn(app.usage!, 'enabled', 'get').mockReturnValue(true);
    const counted = vi.spyOn(app.usage!, 'observe');
    await drawn();
    expect(counted).not.toHaveBeenCalled();
    await say('Hydra again');
    expect(counted).toHaveBeenCalledTimes(1);
  });

  const alerts = { notify: { mentions: true, onlyUnfocused: true }, chat: { mentionsInbox: true } };
  it.each([
    ['badge', badgeHighlights, { ...alerts, highlight: { badges: [{ badge: 'vip', color: '', sound: true, notify: true, show: true }] } }],
    ['word', highlights, { ...alerts, chat: { ...alerts.chat, highlights: [{ pattern: 'hello', regex: false, wholeWord: true, matchCase: false, color: '#ff0000', sound: true, notify: true, show: true }] } }],
  ] as const)('of a %s rule do not alert again', async (_, f, o) => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const played = vi.fn();
    vi.stubGlobal('AudioContext', class { constructor() { played(); throw new Error('none'); } });
    await run(f, o);
    clock += 10_000;
    await say('hello', 'a', 'data-cyextv-badges="vip"');
    const notes = () => sends.filter((s) => (s as { type: string }).type === 'notify').length;
    expect([notes(), played.mock.calls.length]).toEqual([1, 1]);
    await settle(INBOX_FLUSH_MS + 100);
    expect(stored.mentions).toHaveLength(1);
    clock += 60_000;
    apply({ ...o, theme: 'dark' });
    // Drawn late (a hidden tab): past the chime's warm-up.
    clock += 10_000;
    await settle(INBOX_FLUSH_MS + 100);
    expect(document.querySelector('[data-cyextv-hl]')).not.toBeNull();
    expect([notes(), played.mock.calls.length]).toEqual([1, 1]);
    expect(stored.mentions).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

describe('changed words', () => {
  const swap = (to: string, pattern = 'secret') => ({ chat: { ignores: [{ pattern, regex: false, matchCase: false, hide: false, swap: to }] } });

  it('come back when the rule goes, around emotes too', async () => {
    await run(ignores, swap('xxx'));
    const m = await say('a secret Hydra here');
    const node = m.querySelector('.text-fragment')!.firstChild;
    expect(words(m)).toBe('a xxx Hydra here');
    await restart({});
    expect(words(m)).toBe('a secret Hydra here');
    expect(m.querySelectorAll('.cyextv-emote')).toHaveLength(1);
    expect(m.querySelector('.text-fragment')!.firstChild).toBe(node);
  });

  it('follow a rule that changed, from the words as sent', async () => {
    await run(ignores, swap('xxx'));
    const m = await say('a secret Hydra');
    await restart(swap('yyy'));
    expect(words(m)).toBe('a yyy Hydra');
    await restart(swap('zzz', 'xxx'));
    expect(words(m)).toBe('a secret Hydra');
  });

  it('never flash while another setting changes', async () => {
    await run(ignores, swap('xxx'));
    const m = await say('a secret Hydra');
    apply({ ...swap('xxx'), theme: 'dark' });
    await Promise.resolve();
    expect(words(m)).toBe('a xxx Hydra');
    await settle();
    expect(words(m)).toBe('a xxx Hydra');
  });

  it('come back when the app stops for good, but never over new ones', async () => {
    await run(ignores, swap('xxx'));
    const m = await say('a secret Hydra');
    const n = await say('secret two');
    n.querySelector('.text-fragment')!.firstChild!.nodeValue = 'new';
    app.stop({ restoreText: true });
    await settle();
    expect(m.querySelector('.text-fragment')!.innerHTML).toBe('a secret Hydra');
    expect(words(n)).toBe('new');
  });

  it('come back after cleaning, one kind at a time', async () => {
    const sent = 'zero\u200Bwidth z\u0300\u0301\u0302\u0303\u0304';
    await run(cleanMessages, { chat: { cleanInvisible: true, cleanZalgo: true } });
    const m = await say(sent);
    expect(words(m)).toBe('zerowidth z\u0300\u0301\u0302');
    await restart({ chat: { cleanInvisible: false, cleanZalgo: true } });
    expect(words(m)).toBe('zero\u200Bwidth z\u0300\u0301\u0302');
    await restart({ chat: { cleanInvisible: false, cleanZalgo: false } });
    expect(words(m)).toBe(sent);
  });
});

describe('the lines on screen', () => {
  const none: FeatureFactory = () => ({ id: 'none', enabled: () => true });
  const emote = (m: Element) => m.querySelector('.cyextv-emote');

  it('keep their emotes in place when the change has nothing to do with them', async () => {
    await run(none, {});
    const line = await say('look Hydra here');
    const before = emote(line)!;
    apply({ chat: { mentionComma: true } });
    // Before the browser could paint, and the very same picture.
    expect(emote(line)).toBe(before);
    await drawn();
    expect(emote(line)).toBe(before);
    expect(words(line)).toBe('look Hydra here');
  });

  it('are drawn anew at once when the change is about how emotes look', async () => {
    await run(none, {});
    const line = await say('look Hydra here');
    expect((emote(line) as HTMLElement).title).toContain('Hydra');
    apply({ tooltips: false });
    expect((emote(line) as HTMLElement).title).toBe('');
    expect(words(line)).toBe('look Hydra here');
  });

  it('go back to words at once when the provider is switched off', async () => {
    await run(none, {});
    const line = await say('look Hydra here');
    apply({ emotes: { '7tv': false } });
    expect(emote(line)).toBeNull();
    expect(line.querySelector('.text-fragment')!.textContent).toBe('look Hydra here');
  });

  it('get new emotes that come in after the change', async () => {
    await run(none, {});
    await say('look Hydra here');
    await restart({ chat: { mentionComma: true } });
    expect(emote(await say('Hydra again'))).not.toBeNull();
  });
});

describe('the usercard’s messages', () => {
  const openCard = async (login: string) => {
    document.querySelector('.viewer-card')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="viewer-card" data-a-target="viewer-card"><h4 class="viewer-card-header__display-name"><a href="/${login}">${login}</a></h4></div>`);
    await settle();
    return [...document.querySelectorAll('.viewer-card .cyextv-uc-text')].map((e) => e.textContent);
  };

  it('keeps every line across a settings change, once each, and drops them when switched off', async () => {
    const o = { chat: { usercardMessages: true, usercardLogs: 'off', usercardNames: false } };
    await run(usercardMessages, o);
    await say('one');
    await say('two');
    // Twitch dropped the oldest line from the page.
    list().firstElementChild!.remove();
    await restart({ ...o, theme: 'dark' });
    await restart({ ...o, theme: 'light' });
    await say('two');
    expect(await openCard('nora')).toEqual(['one', 'two', 'two']);
    await restart({ chat: { ...o.chat, usercardMessages: false } });
    await restart(o);
    expect(await openCard('nora')).toEqual(['two', 'two']);
  });
});

describe('another extension found after the first lines', () => {
  it('leaves hidden people hidden and marked words marked', async () => {
    await run(() => ignores(), { chat: { hiddenPeople: ['troll'] } });
    const m = await say('hello', 'troll');
    expect(m.dataset.cyextvHidden).toBe('ignore');
    const again = async () => {
      (app as unknown as { restart(): void }).restart();
      await settle();
      await drawn();
    };
    await again();
    expect(m.dataset.cyextvHidden).toBe('ignore');
    await run(highlights, { chat: { highlights: [{ pattern: 'Hydra', sound: true }] } });
    const h = await say('a Hydra word');
    const mark = h.dataset.cyextvHl;
    expect(mark).toBeTruthy();
    await again();
    expect(h.dataset.cyextvHl).toBe(mark);
  });
});
