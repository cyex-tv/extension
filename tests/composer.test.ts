// @vitest-environment jsdom
// Tab completion and the emote menu: ranking as a pure module, then the DOM on Twitch- and
// Kick-shaped markup (message box, button slot), including stop() cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { emoteMenu, MENU_EVENT } from '../src/features/composer';
import { panelBox, rowsOf, spanOf } from '../src/features/composer/menu';
import { INSERT_EVENT, readInsert } from '../src/features/composer/insert-event';
import { insertion, MAX_CHATTERS, tabComplete } from '../src/features/composer/tab';
import { complete, fold, rank, search, type Cand } from '../src/features/composer/rank';
import { emoteKey, Store, storeFor, USAGE_CAP } from '../src/features/composer/store';
import { shouldRun, type Feature, type FeatureContext } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import type { Emote, EmoteSet, ProviderId } from '../src/providers/types';
import { DEFAULTS, type Settings } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const emote = (name: string, provider: ProviderId = '7tv', extra: Partial<Emote> = {}): Emote => ({
  provider,
  id: `${provider}-${name}`,
  name,
  zeroWidth: false,
  animated: false,
  images: [{ scale: 1, url: `https://cdn.7tv.app/${name}/1x.webp`, width: 32, height: 32 }],
  ...extra,
});
const em = (name: string, provider?: ProviderId): Cand => ({ name, kind: 'emote', provider });
const names = (l: { name: string }[]) => l.map((c) => c.name);
const ORDER: ProviderId[] = ['cyextv', '7tv', 'bttv', 'ffz'];

describe('rank', () => {
  it('orders the seven levels', () => {
    expect(rank('Kappa', 'Kappa')).toBe(7);
    expect(rank('Kappa', 'kappa')).toBe(6);
    expect(rank('KappaPride', 'kap')).toBe(5);
    expect(rank('peepoHappy', 'happy')).toBe(4);
    expect(rank('foo_bar-baz', 'baz')).toBe(4);
    expect(rank('catJAM2', '2')).toBe(4);
    expect(rank('xcatx', 'cat')).toBe(3);
    expect(rank('peepoHappy', 'ph')).toBe(2);
    expect(rank('peepoHappy', 'pphy')).toBe(0);
    expect(rank('peepoHappy', 'pphy', true)).toBe(1);
    expect(rank('abc', '')).toBe(0);
  });

  it('folds accents both ways', () => {
    expect(fold('café')).toBe('cafe');
    expect(rank('café', 'cafe')).toBe(7);
    expect(rank('Café', 'cafe')).toBe(6);
    expect(rank('cafe', 'CAFÉ')).toBe(6);
    expect(rank('crème', 'cre')).toBe(5);
  });

  it('splits parts at case runs', () => {
    expect(rank('XMLHttpRequest', 'http')).toBe(4);
    expect(rank('XMLHttpRequest', 'xml')).toBe(5);
    expect(rank('xmlHttpRequest', 'req')).toBe(4);
  });

  it('handles unicode, emoji and very long names', () => {
    expect(rank('Привет', 'при')).toBe(5);
    expect(rank('😀smile', 'smile')).toBe(3);
    expect(rank('a'.repeat(5000) + 'Tail', 'tail')).toBe(4);
  });
});

describe('complete', () => {
  it('leads with a name equal to the typed word in any case', () => {
    expect(names(complete('kappa', [em('KappaPride'), em('Kappa'), em('KappaHD')], ORDER))[0]).toBe('Kappa');
  });

  it('prefers the same case when two names are equal in any case', () => {
    expect(names(complete('Kappa', [em('kappa'), em('Kappa')], ORDER))).toEqual(['Kappa', 'kappa']);
  });

  it('leads with the shortest name that starts with it, ties A-Z', () => {
    const r = complete('ka', [em('KappaPride'), em('Kab'), em('Kaa'), em('KappaHD')], ORDER);
    expect(names(r).slice(0, 2)).toEqual(['Kaa', 'Kab']);
  });

  it('orders the rest by rank, then A-Z without case', () => {
    const r = complete('ha', [em('xhax'), em('peepoHappy'), em('Hat'), em('hag'), em('pHa')], ORDER);
    expect(names(r)).toEqual(['hag', 'Hat', 'peepoHappy', 'pHa', 'xhax']);
  });

  it('breaks dead heats by provider order, chatters last', () => {
    const items: Cand[] = [{ name: 'Same', kind: 'chatter' }, em('Sam', 'ffz'), em('Sa', 'bttv')];
    expect(names(complete('sa', items, ORDER))).toEqual(['Sa', 'Sam', 'Same']);
    const heat = complete('b', [em('Bb', 'ffz'), em('bb', '7tv')], ORDER);
    expect(heat.map((c) => c.provider)).toEqual(['7tv', 'ffz']);
    const dup = complete('x', [em('Xx', 'ffz'), em('Xx', '7tv')], ORDER);
    expect(dup).toHaveLength(1);
  });

  it('finds by acronym, never by letters in order', () => {
    expect(names(complete('ph', [em('peepoHappy'), em('pxhx')], ORDER))).toEqual(['peepoHappy']);
    expect(complete('pphy', [em('peepoHappy')], ORDER)).toEqual([]);
  });

  it('caps at 30 and ignores an empty query', () => {
    const many = Array.from({ length: 80 }, (_, i) => em(`emote${i}`));
    expect(complete('emote', many, ORDER)).toHaveLength(30);
    expect(complete('', many, ORDER)).toEqual([]);
    expect(complete('zzz', many, ORDER)).toEqual([]);
  });

  it('finds accented names from plain letters', () => {
    expect(names(complete('cafe', [em('Café'), em('cafeteria')], ORDER))[0]).toBe('Café');
  });
});

describe('search', () => {
  it('ranks, then most used, then keeps the menu order', () => {
    const items = [{ name: 'peepoHappy' }, { name: 'pHappy' }, { name: 'happy' }, { name: 'zzhappyzz' }];
    const r = search('happy', items, (i) => (i.name === 'pHappy' ? 5 : 0));
    expect(names(r)).toEqual(['happy', 'pHappy', 'peepoHappy', 'zzhappyzz']);
  });
  it('uses the count between equal ranks', () => {
    expect(names(search('ha', [{ name: 'hab' }, { name: 'hac' }], (i) => (i.name === 'hac' ? 3 : 0)))).toEqual(['hac', 'hab']);
  });
  it('lists letters-in-order matches last', () => {
    expect(names(search('pphy', [{ name: 'peepoHappy' }, { name: 'pphy' }], () => 0))).toEqual(['pphy', 'peepoHappy']);
  });
  it('gives nothing for an empty query and caps the results', () => {
    expect(search('', [{ name: 'a' }], () => 0)).toEqual([]);
    expect(search('a', Array.from({ length: 300 }, (_, i) => ({ name: `a${i}` })), () => 0, 50)).toHaveLength(50);
  });
});

describe('insertion', () => {
  it('adds a space, and @ and a comma for a first-word chatter', () => {
    expect(insertion('Kappa', 'emote', { at: false, first: true, comma: true })).toBe('Kappa ');
    expect(insertion('nora', 'chatter', { at: false, first: false, comma: true })).toBe('nora ');
    expect(insertion('nora', 'chatter', { at: true, first: false, comma: true })).toBe('@nora ');
    expect(insertion('nora', 'chatter', { at: true, first: true, comma: true })).toBe('@nora, ');
    expect(insertion('nora', 'chatter', { at: false, first: true, comma: true })).toBe('@nora, ');
    expect(insertion('nora', 'chatter', { at: true, first: true, comma: false })).toBe('@nora ');
  });
});

const fakeArea = (init: Record<string, unknown> = {}) => {
  const data: Record<string, unknown> = { ...init };
  const area: ExtStorageArea = {
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : []).filter((k) => k in data).map((k) => [k, data[k]])),
    set: async (items) => void Object.assign(data, structuredClone(items)),
  };
  return { area, data };
};

describe('store', () => {
  it('reads saved data, toggles favourites and counts', async () => {
    const { area, data } = fakeArea({ emoteFavorites: ['7tv:a', 5], emoteUsage: { '7tv:a': 3 }, emoteMenuTab: 'bttv' });
    const s = new Store(area);
    await s.ready;
    expect(s.favorites).toEqual(['7tv:a']);
    expect(s.count('7tv:a')).toBe(3);
    expect(s.tab).toBe('bttv');
    s.toggleFavorite('7tv:b');
    s.toggleFavorite('7tv:a');
    await new Promise((r) => setTimeout(r, 0));
    expect(data.emoteFavorites).toEqual(['7tv:b']);
    s.bump('7tv:b');
    await new Promise((r) => setTimeout(r, 0));
    expect((data.emoteUsage as Record<string, number>)['7tv:b']).toBe(1);
  });

  it('keeps what another tab saved meanwhile', async () => {
    const data: Record<string, unknown> = {};
    const area = { get: async () => structuredClone(data), set: async (v: object) => void Object.assign(data, structuredClone(v)) } as unknown as ExtStorageArea;
    const [a, b] = [new Store(area), new Store(area)];
    await Promise.all([a.ready, b.ready]);
    const settled = () => new Promise((r) => setTimeout(r, 0));
    a.toggleFavorite('7tv:1');
    await settled();
    b.bump('7tv:2');
    b.bump('7tv:2');
    await settled();
    expect(data).toEqual({ emoteFavorites: ['7tv:1'], emoteUsage: { '7tv:2': 2 } });
    // Taken off in one tab, it stays off when the other writes.
    b.toggleFavorite('7tv:1');
    await settled();
    a.bump('7tv:2');
    await settled();
    expect(data).toEqual({ emoteFavorites: [], emoteUsage: { '7tv:2': 3 } });
    a.changed({ emoteFavorites: { newValue: ['ffz:9'] } });
    expect(a.isFavorite('ffz:9')).toBe(true);
  });

  it('keeps a favourite saved at the very moment another tab counts a use', async () => {
    const data: Record<string, unknown> = {};
    const area = { get: async () => structuredClone(data), set: async (v: object) => void Object.assign(data, structuredClone(v)) } as unknown as ExtStorageArea;
    const [a, b] = [new Store(area), new Store(area)];
    await Promise.all([a.ready, b.ready]);
    a.toggleFavorite('7tv:1');
    b.bump('7tv:2');
    await new Promise((r) => setTimeout(r, 0));
    expect(data).toEqual({ emoteFavorites: ['7tv:1'], emoteUsage: { '7tv:2': 1 } });
  });

  it('caps usage at 500 entries, dropping the least used', () => {
    const s = new Store(null);
    for (let i = 0; i < USAGE_CAP; i++) s.usage[`p:${i}`] = 10 + i;
    s.usage['p:low'] = 1;
    s.bump('p:new');
    expect(Object.keys(s.usage)).toHaveLength(USAGE_CAP);
    expect('p:low' in s.usage).toBe(false);
    expect(s.usage['p:new']).toBe(1);
  });

  it('shares one store per storage area', () => {
    const { area } = fakeArea();
    expect(storeFor(area)).toBe(storeFor(area));
    expect(storeFor(null)).not.toBe(storeFor(null));
  });
});

// ---- DOM ----

function setCaret(node: Node, offset: number) {
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  const r = document.createRange();
  r.setStart(node, offset);
  r.collapse(true);
  sel.addRange(r);
}

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

function makeIndex(sets: EmoteSet[]) {
  const index = new EmoteIndex(DEFAULT_ORDER);
  index.setSets(sets);
  return index;
}

const SETS: EmoteSet[] = [
  {
    provider: '7tv',
    scope: 'channel',
    emotes: [
      emote('catJAM'),
      emote('peepoHappy'),
      emote('Kappa', '7tv', { animated: true, stills: [{ scale: 1, url: 'https://cdn.7tv.app/Kappa/still.webp', width: 32, height: 32 }] }),
    ],
  },
  { provider: 'bttv', scope: 'global', emotes: [emote('KappaPride', 'bttv'), emote('monkaS', 'bttv')] },
  { provider: 'ffz', scope: 'global', emotes: [emote('ZrehplaR', 'ffz')] },
];

function context(site: Site, over: Partial<FeatureContext> = {}, settings: Settings = DEFAULTS): FeatureContext {
  return {
    doc: document,
    site,
    settings,
    index: makeIndex(SETS),
    now: () => 0,
    channel: () => ({ platform: site.platform, id: '12345678', login: 'somechannel' }),
    others: () => [],
    local: null,
    ...over,
  };
}

const settingsWith = (chat: Partial<Settings['chat']>): Settings => ({ ...DEFAULTS, chat: { ...DEFAULTS.chat, ...chat } });

const TWITCH_COMPOSER = `
<div class="chat-input"><div data-a-target="chat-input" role="textbox" contenteditable="true"><span data-slate-node="element"><span data-slate-string="true"></span></span></div></div>
<div class="buttons"><div><button data-a-target="emote-picker-button">smile</button></div></div>`;
const KICK_COMPOSER = `
<div class="composer"><div><div id="message-input" data-testid="chat-input" contenteditable="true"></div></div><div class="actions"><button>send</button></div></div>`;

function type(site: Site, text: string): { input: HTMLElement; node: Text } {
  const input = site.chatInput(document)!;
  input.replaceChildren(document.createTextNode(text));
  const node = input.firstChild as Text;
  setCaret(node, text.length);
  return { input, node };
}

const msg = (login: string, display?: string) => {
  const m = document.createElement('div');
  if (display) m.innerHTML = `<span class="chat-author__display-name">${display}</span><button title="${login}">${display}</button>`;
  return { m, info: { sender: null, login, text: '', at: 1 } };
};

describe.each([
  ['twitch', twitch, TWITCH_COMPOSER],
  ['kick', kick, KICK_COMPOSER],
] as const)('tab completion on %s', (_n, site, html) => {
  let f: Feature;
  const say = (login: string, display?: string) => {
    const { m, info } = msg(login, display);
    f.message!(m, info);
  };
  beforeEach(() => {
    document.body.innerHTML = html;
    f = tabComplete();
  });
  afterEach(() => f.stop?.());

  it('completes the last word and keeps the rest', () => {
    f.start!(context(site));
    const { input } = type(site, 'hello cat');
    const e = press(input, 'Tab');
    expect(e.defaultPrevented).toBe(true);
    expect(input.textContent).toBe('hello catJAM ');
  });

  it('cycles with Tab, goes back with Shift+Tab, wraps, and any other key ends the cycle', () => {
    f.start!(context(site));
    const { input } = type(site, 'kap');
    press(input, 'Tab');
    expect(input.textContent).toBe('Kappa ');
    press(input, 'Tab');
    expect(input.textContent).toBe('KappaPride ');
    press(input, 'Tab');
    expect(input.textContent).toBe('Kappa ');
    press(input, 'Tab', { shiftKey: true });
    expect(input.textContent).toBe('KappaPride ');
    // Shift alone is not "another key"
    press(input, 'Shift');
    press(input, 'Tab');
    expect(input.textContent).toBe('Kappa ');
    // a letter ends the cycle; the next Tab completes the new word
    press(input, 'x');
    const node = input.lastChild as Text;
    node.data += 'cat';
    setCaret(node, node.length);
    press(input, 'Tab');
    expect(input.textContent).toContain('catJAM');
  });

  it('keeps an exact emote on the first Tab, then cycles', () => {
    f.start!(context(site));
    const { input } = type(site, 'Kappa');
    press(input, 'Tab');
    expect(input.textContent).toBe('Kappa ');
    press(input, 'Tab');
    expect(input.textContent).toBe('KappaPride ');
  });

  it('after @ offers only chatters and keeps the @', () => {
    f.start!(context(site));
    say('katsu');
    say('nora_byte');
    const { input } = type(site, 'hi @ka');
    press(input, 'Tab');
    expect(input.textContent).toBe('hi @katsu ');
    type(site, '@cat'); // an emote name, but no chatter matches
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
  });

  it('offers chatters among emotes without @', () => {
    f.start!(context(site));
    say('monkey_joe');
    const { input } = type(site, 'monk');
    press(input, 'Tab');
    expect(input.textContent).toBe('monkaS ');
    press(input, 'Tab');
    expect(input.textContent).toBe('monkey_joe ');
  });

  it('writes @name, for a chatter first in the message with mentionComma', () => {
    f.start!(context(site, {}, settingsWith({ mentionComma: true })));
    say('zebra');
    const { input } = type(site, 'zeb');
    press(input, 'Tab');
    expect(input.textContent).toBe('@zebra, ');
    const second = type(site, 'hey zeb');
    press(second.input, 'Tab');
    expect(second.input.textContent).toBe('hey zebra ');
  });

  it('uses the display name when it is the login in other letters', () => {
    f.start!(context(site));
    say('nora_byte', 'Nora_Byte');
    const { input } = type(site, 'nora');
    press(input, 'Tab');
    expect(input.textContent).toBe('Nora_Byte ');
  });

  it('leaves Tab to the site with no candidate or an empty word', () => {
    f.start!(context(site));
    let { input } = type(site, 'qqqq');
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
    ({ input } = type(site, 'hello '));
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
    ({ input } = type(site, ''));
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
  });

  it('ignores Tab outside the message box and with modifiers', () => {
    f.start!(context(site));
    const { input } = type(site, 'cat');
    expect(press(document.body, 'Tab').defaultPrevented).toBe(false);
    expect(press(input, 'Tab', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(input.textContent).toBe('cat');
  });

  it('keeps at most 500 chatters, the most recent', () => {
    f.start!(context(site));
    for (let i = 0; i < MAX_CHATTERS + 20; i++) say(`user${i}x`);
    const { input } = type(site, 'user0x');
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
    type(site, 'user519x');
    expect(press(input, 'Tab').defaultPrevented).toBe(true);
  });

  it('counts the emote picked when the cycle ends', () => {
    const { area } = fakeArea();
    f.start!(context(site, { local: area }));
    const { input } = type(site, 'cat');
    press(input, 'Tab');
    press(input, 'x');
    expect(storeFor(area).count(emoteKey(emote('catJAM')))).toBe(1);
  });

  it('removes its listener on stop', () => {
    f.start!(context(site));
    f.stop!();
    const { input } = type(site, 'cat');
    expect(press(input, 'Tab').defaultPrevented).toBe(false);
    expect(input.textContent).toBe('cat');
  });
});

describe('tab completion in Kick’s editor', () => {
  /** Kick's box: the page script's part is played by `take`, which answers when it took the text. */
  const lexical = (html: string) => {
    document.body.innerHTML = `<div id="channel-chatroom"><div data-testid="chat-input" data-lexical-editor="true" contenteditable="true"><p>${html}</p></div></div>`;
    const texts = document.querySelectorAll('[data-lexical-text]');
    const node = texts[texts.length - 1]!.firstChild as Text;
    setCaret(node, node.length);
    return document.querySelector<HTMLElement>('[data-testid="chat-input"]')!;
  };
  const word = (t: string) => `<span data-lexical-text="true">${t}</span>`;
  const own = (name: string) => `<div data-lexical-decorator="true"><img data-emote-id="1" data-emote-name="${name}"></div>`;
  let asked: { text: string; replace: unknown }[] = [];
  let taken = true;
  const take = (e: Event) => {
    asked.push(readInsert((e as CustomEvent<unknown>).detail)!);
    if (taken) e.preventDefault();
  };
  let f: Feature;
  beforeEach(() => {
    asked = [];
    taken = true;
    document.addEventListener(INSERT_EVENT, take);
    f = tabComplete();
    f.start!(context(kick));
  });
  afterEach(() => {
    document.removeEventListener(INSERT_EVENT, take);
    f.stop!();
  });

  it('hands the first word over as one replacement, and types nothing itself', () => {
    const box = lexical(word('kap'));
    expect(press(box, 'Tab').defaultPrevented).toBe(true);
    expect(asked).toMatchObject([{ text: 'Kappa ', replace: 3 }]);
    expect(box.textContent).toBe('kap');
  });

  it('writes nothing when the editor declines, and leaves the key to Kick', () => {
    taken = false;
    const box = lexical(word('hi kap'));
    expect(press(box, 'Tab').defaultPrevented).toBe(false);
    expect(asked).toHaveLength(1);
    expect(box.textContent).toBe('hi kap');
  });

  it('goes on cycling after Kick made its own emote of the name', () => {
    const box = lexical(word('hi kap'));
    press(box, 'Tab');
    box.querySelector('p')!.innerHTML = word('hi ') + own('Kappa') + word(' ');
    const node = box.querySelectorAll('[data-lexical-text]')[1]!.firstChild as Text;
    setCaret(node, 1);
    press(box, 'Tab');
    expect(asked[1]).toMatchObject({ text: 'KappaPride ', replace: 'Kappa '.length });
  });
});

describe('tab completion in a textarea', () => {
  const textareaSite: Site = { ...twitch, chatInput: (doc) => doc.querySelector<HTMLElement>('textarea') };
  afterEach(() => (document.body.innerHTML = ''));
  it('replaces at the caret and sends an input event', () => {
    document.body.innerHTML = '<textarea></textarea>';
    const f = tabComplete();
    f.start!(context(textareaSite));
    const ta = document.querySelector('textarea')!;
    ta.value = 'yo cat and more';
    ta.setSelectionRange(6, 6);
    let inputs = 0;
    ta.addEventListener('input', () => inputs++);
    press(ta, 'Tab');
    expect(ta.value).toBe('yo catJAM  and more');
    expect(ta.selectionStart).toBe(10);
    expect(inputs).toBe(1);
    f.stop!();
  });
});

describe('emote menu', () => {
  let f: Feature;
  const panel = () => document.querySelector('.cyextv-em') as HTMLElement | null;
  const cellEls = () => [...document.querySelectorAll<HTMLElement>('.cyextv-em-cell')];
  const cellNames = () => cellEls().map((c) => c.getAttribute('aria-label'));
  const tabEls = () => [...document.querySelectorAll<HTMLElement>('.cyextv-em-tab')];
  const titles = () => [...document.querySelectorAll('.cyextv-em-title')].map((t) => t.textContent);
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const toggle = (detail?: { open?: boolean }) => document.dispatchEvent(new CustomEvent(MENU_EVENT, { detail }));
  const cell = (name: string) => cellEls().find((c) => c.getAttribute('aria-label') === name)!;
  const searchFor = (q: string) => {
    const box = document.querySelector<HTMLInputElement>('.cyextv-em-search')!;
    box.value = q;
    box.dispatchEvent(new Event('input'));
    return box;
  };

  beforeEach(() => {
    document.body.innerHTML = TWITCH_COMPOSER;
    f = emoteMenu();
  });
  afterEach(() => f.stop?.());

  it('centers an offset Twitch picker once and clears the offset for multiline messages', () => {
    let resize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect = disconnect;
    });
    try {
      f.start!(context(twitch));
      const btn = document.querySelector<HTMLButtonElement>('.cyextv-em-btn')!;
      const input = twitch.chatInput(document)!;
      let height = 20;
      input.getBoundingClientRect = () => ({ top: 10, height } as DOMRect);
      btn.getBoundingClientRect = () => ({ top: btn.style.translate ? 5 : 0, height: 30 } as DOMRect);
      resize();
      expect(btn.style.translate).toBe('0 5px');
      resize();
      expect(btn.style.translate).toBe('0 5px');
      height = 60;
      resize();
      expect(btn.style.translate).toBe('');
      f.stop!();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('puts the button before the site slot and styles it once', () => {
    f.start!(context(twitch));
    const btn = document.querySelector<HTMLButtonElement>('.cyextv-em-btn')!;
    expect(btn.nextElementSibling).toBe(twitch.inputButtonSlot(document));
    expect(btn.title).toBe('Emotes (Alt+E)');
    expect(document.querySelectorAll('#cyextv-emoteMenu')).toHaveLength(1);
  });

  it('puts the button back after the site re-renders it away', async () => {
    f.start!(context(twitch));
    document.querySelector('.cyextv-em-btn')!.remove();
    await new Promise((r) => setTimeout(r, 1100));
    expect(document.querySelectorAll('.cyextv-em-btn')).toHaveLength(1);
  });

  it('opens on click with Favorites, then a tab per provider that has emotes', () => {
    f.start!(context(twitch));
    document.querySelector<HTMLElement>('.cyextv-em-btn')!.click();
    expect(panel()).not.toBeNull();
    expect(tabEls().map((t) => t.textContent)).toEqual(['★', '7TV', 'BTTV', 'FFZ']);
    expect(tabEls().map((t) => t.getAttribute('aria-label'))).toEqual(['Favorites', '7TV', 'BetterTTV', 'FrankerFaceZ']);
    expect(document.activeElement).toBe(document.querySelector('.cyextv-em-search'));
    expect(document.querySelector('.cyextv-em-search')!.getAttribute('placeholder')).toBe('Find an emote');
  });

  it('shows Channel and Global sections inside a provider tab and remembers the tab', async () => {
    const { area, data } = fakeArea();
    f.start!(context(twitch, { local: area }));
    toggle();
    tabEls()[1]!.click();
    expect(cellNames()).toEqual(['catJAM', 'peepoHappy', 'Kappa']);
    expect(titles()).toEqual(['Channel']);
    expect(data.emoteMenuTab).toBe('7tv');
    tabEls()[2]!.click();
    expect(titles()).toEqual(['Global']);
    toggle({ open: false });
    expect(panel()).toBeNull();
    toggle({ open: true });
    await flush();
    expect(document.querySelector('.cyextv-em-tab[aria-selected="true"]')!.textContent).toBe('BTTV');
  });

  it('toggles with the event', () => {
    f.start!(context(twitch));
    toggle();
    expect(panel()).not.toBeNull();
    toggle();
    expect(panel()).toBeNull();
  });

  it('uses the still picture when animations are not on, and loads lazily', () => {
    f.start!(context(twitch, {}, { ...DEFAULTS, animations: 'off' }));
    toggle();
    tabEls()[1]!.click();
    const img = document.querySelector<HTMLImageElement>('.cyextv-em-cell[aria-label="Kappa"] img')!;
    expect(img.src).toContain('still.webp');
    expect(img.loading).toBe('lazy');
  });

  it('searches with letters in order and Enter inserts the first match', () => {
    f.start!(context(twitch));
    const { input } = type(twitch, 'hi');
    toggle();
    searchFor('kappa');
    expect(cellNames()).toEqual(['Kappa', 'KappaPride']);
    searchFor('pphy');
    expect(cellNames()).toEqual(['peepoHappy']);
    const box = searchFor('kappa');
    press(box, 'Enter');
    expect(input.textContent).toBe('hi Kappa ');
    expect(panel()).toBeNull();
  });

  it('says so when nothing matches, and shows only Favorites for an empty channel', () => {
    f.start!(context(twitch));
    toggle();
    searchFor('zzzzqq');
    expect(document.querySelector('.cyextv-em-empty')!.textContent).toBe('No emote matches.');
    f.stop!();
    f = emoteMenu();
    f.start!(context(twitch, { index: makeIndex([]) }));
    toggle();
    expect(tabEls().map((t) => t.textContent)).toEqual(['★']);
  });

  it('inserts on click with a leading space only when needed, and counts usage', () => {
    const { area } = fakeArea();
    f.start!(context(twitch, { local: area }));
    const { input } = type(twitch, 'hello');
    toggle();
    tabEls()[1]!.click();
    cell('catJAM').click();
    expect(input.textContent).toBe('hello catJAM ');
    expect(storeFor(area).count('7tv:7tv-catJAM')).toBe(1);
    expect(panel()).toBeNull();
    type(twitch, 'hello ');
    toggle();
    tabEls()[1]!.click();
    cell('Kappa').click();
    expect(input.textContent).toBe('hello Kappa ');
  });

  it('toggles a favourite on right-click and lists it first, then Most used by count', async () => {
    const { area, data } = fakeArea();
    f.start!(context(twitch, { local: area }));
    toggle();
    tabEls()[1]!.click();
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    cell('peepoHappy').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(data.emoteFavorites).toEqual(['7tv:7tv-peepoHappy']));
    expect(titles()).toEqual(['Favorites', 'Channel']);
    tabEls()[0]!.click();
    expect(cellNames()).toEqual(['peepoHappy']);
    storeFor(area).bump('bttv:bttv-monkaS');
    storeFor(area).bump('bttv:bttv-monkaS');
    storeFor(area).bump('7tv:7tv-catJAM');
    tabEls()[0]!.click();
    expect(titles()).toEqual(['Favorites', 'Most used']);
    expect(cellNames()).toEqual(['peepoHappy', 'monkaS', 'catJAM']);
    cellEls()[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(data.emoteFavorites).toEqual([]));
  });

  const line = () => document.querySelector<HTMLElement>('.cyextv-em-sync');
  const synced = (phase: string) => vi.fn(async (_message: unknown): Promise<unknown> => ({ phase }));

  it('offers sync in the Favorites tab until it is dismissed for good', async () => {
    const { area, data } = fakeArea();
    const send = synced('off');
    f.start!(context(twitch, { local: area, send }));
    await flush();
    toggle();
    tabEls()[0]!.click();
    await vi.waitFor(() => expect(line()).not.toBeNull());
    expect(send).toHaveBeenCalledWith({ type: 'favorites-sync', action: 'refresh' });
    tabEls()[1]!.click();
    expect(line()).toBeNull();
    tabEls()[0]!.click();
    line()!.querySelector('button')!.click();
    expect(send).toHaveBeenCalledWith({ type: 'open-page', page: 'options.html#writing/emote-menu' });
    toggle();
    tabEls()[0]!.click();
    line()!.querySelectorAll('button')[1]!.click();
    expect(line()).toBeNull();
    expect(data.favoritesSyncHint).toBe(false);
    f.stop!();
    f = emoteMenu();
    f.start!(context(twitch, { local: area, send }));
    await flush();
    toggle();
    tabEls()[0]!.click();
    await flush();
    expect(line()).toBeNull();
  });

  it('says nothing about sync once connected', async () => {
    f.start!(context(twitch, { local: fakeArea().area, send: synced('connected') }));
    await flush();
    toggle();
    tabEls()[0]!.click();
    await flush();
    expect(line()).toBeNull();
  });

  it('redraws tiles a sync changed, without moving any under the pointer', async () => {
    vi.useFakeTimers();
    try {
      const { area } = fakeArea();
      f.start!(context(twitch, { local: area }));
      toggle();
      tabEls()[0]!.click();
      const pulled = (keys: string[]) => storeFor(area).changed({ emoteFavorites: { newValue: keys } });
      pulled(['7tv:7tv-catJAM']);
      await vi.advanceTimersByTimeAsync(1100);
      expect(cellNames()).toEqual(['catJAM']);
      panel()!.dispatchEvent(new MouseEvent('mouseenter'));
      pulled(['bttv:bttv-monkaS']);
      await vi.advanceTimersByTimeAsync(1100);
      expect(cellNames()).toEqual(['catJAM']);
      expect(cell('catJAM').classList.contains('cyextv-em-fav')).toBe(false);
      panel()!.dispatchEvent(new MouseEvent('mouseleave'));
      expect(cellNames()).toEqual(['monkaS']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sets the opposite of what the tile showed', () => {
    const { area } = fakeArea();
    f.start!(context(twitch, { local: area }));
    toggle();
    tabEls()[1]!.click();
    // A sync made it a favorite after the tile was drawn without the star.
    storeFor(area).changed({ emoteFavorites: { newValue: ['7tv:7tv-peepoHappy'] } });
    cell('peepoHappy').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(storeFor(area).isFavorite('7tv:7tv-peepoHappy')).toBe(true);
  });

  it('opens on emotes while nothing is used yet, and explains the empty Favorites tab', () => {
    f.start!(context(twitch));
    toggle();
    expect(cellEls().length).toBeGreaterThan(0);
    expect(tabEls()[1]!.getAttribute('aria-selected')).toBe('true');
    tabEls()[0]!.click();
    expect(document.querySelector('.cyextv-em-empty')!.textContent).toContain('Right-click');
  });

  const picked = () => document.querySelector('.cyextv-em-tab[aria-selected="true"]')?.textContent ?? null;
  const many = (provider: ProviderId, scope: 'channel' | 'global', n: number): EmoteSet => ({ provider, scope, emotes: Array.from({ length: n }, (_, i) => emote(`${provider}${scope}${i}`, provider)) });

  it('opens where the channel has the most emotes, not on the first provider', () => {
    f.start!(context(twitch, { index: makeIndex([many('cyextv', 'global', 9), many('bttv', 'channel', 2), many('7tv', 'channel', 5)]) }));
    toggle();
    expect(picked()).toBe('7TV');
  });

  it('opens on the tab or the emotes saved, but only when they have something to show here', async () => {
    const index = makeIndex([many('bttv', 'channel', 2), many('7tv', 'channel', 5)]);
    const openWith = async (data: Record<string, unknown>) => {
      f.stop!();
      f = emoteMenu();
      f.start!(context(twitch, { index, local: fakeArea(data).area }));
      toggle();
      await flush();
      return picked();
    };
    expect(await openWith({ emoteMenuTab: 'bttv' })).toBe('BTTV');
    expect(await openWith({ emoteMenuTab: 'ffz' })).toBe('7TV');
    expect(await openWith({ emoteMenuTab: 'fav' })).toBe('7TV');
    expect(await openWith({ emoteFavorites: ['ffz:gone'] })).toBe('7TV');
    expect(await openWith({ emoteFavorites: ['bttv:bttv-bttvchannel0'] })).toBe('★');
    expect(await openWith({ emoteUsage: { 'bttv:bttv-bttvchannel0': 2 } })).toBe('★');
  });

  it('shows no tab as picked while searching, and a tab picked then ends the search', () => {
    f.start!(context(twitch));
    toggle();
    const box = searchFor('kappa');
    expect(picked()).toBeNull();
    // Still one Tab stop.
    expect(tabEls().filter((t) => t.tabIndex === 0)).toHaveLength(1);
    searchFor('');
    expect(picked()).toBe('7TV');
    searchFor('kappa');
    tabEls()[2]!.click();
    expect(box.value).toBe('');
    expect(picked()).toBe('BTTV');
    expect(titles()).toEqual(['Global']);
  });

  it('shows the emote pointed at or focused, with its set and provider, in one fixed place', () => {
    vi.useFakeTimers();
    try {
      f.start!(context(twitch));
      toggle();
      const view = document.querySelector<HTMLElement>('.cyextv-em-view')!;
      const text = () => [view.querySelector('.cyextv-em-name')!.textContent, view.querySelector('.cyextv-em-from')!.textContent];
      expect(view.hasAttribute('data-empty')).toBe(true);
      expect(text()[1]).toContain('Right-click');
      cell('catJAM').querySelector('img')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(view.hasAttribute('data-empty')).toBe(false);
      expect(text()).toEqual(['catJAM', 'Channel · 7TV']);
      expect(view.querySelector('img')!.src).toContain('/catJAM/');
      cell('peepoHappy').focus();
      expect(text()[0]).toBe('peepoHappy');
      // No second name from the browser over the preview.
      expect(cellEls().every((c) => !c.title)).toBe(true);
      // The space is the panel's own, whatever it holds.
      const css = document.getElementById('cyextv-emoteMenu')!.textContent!;
      expect(css).toMatch(/\.cyextv-em-view\{flex:none;[^}]*height:72px/);
      // A search shows what Enter puts in.
      searchFor('monka');
      expect(text()).toEqual(['monkaS', 'Global · BetterTTV']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the first result in the preview while the pointer only rests over the results', () => {
    f.start!(context(twitch));
    toggle();
    const name = () => document.querySelector('.cyextv-em-name')!.textContent;
    const point = (type: string, on: string, x: number) =>
      cell(on).dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 9 }));
    point('mouseover', 'catJAM', 5);
    expect(name()).toBe('catJAM');
    searchFor('p');
    const first = name();
    const other = cellEls().map((c) => c.getAttribute('aria-label')!).find((n) => n !== first)!;
    point('mouseover', other, 5);
    point('mousemove', other, 5);
    expect(name()).toBe(first);
    point('mousemove', other, 6);
    expect(name()).toBe(other);
  });

  // Twitch's box as measured on 2026/12/24 in a chat without an emote button of its own.
  const NO_PICKER = '<div class="chat-input__textarea"><div class="chat-wysiwyg-input-box"><div style="padding-inline: 10px 35px;"><div data-a-target="chat-input" role="textbox" contenteditable="true"></div></div></div><div class="end"><div class="row"><div class="cheer"><div><button data-a-target="bits-button">c</button></div></div></div></div></div>';

  it('has its button beside Cheer where Twitch shows no emote button', () => {
    document.body.innerHTML = NO_PICKER;
    f.start!(context(twitch));
    const btn = document.querySelector('.cyextv-em-btn')!;
    expect(btn.parentElement!.className).toBe('row');
    expect(btn.nextElementSibling!.className).toBe('cheer');
    toggle();
    expect(panel()).not.toBeNull();
  });

  it('has its button below the box where Twitch shows neither an emote button nor Cheer', () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = '<div class="chat-input__textarea"><div data-a-target="chat-input" role="textbox" contenteditable="true"></div></div><div class="chat-input__buttons-container"><div class="gear"><button data-a-target="chat-settings">s</button></div></div>';
      f.start!(context(twitch));
      // Twitch draws its own buttons a moment after the box: ours must not show below first and then jump.
      vi.advanceTimersByTime(4000);
      expect(document.querySelector('.cyextv-em-btn')).toBeNull();
      vi.advanceTimersByTime(4000);
      const btn = document.querySelector('.cyextv-em-btn')!;
      expect(btn.nextElementSibling!.className).toBe('gear');
      // Our settings button goes right before the gear: neither pushes the other away.
      const settings = document.createElement('div');
      settings.id = 'cyextv-menu-button';
      document.querySelector('.gear')!.before(settings);
      vi.advanceTimersByTime(5000);
      expect([...btn.parentElement!.children].map((e) => e.id || e.className)).toEqual(['cyextv-em-btn', 'cyextv-menu-button', 'gear']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the text of a message clear of the buttons in the box', () => {
    let resized = () => {};
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized = cb; } observe() {} disconnect() {} });
    try {
      document.body.innerHTML = NO_PICKER;
      f.start!(context(twitch));
      document.querySelector('.chat-input__textarea')!.getBoundingClientRect = () => ({ right: 332 }) as DOMRect;
      document.querySelector('.row')!.getBoundingClientRect = () => ({ left: 264 }) as DOMRect;
      resized();
      const root = document.documentElement;
      expect(root.style.getPropertyValue('--cyextv-buttons')).toBe('72px');
      expect(getComputedStyle(document.querySelector('.chat-wysiwyg-input-box > div')!).getPropertyPriority('padding-inline-end')).toBe('important');
      f.stop!();
      expect(root.style.getPropertyValue('--cyextv-buttons')).toBe('');
      expect('cyextvButtons' in root.dataset).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('with a thousand emotes', () => {
    const many = Array.from({ length: 1000 }, (_, i) => emote(`emote${i}`));
    const start = () => {
      f.start!(context(twitch, { index: makeIndex([{ provider: '7tv', scope: 'channel', emotes: many }, { provider: '7tv', scope: 'global', emotes: [emote('last')] }]) }));
      toggle();
    };
    const all = [...many.map((e) => e.name), 'last'];
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('draws what is visible at once and the rest after, in order', () => {
      start();
      expect(cellEls().length).toBeLessThan(200);
      expect(titles()).toEqual(['Channel', 'Global']);
      vi.advanceTimersByTime(1000);
      expect(cellNames()).toEqual(all);
    });

    it('has the full height from the start, so the scroll bar stays put', () => {
      const real = window.getComputedStyle.bind(window);
      const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((e, p) =>
        e.classList.contains('cyextv-em-grid') ? ({ gridTemplateColumns: Array(10).fill('37.6px').join(' ') } as CSSStyleDeclaration) : real(e, p));
      try {
        start();
        const grid = () => document.querySelectorAll<HTMLElement>('.cyextv-em-grid');
        expect([...grid()].map((g) => g.style.minHeight)).toEqual([`${100 * 38 - 2}px`, '36px']);
        vi.advanceTimersByTime(1000);
        expect([...grid()].map((g) => g.style.minHeight)).toEqual(['', '']);
      } finally {
        spy.mockRestore();
      }
    });

    it('has them all as soon as it is scrolled or an arrow key moves between them', () => {
      start();
      document.querySelector('.cyextv-em-body')!.dispatchEvent(new Event('scroll'));
      expect(cellNames()).toEqual(all);
      toggle();
      toggle();
      const at = cellEls().at(-1)!;
      expect(cellEls().length).toBeLessThan(200);
      at.focus();
      at.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(document.activeElement!.getAttribute('aria-label')).toBe(all[all.indexOf(at.getAttribute('aria-label')!) + 1]);
      expect(cellNames()).toEqual(all);
    });

    it('puts nothing of the old tab into a search or another tab', () => {
      start();
      searchFor('last');
      vi.advanceTimersByTime(1000);
      expect(cellNames()).toEqual(['last']);
    });
  });

  it('counts the rows of a grid the way the browser fills it', () => {
    expect(rowsOf([], 8)).toBe(0);
    expect(rowsOf(Array(16).fill(1), 8)).toBe(2);
    // The wide one doesn't fit in what is left of the first row, and the gap stays empty.
    expect(rowsOf([1, 1, 1, 1, 1, 1, 3, 1], 8)).toBe(2);
    expect(rowsOf([4, 4, 4], 6)).toBe(3);
  });

  it('holds the place of a picture until it has loaded or failed', () => {
    f.start!(context(twitch));
    toggle();
    const [a, b] = cellEls();
    expect(cellEls().every((c) => 'wait' in c.dataset)).toBe(true);
    a!.querySelector('img')!.dispatchEvent(new Event('load'));
    b!.querySelector('img')!.dispatchEvent(new Event('error'));
    expect([a, b, cellEls()[2]].map((c) => 'wait' in c!.dataset)).toEqual([false, false, true]);
    const css = document.getElementById('cyextv-emoteMenu')!.textContent!;
    // Laid over the cell, so nothing changes its size.
    expect(css).toMatch(/\.cyextv-em-cell\[data-wait\]::before\{content:"";position:absolute;[^}]*background:var\(--cx-raised\)/);
  });

  it('has a real focus ring on the search field', () => {
    f.start!(context(twitch));
    const css = document.getElementById('cyextv-emoteMenu')!.textContent!;
    expect(css).toMatch(/\.cyextv-em-search:focus\{[^}]*outline:2px solid/);
    expect(css).not.toMatch(/\.cyextv-em-search\{[^}]*outline:none/);
  });

  it('gives a wide emote more columns, up to four', () => {
    const at = (width: number, height = 32) => spanOf([{ scale: 1, url: '', width, height }]);
    expect([at(32), at(40), at(64), at(96), at(400), at(20), at(0)]).toEqual([1, 1, 2, 3, 4, 1, 1]);
    expect(spanOf(undefined)).toBe(1);
    const wide = emote('Wide', '7tv', { images: [{ scale: 1, url: 'https://cdn.7tv.app/w/1x.webp', width: 96, height: 32 }] });
    f.start!(context(twitch, { index: makeIndex([{ provider: '7tv', scope: 'channel', emotes: [wide, emote('Square')] }]) }));
    toggle();
    expect(cell('Wide').style.gridColumn).toContain('span 3');
    expect(cell('Square').style.gridColumn).toBe('');
  });

  it('sits on the edges of the message box and inside the window', () => {
    const view = { width: 1920, height: 1080 };
    expect(panelBox({ left: 1589, right: 1912, top: 936 }, view)).toEqual({ left: 1589, top: 470, width: 323, height: 460 });
    // A popout chat as wide as a screen, one narrower than the panel, and one with little room.
    expect(panelBox({ left: 8, right: 1912, top: 936 }, view)).toMatchObject({ left: 1492, width: 420 });
    expect(panelBox({ left: 8, right: 252, top: 600 }, { width: 260, height: 700 })).toMatchObject({ left: 8, width: 244 });
    expect(panelBox({ left: 8, right: 332, top: 330 }, { width: 340, height: 420 })).toMatchObject({ top: 8, height: 316 });
    expect(panelBox({ left: 8, right: 332, top: 120 }, { width: 340, height: 200 })).toMatchObject({ top: 8, height: 184 });
    expect(panelBox(null, view)).toMatchObject({ width: 280, left: 1632 });
  });

  it('moves along when the window changes, and stops listening once closed', () => {
    f.start!(context(twitch));
    const input = twitch.chatInput(document)!;
    let right = 900;
    let box: Element = input;
    const btn = document.querySelector('.cyextv-em-btn')!;
    while (!box.contains(btn)) box = box.parentElement!;
    box.getBoundingClientRect = () => ({ left: right - 324, right, top: 700, width: 324 }) as DOMRect;
    toggle();
    const p = panel()!;
    expect(p.style.left).toBe('576px');
    right = 700;
    window.dispatchEvent(new Event('resize'));
    expect(p.style.left).toBe('376px');
    toggle();
    right = 600;
    window.dispatchEvent(new Event('resize'));
    expect(p.style.left).toBe('376px');
  });

  it('moves in the grid with arrows and closes on Escape', () => {
    f.start!(context(twitch));
    const { input } = type(twitch, '');
    toggle();
    tabEls()[1]!.click();
    const box = document.querySelector<HTMLInputElement>('.cyextv-em-search')!;
    press(box, 'ArrowDown');
    const cells = cellEls();
    expect(document.activeElement).toBe(cells[0]);
    press(cells[0]!, 'ArrowRight');
    expect(document.activeElement).toBe(cells[1]);
    press(cells[1]!, 'ArrowLeft');
    expect(document.activeElement).toBe(cells[0]);
    press(cells[0]!, 'ArrowUp');
    expect(document.activeElement).toBe(box);
    expect(press(box, 'Escape').defaultPrevented).toBe(true);
    expect(panel()).toBeNull();
    expect(input.textContent).toBe('');
  });

  it('has three Tab stops, round and round: the search box, the tab picked and the emotes', () => {
    f.start!(context(twitch));
    toggle();
    tabEls()[1]!.click();
    const box = document.querySelector<HTMLInputElement>('.cyextv-em-search')!;
    expect(tabEls().map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1]);
    box.focus();
    for (const next of [() => tabEls()[1], () => cellEls()[0], () => box]) {
      expect(press(document.activeElement!, 'Tab').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(next());
    }
    press(box, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(cellEls()[0]);
    expect(panel()).not.toBeNull();
  });

  it('moves between its tabs with the arrows, Home and End, and keeps focus on the tab', () => {
    f.start!(context(twitch));
    toggle();
    tabEls()[0]!.click();
    tabEls()[0]!.focus();
    for (const [key, at] of [['ArrowRight', 1], ['ArrowLeft', 0], ['ArrowLeft', 3], ['ArrowRight', 0], ['End', 3], ['Home', 0]] as const) {
      press(document.activeElement!, key);
      expect(document.activeElement).toBe(tabEls()[at]);
      expect(tabEls()[at]!.getAttribute('aria-selected')).toBe('true');
    }
  });

  it('gives focus back to what had it before: the button that opened it, or the message box', () => {
    f.start!(context(twitch));
    const btn = document.querySelector<HTMLButtonElement>('.cyextv-em-btn')!;
    btn.focus();
    btn.click();
    press(document.activeElement!, 'Escape');
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(btn);
    const input = type(twitch, 'hi').input;
    input.tabIndex = 0;
    input.focus();
    toggle();
    expect(document.activeElement).not.toBe(input);
    press(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(input);
  });

  it('gives focus to its button on Escape when nothing, or something else on the page, had it', () => {
    f.start!(context(twitch));
    const btn = document.querySelector<HTMLButtonElement>('.cyextv-em-btn')!;
    const link = document.body.appendChild(document.createElement('button'));
    // The mouse leaves focus where it was (the button's mousedown is ours).
    for (const before of [() => (document.activeElement as HTMLElement).blur(), () => link.focus()]) {
      before();
      btn.click();
      press(document.activeElement!, 'Escape');
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(btn);
    }
    // Opened with the shortcut, and what had focus is gone.
    link.focus();
    toggle();
    link.remove();
    press(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(btn);
  });

  it('marks the picked tab with the system colors in forced colors', () => {
    f.start!(context(twitch));
    expect(document.getElementById('cyextv-emoteMenu')!.textContent).toMatch(/@media \(forced-colors:active\)\{\.cyextv-em-tab\[aria-selected="true"\]\{forced-color-adjust:none;background:Highlight;color:HighlightText\}/);
  });

  it('inserts the focused emote on click via keyboard activation target', () => {
    f.start!(context(twitch));
    const { input } = type(twitch, '');
    toggle();
    tabEls()[1]!.click();
    cellEls()[1]!.click();
    expect(input.textContent).toBe('peepoHappy ');
  });

  it('closes on an outside click and when the channel changes', async () => {
    let id = '12345678';
    f.start!(context(twitch, { channel: () => ({ platform: 'twitch', id, login: 'a' }) }));
    toggle();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel()).toBeNull();
    toggle();
    panel()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel()).not.toBeNull();
    id = '87654321';
    await new Promise((r) => setTimeout(r, 1100));
    expect(panel()).toBeNull();
  });

  it('works on Kick markup too', () => {
    document.body.innerHTML = KICK_COMPOSER;
    f.start!(context(kick));
    const btn = document.querySelector('.cyextv-em-btn')!;
    expect(btn.nextElementSibling).toBe(document.querySelector('.actions'));
    expect(kick.inputButtonSlot(document)).toBe(btn);
    f.stop!();
    f.start!(context(kick));
    expect(document.querySelectorAll('.cyextv-em-btn')).toHaveLength(1);
    const { input } = type(kick, 'x');
    toggle();
    press(searchFor('cat'), 'Enter');
    expect(input.textContent).toBe('x catJAM ');
  });

  it('cleans up on stop', () => {
    f.start!(context(twitch));
    toggle();
    f.stop!();
    expect(panel()).toBeNull();
    expect(document.querySelector('.cyextv-em-btn')).toBeNull();
    expect(document.getElementById('cyextv-emoteMenu')).toBeNull();
    toggle();
    expect(panel()).toBeNull();
  });

  it('stays off when switched off or when another extension has the feature', () => {
    expect(shouldRun(f, settingsWith({ emoteMenu: false }), [])).toBe(false);
    expect(shouldRun(f, DEFAULTS, ['7tv'])).toBe(false);
    expect(shouldRun(tabComplete(), DEFAULTS, ['ffz'])).toBe(false);
    expect(shouldRun(tabComplete(), DEFAULTS, [])).toBe(true);
  });
});

describe('EmoteIndex.all', () => {
  it('lists the channel first, then global names the channel does not hide', () => {
    const index = makeIndex([
      { provider: '7tv', scope: 'global', emotes: [emote('Kappa'), emote('Global1')] },
      { provider: 'bttv', scope: 'channel', emotes: [emote('Kappa', 'bttv'), emote('Mine', 'bttv')] },
    ]);
    expect(index.all().map((e) => `${e.provider}:${e.name}`)).toEqual(['bttv:Kappa', 'bttv:Mine', '7tv:Global1']);
    expect(index.isChannel(index.all()[0]!)).toBe(true);
    expect(index.isChannel(index.all()[2]!)).toBe(false);
    expect(new EmoteIndex(DEFAULT_ORDER).all()).toEqual([]);
  });
});
