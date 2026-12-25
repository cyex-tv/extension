// @vitest-environment jsdom
// Twitch's own emotes in the one emote menu: the page protocol, the Twitch tab, and Twitch's own
// emote button going away once its emotes are in ours. Quick replies are off until switched on.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { COMPOSER_DEFAULTS } from '../src/features/chat-settings';
import { emoteMenu, MENU_EVENT } from '../src/features/composer';
import { INSERT_EVENT, readInsert } from '../src/features/composer/insert-event';
import type { Feature, FeatureContext } from '../src/features/types';
import { answer, shapeSets } from '../src/main/site-emotes';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS, type Settings } from '../src/settings';
import { SITE_EMOTES_REPLY, SITE_EMOTES_REQUEST, fetchKickEmotes, kickEmoteUrl, readKickEmotes, readSiteEmotes, readSiteEmotesRequest, siteEmoteUrl } from '../src/site-emotes';
import { kick } from '../src/sites/kick';
import type { Site } from '../src/sites/index';
import { twitch } from '../src/sites/twitch';

const RAW = {
  channel: {
    id: '12345678',
    self: {
      availableEmoteSets: [
        { id: '0', owner: null, emotes: [{ id: '25', token: 'Kappa', type: 'GLOBALS' }, { id: '1', token: '\\:-?\\)', type: 'SMILIES' }, { id: '999', token: '\\:-?x', type: 'SMILIES' }] },
        { id: '77', owner: { id: '555', displayName: 'Zed' }, emotes: [{ id: 'emotesv2_aa', token: 'zedHi', type: 'SUBSCRIPTIONS' }] },
        { id: '78', owner: { id: '12345678', displayName: 'Some Channel' }, emotes: [{ id: 'emotesv2_bb', token: 'someLove', type: 'FOLLOWER' }, { id: '25', token: 'Dupe', type: 'GLOBALS' }] },
        { id: '79', owner: null, emotes: [{ id: '../x', token: 'Bad', type: 'GLOBALS' }, { id: '30', token: 'has space', type: 'GLOBALS' }] },
      ],
    },
  },
};
const reply = (rid: string, data: unknown = RAW) => JSON.stringify({ rid, ok: true, sets: shapeSets(data) });

describe('the protocol', () => {
  it('keeps only checked ids and codes, maps the classic smilies and drops doubles', () => {
    const r = readSiteEmotes(reply('e1'));
    expect(r).toEqual({
      rid: 'e1',
      ok: true,
      sets: [
        { owner: null, emotes: [{ id: '25', name: 'Kappa' }, { id: '1', name: ':)' }] },
        { owner: { id: '555', name: 'Zed' }, emotes: [{ id: 'emotesv2_aa', name: 'zedHi' }] },
        { owner: { id: '12345678', name: 'Some Channel' }, emotes: [{ id: 'emotesv2_bb', name: 'someLove' }] },
      ],
    });
  });

  it('turns down what is not an answer', () => {
    expect(readSiteEmotes('{')).toBeNull();
    expect(readSiteEmotes({})).toBeNull();
    expect(readSiteEmotes(JSON.stringify({ rid: 'BAD RID', ok: true, sets: [] }))).toBeNull();
    expect(readSiteEmotes(JSON.stringify({ rid: 'e1', ok: true, sets: 'x' }))).toEqual({ rid: 'e1', ok: false });
    expect(readSiteEmotesRequest(JSON.stringify({ rid: 'e1', channelID: '12a' }))).toBeNull();
    expect(readSiteEmotesRequest(JSON.stringify({ rid: 'e1', channelID: '12' }))).toEqual({ rid: 'e1', channelID: '12' });
  });

  it('builds picture addresses on Twitch’s CDN from a checked id only', () => {
    expect(siteEmoteUrl('emotesv2_aa', 2, false)).toBe('https://static-cdn.jtvnw.net/emoticons/v2/emotesv2_aa/default/dark/2.0');
    expect(siteEmoteUrl('25', 1, true)).toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/1.0');
    expect(siteEmoteUrl('../../x', 1, false)).toBe('');
  });

  it('asks through the page’s client and never throws', async () => {
    const seen: unknown[] = [];
    const client = { query: async (o: { variables: Record<string, unknown>; fetchPolicy: string }) => (seen.push(o.variables, o.fetchPolicy), { data: RAW }) };
    const ok = await answer(client, { rid: 'e1', channelID: '12345678' });
    expect(ok.ok && ok.sets.length).toBe(4);
    expect(seen).toEqual([{ channelID: '12345678' }, 'no-cache']);
    expect(await answer(null, { rid: 'e1', channelID: '1' })).toEqual({ rid: 'e1', ok: false });
    expect(await answer({ query: async () => Promise.reject(new Error('x')) }, { rid: 'e1', channelID: '1' })).toEqual({ rid: 'e1', ok: false });
    expect(shapeSets({ channel: { self: null } })).toBeNull();
  });
});

const KICK_RAW = [
  { id: 668, slug: 'somechannel', user: { id: 9, username: 'Some Channel' }, emotes: [{ id: 11, name: 'someHi', subscribers_only: false }, { id: 12, name: 'someSub', subscribers_only: true }] },
  { name: 'Global', id: 'Global', emotes: [{ id: 37, name: 'KEKW', subscribers_only: false }, { id: 37, name: 'Dupe' }, { id: 'x', name: 'Bad' }, { id: 38, name: 'has space' }] },
  { name: 'Emojis', id: 'Emoji', emotes: [{ id: 1730752, name: 'emojiAngel', subscribers_only: false }] },
];

const COMPOSER = `
<div class="chat-input"><div data-a-target="chat-input" role="textbox" contenteditable="true"></div></div>
<div class="buttons"><div><button data-a-target="emote-picker-button">smile</button></div></div>`;

function context(site: Site, settings: Settings = DEFAULTS): FeatureContext {
  return { doc: document, site, settings, index: new EmoteIndex(DEFAULT_ORDER), now: () => 0, channel: () => ({ platform: site.platform, id: '12345678', login: 'somechannel' }), others: () => [], local: null };
}

describe('Twitch’s emotes in the emote menu', () => {
  let f: Feature;
  let asked: string[] = [];
  let page: ((e: Event) => void) | null = null;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const tabs = () => [...document.querySelectorAll<HTMLElement>('.cyextv-em-tab')];
  const titles = () => [...document.querySelectorAll('.cyextv-em-title')].map((t) => t.textContent);
  const cells = () => [...document.querySelectorAll<HTMLElement>('.cyextv-em-cell')];
  const open = () => document.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: { open: true } }));
  /** Stands in for the page script: answers each request with `data`. */
  function pageAnswers(data: unknown = RAW) {
    page = (e) => {
      const req = readSiteEmotesRequest((e as CustomEvent<unknown>).detail)!;
      asked.push(req.channelID);
      document.dispatchEvent(new CustomEvent(SITE_EMOTES_REPLY, { detail: reply(req.rid, data) }));
    };
    document.addEventListener(SITE_EMOTES_REQUEST, page);
  }

  beforeEach(() => {
    document.body.innerHTML = COMPOSER;
    asked = [];
    f = emoteMenu();
  });
  afterEach(() => {
    f.stop?.();
    if (page) document.removeEventListener(SITE_EMOTES_REQUEST, page);
    page = null;
  });

  it('adds a Twitch tab with this channel first, then other channels, then Twitch’s own', async () => {
    pageAnswers();
    f.start!(context(twitch));
    await tick();
    expect(asked).toEqual(['12345678']);
    open();
    expect(tabs().map((t) => t.textContent)).toEqual(['★', 'Twitch']);
    tabs()[1]!.click();
    expect(titles()).toEqual(['Some Channel', 'Zed', 'Global']);
    expect(cells().map((c) => c.getAttribute('aria-label'))).toEqual(['someLove', 'zedHi', 'Kappa', ':)']);
    const img = cells()[0]!.querySelector('img')!;
    expect(img.src).toBe('https://static-cdn.jtvnw.net/emoticons/v2/emotesv2_bb/default/dark/1.0');
    expect(img.srcset).toContain('/emotesv2_bb/default/dark/2.0 2x');
  });

  it('puts a picked Twitch emote into the message box, finds it in search and keeps it as a favorite', async () => {
    pageAnswers();
    f.start!(context(twitch));
    await tick();
    open();
    const box = document.querySelector<HTMLInputElement>('.cyextv-em-search')!;
    box.value = 'zed';
    box.dispatchEvent(new Event('input'));
    expect(cells().map((c) => c.getAttribute('aria-label'))).toEqual(['zedHi']);
    cells()[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(cells()[0]!.classList.contains('cyextv-em-fav')).toBe(true);
    cells()[0]!.click();
    expect(twitch.chatInput(document)!.textContent).toBe('zedHi ');
  });

  it('shows one emote button from the start, and Twitch’s own again only when its emotes don’t come to someone signed in', async () => {
    const alone = () => 'cyextvSiteEmotes' in document.documentElement.dataset;
    const real = Date.now;
    try {
      for (const self of [null, 'nora']) {
        Date.now = real;
        f = emoteMenu();
        const c = context(twitch);
        f.start!({ ...c, site: { ...twitch, self: () => self } });
        await tick();
        expect(alone()).toBe(true);
        Date.now = () => real() + 11_000;
        await new Promise((r) => setTimeout(r, 1100));
        expect(alone()).toBe(self === null);
        f.stop!();
      }
    } finally {
      Date.now = real;
    }

    f = emoteMenu();
    pageAnswers();
    f = emoteMenu();
    f.start!(context(twitch));
    await tick();
    expect('cyextvSiteEmotes' in document.documentElement.dataset).toBe(true);
    expect(document.getElementById('cyextv-emoteMenu')!.textContent).toContain('html[data-cyextv-site-emotes] [data-cyextv-site-picker]{display:none!important}');
    expect(document.querySelector('[data-a-target="emote-picker-button"]')!.hasAttribute('data-cyextv-site-picker')).toBe(true);
    f.stop!();
    expect('cyextvSiteEmotes' in document.documentElement.dataset).toBe(false);

    f = emoteMenu();
    f.start!(context(twitch, { ...DEFAULTS, chat: { ...DEFAULTS.chat, emoteMenuOnly: false } }));
    await tick();
    expect('cyextvSiteEmotes' in document.documentElement.dataset).toBe(false);
    open();
    expect(tabs().map((t) => t.textContent)).toContain('Twitch');
  });

  it('shows Kick’s emotes on Kick, puts one in as an emote and hides Kick’s own button', async () => {
    document.body.innerHTML = '<div id="chat-input-wrapper"><div><div data-testid="chat-input" data-lexical-editor="true" contenteditable="true"></div></div><button id="own">smile</button></div>';
    pageAnswers();
    const urls: string[] = [];
    const before = window.fetch;
    window.fetch = (async (url: string) => (urls.push(url), { ok: true, json: async () => KICK_RAW })) as unknown as typeof fetch;
    const got: unknown[] = [];
    const onInsert = (e: Event) => (got.push(JSON.parse((e as CustomEvent<string>).detail)), e.preventDefault());
    document.addEventListener(INSERT_EVENT, onInsert);
    try {
      f.start!(context(kick));
      await tick();
      await tick();
      expect(asked).toEqual([]);
      expect(urls).toEqual(['/emotes/somechannel']);
      open();
      expect(tabs().map((t) => t.textContent)).toEqual(['★', 'Kick']);
      tabs()[1]!.click();
      expect(titles()).toEqual(['Some Channel', 'Some Channel subscribers', 'Global', 'Emojis']);
      expect(cells().map((c) => c.getAttribute('aria-label'))).toEqual(['someHi', 'someSub', 'KEKW', 'emojiAngel']);
      expect(cells()[0]!.querySelector('img')!.src).toBe('https://files.kick.com/emotes/11/fullsize');
      cells()[2]!.click();
      expect(got).toEqual([{ emote: { id: '37', name: 'KEKW' } }]);
      expect(document.getElementById('own')!.hasAttribute('data-cyextv-site-picker')).toBe(true);
      expect('cyextvSiteEmotes' in document.documentElement.dataset).toBe(true);
      // The editor doesn't take it: the emote's code goes in as text.
      document.removeEventListener(INSERT_EVENT, onInsert);
      open();
      cells().find((c) => c.getAttribute('aria-label') === 'KEKW')!.click();
      expect(kick.chatInput(document)!.textContent).toBe('[emote:37:KEKW] ');
    } finally {
      document.removeEventListener(INSERT_EVENT, onInsert);
      window.fetch = before;
    }
  });
});

describe('quick replies', () => {
  it('are off until switched on', () => {
    expect(COMPOSER_DEFAULTS.quickReplies).toBe(false);
  });
});

describe('putting text into Twitch’s editor', () => {
  const fakeEditor = (text = '', selected = true) => {
    const e = {
      children: [],
      text,
      selection: selected ? { anchor: { path: [0, 0], offset: text.length }, focus: { path: [0, 0], offset: text.length } } : null,
      insertText(t: string) {
        e.text += t;
      },
      select(p: { path: number[]; offset: number }) {
        e.selection = { anchor: p, focus: p };
      },
      start: () => ({ path: [0, 0], offset: 0 }),
      end: () => ({ path: [0, 0], offset: e.text.length }),
      string: (r: { focus: { offset: number } }) => e.text.slice(0, r.focus.offset),
      delete(o: { distance: number }) {
        e.text = e.text.slice(0, -o.distance);
      },
      deleteFragment() {
        e.text = '';
      },
    };
    return e;
  };

  it('inserts at the caret, with a space first only after a word, and at the end without a caret', async () => {
    const { insert } = await import('../src/main/insert');
    const empty = fakeEditor();
    expect(insert(empty, 'Kappa ', true)).toBe(true);
    expect(empty.text).toBe('Kappa ');
    const word = fakeEditor('hello', false);
    insert(word, 'Kappa ', true);
    expect(word.text).toBe('hello Kappa ');
    const plain = fakeEditor('hello');
    insert(plain, '!', false);
    expect(plain.text).toBe('hello!');
    const done = fakeEditor('hi Kapp');
    insert(done, 'KappaCool ', false, 4);
    expect(done.text).toBe('hi KappaCool ');
    insert(done, '/ban someone', false, 'all');
    expect(done.text).toBe('/ban someone');
    expect(insert(done, '', false, 'all')).toBe(true);
    expect(done.text).toBe('');
    const broken = { ...fakeEditor(), insertText: () => { throw new Error('x'); } };
    expect(insert(broken, 'a', true)).toBe(false);
  });

  it('asks only a Slate box, and the page script’s "done" stops our own typing', async () => {
    const { askInsert, INSERT_EVENT, readInsert } = await import('../src/features/composer/insert-event');
    const { insertAtCaret } = await import('../src/features/composer/editor');
    document.body.innerHTML = '<div id="a" contenteditable="true"></div><div id="b" data-slate-editor="true" contenteditable="true"></div>';
    const [a, b] = [document.getElementById('a')!, document.getElementById('b')!];
    const got: unknown[] = [];
    const on = (e: Event) => (got.push(readInsert((e as CustomEvent<unknown>).detail)), e.preventDefault());
    document.addEventListener(INSERT_EVENT, on);
    expect(askInsert(document, a, 'x', true)).toBe(false);
    insertAtCaret(document, b, 'Kappa ');
    expect(got).toEqual([{ text: 'Kappa ', spaced: true, replace: 0 }]);
    expect(b.textContent).toBe('');
    document.removeEventListener(INSERT_EVENT, on);
    expect(askInsert(document, b, 'x', true)).toBe(false);
    expect(readInsert(JSON.stringify({ text: 'a\nb' }))).toBeNull();
    expect(readInsert(JSON.stringify({ text: '' }))).toBeNull();
    expect(readInsert(JSON.stringify({ text: '', replace: 'all' }))).toEqual({ text: '', spaced: false, replace: 'all' });
    expect(readInsert(JSON.stringify({ text: 'a', replace: 3 }))).toEqual({ text: 'a', spaced: false, replace: 3 });
  });
});

describe('Kick’s emotes', () => {
  it('reads Kick’s list into sets with checked ids and names', () => {
    expect(readKickEmotes(KICK_RAW)).toEqual([
      { owner: { id: '668', name: 'Some Channel' }, emotes: [{ id: '11', name: 'someHi' }] },
      { owner: null, title: 'Some Channel subscribers', emotes: [{ id: '12', name: 'someSub' }] },
      { owner: null, emotes: [{ id: '37', name: 'KEKW' }] },
      { owner: null, title: 'Emojis', emotes: [{ id: '1730752', name: 'emojiAngel' }] },
    ]);
    expect(readKickEmotes({})).toEqual([]);
    // The channel asked for: its subscriber emotes are marked. Another one in the list is one you subscribe to.
    const two = [{ id: 1, slug: 'here', user: { username: 'Here' }, emotes: [{ id: 5, name: 'hereSub', subscribers_only: true }] }, { id: 2, slug: 'other', user: { username: 'Other' }, emotes: [{ id: 6, name: 'otherSub', subscribers_only: true }] }];
    expect(readKickEmotes(two, 'here').map((s) => s.subscribers)).toEqual([true, undefined]);
    expect(kickEmoteUrl('37')).toBe('https://files.kick.com/emotes/37/fullsize');
    expect(kickEmoteUrl('3/7')).toBe('');
  });

  it('asks only for a well-formed channel and gives null when Kick doesn’t answer', async () => {
    const urls: string[] = [];
    const get = (async (u: string) => (urls.push(u), { ok: false, json: async () => [] })) as unknown as typeof fetch;
    expect(await fetchKickEmotes('../x', get)).toBeNull();
    expect(await fetchKickEmotes('some_channel', get)).toBeNull();
    expect(urls).toEqual(['/emotes/some_channel']);
  });

  it('puts text in at Kick’s caret in place of what was typed, one of its emotes included, or not at all', async () => {
    const { insertKickText } = await import('../src/main/insert');
    /** A line of one text, maybe after one of Kick's emotes, with the caret at its end. */
    const boxOf = (text: string, emote?: string) => {
      const line = { emote: emote ?? null, text };
      const node = {
        getTextContent: () => line.text,
        getPreviousSibling: () => (line.emote ? { getTextContent: () => '', exportJSON: () => ({ emoteName: line.emote }), remove: () => void (line.emote = null) } : null),
      };
      const point = () => ({ key: 't', type: 'text' as const, offset: text.length, set(_k: string, o: number) { this.offset = o; } });
      const anchor = point();
      const focus = point();
      const sel = { anchor, focus, insertNodes: () => undefined, insertText: (t: string) => void (line.text = line.text.slice(0, anchor.offset) + t + line.text.slice(focus.offset)) };
      const state = { _selection: sel, _nodeMap: new Map([['t', node]]) };
      const editor = { update: (fn: () => void) => fn(), _nodes: new Map(), _pendingEditorState: state } as unknown as Parameters<typeof insertKickText>[0];
      return { line, editor };
    };
    const first = boxOf('kap');
    expect(insertKickText(first.editor, 'Kappa ', false, 3)).toBe(true);
    expect(first.line.text).toBe('Kappa ');
    const later = boxOf('hi kap');
    insertKickText(later.editor, 'Kappa ', false, 3);
    expect(later.line.text).toBe('hi Kappa ');
    const spaced = boxOf('hi');
    insertKickText(spaced.editor, 'Kappa ', true, 0);
    expect(spaced.line.text).toBe('hi Kappa ');
    const own = boxOf(' ', 'Kappa');
    expect(insertKickText(own.editor, 'KappaPride ', false, 6)).toBe(true);
    expect(own.line).toEqual({ emote: null, text: 'KappaPride ' });
    const other = boxOf(' ', 'KEKW');
    expect(insertKickText(other.editor, 'KappaPride ', false, 6)).toBe(false);
    expect(other.line).toEqual({ emote: 'KEKW', text: ' ' });
  });

  it('replaces all of Kick’s message box through its editor, once', async () => {
    const { setKickText } = await import('../src/main/insert');
    const log: string[] = [];
    const sel = { insertNodes: () => undefined, insertText: (t: string) => void log.push(`text:${t}`) };
    const state = { _selection: null as typeof sel | null, _nodeMap: new Map<string, object>() };
    const line = { clear: () => void log.push('clear'), select: () => void (state._selection = sel) };
    state._nodeMap.set('root', { getChildren: () => [line, { remove: () => void log.push('remove') }] });
    const editor = { update: (fn: () => void) => fn(), _nodes: new Map(), _pendingEditorState: state } as unknown as Parameters<typeof setKickText>[0];
    expect(setKickText(editor, 'hi')).toBe(true);
    expect(log).toEqual(['remove', 'clear', 'text:hi']);
    expect(setKickText(editor, '')).toBe(true);
    expect(log.at(-1)).toBe('clear');
    state._nodeMap.set('root', { getChildren: () => [] });
    expect(setKickText(editor, 'hi')).toBe(false);
  });

  it('puts an emote into Kick’s editor as its own emote node, at the end without a caret', async () => {
    const { insertKickEmote } = await import('../src/main/insert');
    const made: unknown[] = [];
    const log: string[] = [];
    const sel = { insertNodes: (n: unknown[]) => void log.push(`nodes:${n.length}`), insertText: (t: string) => void log.push(`text:${t}`) };
    const state = { _selection: null as typeof sel | null, _nodeMap: new Map([['root', { selectEnd: () => void (state._selection = sel) }]]) };
    const editor = {
      update: (fn: () => void) => fn(),
      _nodes: new Map([['custom-emote', { klass: { importJSON: (j: unknown) => (made.push(j), j) } }]]),
      _pendingEditorState: state,
    };
    expect(insertKickEmote(editor, { id: '37', name: 'KEKW' })).toBe(true);
    expect(made).toEqual([{ emoteId: '37', emoteName: 'KEKW', type: 'custom-emote', version: 1 }]);
    expect(log).toEqual(['nodes:1', 'text: ']);
    expect(insertKickEmote({ ...editor, _nodes: new Map() }, { id: '37', name: 'KEKW' })).toBe(false);
    expect(readInsert(JSON.stringify({ emote: { id: '37', name: 'KEKW' } }))).toEqual({ text: '', spaced: true, replace: 0, emote: { id: '37', name: 'KEKW' } });
    expect(readInsert(JSON.stringify({ emote: { id: '37', name: 'a]b' } }))).toBeNull();
    expect(readInsert(JSON.stringify({ emote: { id: '37', name: 'KEKW' }, replace: 3 }))?.replace).toBe(3);
  });

  it('puts an emote in place of the typed word, and nothing when the word isn’t there', async () => {
    const { insertKickEmote } = await import('../src/main/insert');
    const log: string[] = [];
    const point = (offset: number) => ({ key: 't', type: 'text' as const, offset, set(_k: string, o: number) { this.offset = o; } });
    const sel = { anchor: point(6), focus: point(6), insertNodes: () => void log.push(`nodes over ${sel.anchor.offset}-${sel.focus.offset}`), insertText: (t: string) => void log.push(`text:${t}`) };
    const editor = {
      update: (fn: () => void) => fn(),
      _nodes: new Map([['custom-emote', { klass: { importJSON: (j: unknown) => j } }]]),
      _pendingEditorState: { _selection: sel, _nodeMap: new Map([['t', {}]]) },
    } as unknown as Parameters<typeof insertKickEmote>[0];
    expect(insertKickEmote(editor, { id: '37', name: 'KEKW' }, 3)).toBe(true);
    expect(log).toEqual(['nodes over 3-6', 'text: ']);
    sel.anchor.offset = 6;
    expect(insertKickEmote(editor, { id: '37', name: 'KEKW' }, 9)).toBe(false);
    expect(log).toHaveLength(2);
  });
});
