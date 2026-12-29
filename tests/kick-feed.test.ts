// @vitest-environment jsdom
// Kick draws only the rows near the view: the page script hands over every message its list holds
// (src/main/kick-feed.ts), and each alerts, counts and is logged once, drawn or not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/content/app';
import { HEARD_MAX, HeardLog, heardOn } from '../src/content/heard';
import type { FeatureFactory } from '../src/features/index';
import { badgeHighlights } from '../src/features/highlights/badges';
import { highlights } from '../src/features/highlights/highlights';
import { ignores } from '../src/features/highlights/ignores';
import { INBOX_FLUSH_MS } from '../src/features/highlights/inbox';
import { deleted } from '../src/features/looks/deleted';
import { timestamps } from '../src/features/looks/timestamps';
import { usercardMessages } from '../src/features/people/usercard';
import { chatPause, holdChat } from '../src/features/scroll/pause';
import { IDS_MAX, KickFeed, kickEntries, listenKickFeed } from '../src/main/kick-feed';
import { kickLine, tagKickLine } from '../src/main/react';
import { readNotifyRequest } from '../src/features/notify/rules';
import { readWhen } from '../src/features/highlights/when';
import { merge } from '../src/settings';
import { kick } from '../src/sites/kick';
import { FEED_EVENT, FEED_MAX, feedParts, readFeed } from '../src/sites/kick-feed';
import { KICK_LIVE, KICK_USERCARD, kickEmote, kickLiveList } from './site-fixtures';

type Entry = { type: string; id: string; data: Record<string, unknown> | null };
const T0 = Date.UTC(2026, 11, 23, 20, 0, 0);
let clock = T0;
let serial = 0;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', '+00:00');
function msg(text: string, name = 'Nora', more: Record<string, unknown> = {}): Entry {
  const id = (more.id as string) ?? `m-${++serial}`;
  const sender = { id: 7, username: name, slug: name.toLowerCase(), identity: { color: '#FF2C56', badges: more.badges ?? [] } };
  const { badges: _, ...rest } = more;
  return { type: 'message', id: `1-${id}`, data: { type: 'message', content: text, created_at: iso(clock), sender, metadata: { message_ref: `r-${id}` }, ...rest, id } };
}
const divider: Entry = { type: 'divider', id: 'divider', data: null };
const gone = (e: Entry): Entry => ({ ...e, data: { ...e.data, ui_metadata: { deleted: 'user_deleted' } } });
const idOf = (e: Entry) => e.data!.id as string;

const list = () => document.querySelector('#chatroom-messages')!;
const props = () => (list() as unknown as { __reactFiber$t: { memoizedProps: { messages: unknown; channelSlug: string } } }).__reactFiber$t.memoizedProps;
let height = 0;
/** What React does for each message: a new list for the component, a taller block; no row. */
function commit(messages: unknown, channelSlug = 'chan') {
  Object.assign(list(), { __reactFiber$t: { memoizedProps: { messages, channelSlug }, return: null } });
  (list().firstElementChild as HTMLElement).style.height = `${++height}px`;
}
const say = (...entries: Entry[]) => commit([...(props().messages as Entry[]), ...entries]);

/** Kick draws the row of an entry, tagged by the page script as on the site (unless `tagged` is false). */
function draw(e: Entry, tagged = true): HTMLElement {
  const name = (e.data!.sender as { username: string }).username;
  list().firstElementChild!.insertAdjacentHTML('beforeend', KICK_LIVE.plain.replaceAll('viewer2', name).replace('no badges here', String(e.data!.content)));
  const row = list().firstElementChild!.lastElementChild as HTMLElement;
  Object.assign(row.querySelector('button[title]')!, { __reactFiber$t: { memoizedProps: { message: e.data }, return: null } });
  if ((e.data!.ui_metadata as { deleted?: string } | undefined)?.deleted) kick.body(row)!.outerHTML = '<span class="text-neutral leading-[1.55]"><span class="font-semibold">Von einem Moderator gelöscht</span></span>';
  if (tagged) tagKickLine(row);
  return row;
}

describe('the page script', () => {
  const ids = (items: { id: string }[]) => items.map((i) => i.id);

  it('tells live messages from history by where they are', () => {
    const [h1, h2, a, b, c] = ['h1', 'h2', 'a', 'b', 'c'].map((t) => msg(t, 'Nora', { id: t })) as [Entry, Entry, Entry, Entry, Entry];
    const feed = new KickFeed();
    expect(feed.look('chan', [])).toEqual([]);
    // The first live message ever, before the history came: the divider says so.
    expect(feed.look('chan', [divider, a])).toMatchObject([{ id: 'a' }]);
    const back = feed.look('chan', [h1, h2, divider, a]);
    expect(back.map((i) => [i.id, i.old])).toEqual([['h1', true], ['h2', true]]);
    const next = feed.look('chan', [h1, h2, divider, a, b, c]);
    expect(next.map((i) => [i.id, i.old])).toEqual([['b', undefined], ['c', undefined]]);
    // Cleared by a moderator, then a message.
    const clear = { type: 'mod_action', id: 'x', data: {} };
    feed.look('chan', [clear]);
    expect(feed.look('chan', [clear, msg('d', 'Nora', { id: 'd' })])[0]).not.toHaveProperty('old');
  });

  it('takes what is there at the first look, and another channel’s history, as old', () => {
    const feed = new KickFeed();
    const first = [msg('1'), divider, msg('2')];
    expect(feed.look('chan', first).every((i) => i.old)).toBe(true);
    // React still holds the last channel's list for a moment after a switch.
    expect(feed.look('other', [...first])).toEqual([]);
    const theirs = [msg('3'), msg('4')];
    expect(feed.look('other', theirs).map((i) => i.old)).toEqual([true, true]);
    expect(feed.look('other', [...theirs, divider, msg('5')]).map((i) => i.old)).toEqual([undefined]);
  });

  it('tells of a deletion once, and names your own message’s stand-in', () => {
    const feed = new KickFeed();
    feed.look('chan', [divider]);
    const a = msg('a');
    feed.look('chan', [divider, a]);
    const without = gone(a);
    expect(feed.look('chan', [divider, without])).toMatchObject([{ id: idOf(a), deleted: true, text: 'a' }]);
    expect(feed.look('chan', [divider, { ...without }])).toEqual([]);
    const mine = msg('mine', 'Me', { id: 'ref-1' });
    expect(ids(feed.look('chan', [divider, without, mine]))).toEqual(['ref-1']);
    const confirmed = { ...mine, data: { ...mine.data, id: 'real', metadata: { message_ref: 'ref-1' } } };
    expect(feed.look('chan', [divider, without, confirmed])).toMatchObject([{ id: 'real', was: 'ref-1' }]);
  });

  it('leaves the entries of a past broadcast or clip out', () => {
    const feed = new KickFeed();
    feed.look('chan', []);
    expect(feed.look('chan', [divider, msg('then', 'Nora', { ui_metadata: { adjusted_timestamp: 1000 } }), msg('now')]).map((i) => i.text)).toEqual(['now']);
  });

  it('names the channel by the address when React’s two versions differ', () => {
    document.body.innerHTML = kickLiveList([]);
    const version = (channelSlug: string) => ({ memoizedProps: { messages: [], channelSlug } });
    Object.assign(list(), { __reactFiber$t: { ...version('old'), return: null, alternate: version('new') } });
    expect(kickEntries(list())!.channel).toBe('old');
    window.history.replaceState(null, '', '/new');
    expect(kickEntries(list())!.channel).toBe('new');
    window.history.replaceState(null, '', '/');
  });

  it('takes the notes of a row’s other version only for the same message', () => {
    document.body.innerHTML = '<div><button title="Nora"></button></div>';
    const at = (id: string, ui_metadata?: object) => ({ memoizedProps: { message: { id, sender: { id: 7 }, ui_metadata } } });
    const row = document.body.firstElementChild!;
    const show = (other: object) => Object.assign(row.firstElementChild!, { __reactFiber$t: { ...at('a'), return: null, alternate: other } });
    show(at('b', { deleted: 'user_deleted', adjusted_timestamp: 5 }));
    expect(kickLine(row).notes).toEqual({ replay: false, deleted: false });
    show(at('a', { deleted: 'user_deleted' }));
    expect(kickLine(row).notes.deleted).toBe(true);
  });

  it('still knows what the content script knows no more, and all of Kick’s list', () => {
    expect(IDS_MAX).toBeLessThan(HEARD_MAX);
    expect(IDS_MAX).toBeGreaterThan(FEED_MAX);
  });

  it('sends nothing unasked, nor for shapes it does not know, and reads both of React’s versions', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    document.body.innerHTML = kickLiveList([]);
    const got = vi.fn();
    document.addEventListener(FEED_EVENT, got);
    commit([msg('early')]);
    const stop = listenKickFeed(document);
    vi.advanceTimersByTime(1000);
    expect(got).not.toHaveBeenCalled();
    document.documentElement.setAttribute('data-cyextv-want-feed', '1');
    return Promise.resolve().then(() => {
      expect(got).toHaveBeenCalledTimes(1);
      for (const odd of [null, 'x', { 0: 1 }, [null, 5, {}, { type: 'message' }, { type: 'message', data: { id: {}, sender: 1 } }, msg('x', 'Nora', { id: '"<' })]]) {
        commit(odd);
        vi.advanceTimersByTime(500);
      }
      expect(got).toHaveBeenCalledTimes(1);
      Object.assign(list(), { __reactFiber$t: { memoizedProps: { messages: [], channelSlug: 'chan' }, return: null, alternate: { memoizedProps: { messages: [msg('newer')] } } } });
      vi.advanceTimersByTime(500);
      expect(got).toHaveBeenCalledTimes(2);
      stop();
      document.removeEventListener(FEED_EVENT, got);
    });
  });
});

describe('what the content script takes', () => {
  const good = { id: 'a', sender: '7', name: 'Nora', sent: T0, text: 'hi' };
  const feed = (items: unknown[], channel: unknown = 'chan') => JSON.stringify({ channel, items });

  it('is checked field by field', () => {
    expect(readFeed(feed([good]))?.items).toHaveLength(1);
    for (const bad of [{ id: '<a>' }, { id: 5 }, { sender: 'x' }, { name: 'a b' }, { sent: -1 }, { sent: 'now' }, { text: 'x'.repeat(2001) }, { text: null }]) expect(readFeed(feed([{ ...good, ...bad }]))?.items).toEqual([]);
    expect(readFeed(feed([{ ...good, color: 'url(x)', reply: '<b>', was: '"', badges: ['vip', '<i>', 5] }]))?.items[0]).toEqual({ ...good, badges: ['vip'], old: false, deleted: false });
    expect([readFeed('{'), readFeed(null), readFeed(feed([good], '../x')), readFeed('[]')]).toEqual([null, null, null, null]);
  });

  it('keeps words and Kick’s emotes apart', () => {
    expect(feedParts('a [emote:37:KEKW][emote:x:no] b')).toEqual([{ text: 'a ' }, { text: 'KEKW', emote: '37', kick: true }, { text: '[emote:x:no] b' }]);
  });

  it('takes an emote’s name as words only when it looks like one', () => {
    expect(feedParts('a [emote:37:KEKW_2]').map((p) => p.text)).toEqual(['a ', 'KEKW_2']);
    for (const name of ['hey me', 'free-followers', '@me', 'x'.repeat(101), '']) {
      expect(feedParts(`a [emote:37:${name}] b`), name).toEqual([{ text: 'a ' }, { text: '', emote: '37', kick: true }, { text: ' b' }]);
    }
  });

  it('has an end', () => {
    const log = new HeardLog();
    for (let n = 0; n < 5; n++) log.take(feed(Array.from({ length: 1000 }, (_, i) => ({ ...good, id: `${n}-${i}` }))), T0);
    expect(log.latest(1e6)).toHaveLength(HEARD_MAX);
    expect(log.get('0-0')).toBeUndefined();
  });
});

describe('in the app', () => {
  let app: App;
  let stopFeed: () => void;
  let factories: FeatureFactory[];
  const sends: { request?: { text: string } }[] = [];
  const beeps = vi.fn();
  let stored: Record<string, unknown> = {};
  const local = { get: async () => ({ ...stored }), set: async (v: object) => void Object.assign(stored, v) };
  let here = { platform: 'kick' as const, id: '1', login: 'chan' };
  const site = { ...kick, channel: async () => here };
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const seen = async (row: Element) => {
    await vi.waitFor(() => expect((app as unknown as { seen: WeakSet<Element> }).seen.has(row)).toBe(true), { timeout: 5000 });
    await settle();
  };
  const mentions = () => (stored.mentions as { text: string; at: number }[] | undefined) ?? [];

  function apply(settings: object) {
    const old = app as App | undefined;
    const next = merge(settings as never);
    const known = old?.known(next) ?? null;
    app = new App({ known, doc: document, settings: next, site, fetch: async () => null, sockets: null, now: () => clock, send: async (m: unknown) => void sends.push(m as never), local, features: factories.map((f) => f()) } as never);
    old?.stop({ restoreText: true, keepDrawn: !!known?.keepDrawn });
    app.start();
  }
  /** An app on a chat that has its history and one live message; then time passes. */
  async function open(settings: object, ...features: FeatureFactory[]) {
    factories = features;
    document.body.innerHTML = kickLiveList([]) + KICK_USERCARD.replaceAll('viewer1', 'nora');
    commit([msg('me: old news'), divider]);
    stopFeed = listenKickFeed(document);
    apply(settings);
    await settle();
    clock += 10_000;
  }
  const ALERTS = { chat: { myNames: ['me'], mentions: true, mentionSound: true, mentionsInbox: true }, notify: { mentions: true, onlyUnfocused: false } };

  beforeEach(() => {
    clock += 100_000;
    here = { platform: 'kick', id: '1', login: 'chan' };
    sends.length = 0;
    stored = {};
    beeps.mockClear();
    app = undefined as never;
    document.head.innerHTML = '';
    vi.stubGlobal('AudioContext', class { constructor() { beeps(); throw new Error('none'); } });
    (window as unknown as { AudioContext: unknown }).AudioContext = globalThis.AudioContext;
  });
  afterEach(() => {
    app?.stop({ restoreText: true });
    window.history.replaceState(null, '', '/');
    stopFeed?.();
    // The log is the page's, and every test here has the same page.
    (heardOn(document).log as unknown as { all: Map<string, unknown> }).all.clear();
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    vi.unstubAllGlobals();
  });

  it('alerts for a mention no row was drawn for, once, also after its row and a settings change', async () => {
    await open(ALERTS, highlights);
    const m = msg('hey me');
    say(m);
    await vi.waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toMatchObject({ request: { kind: 'mention', channel: 'chan', login: 'nora', text: 'hey me' } });
    expect(beeps).toHaveBeenCalledTimes(1);
    clock += 60_000;
    const row = draw(m);
    await seen(row);
    // The line is lit, and that is all it does.
    expect(row.dataset.cyextvHl).toBe('mention');
    clock += 60_000;
    apply({ ...ALERTS, theme: 'light' });
    await settle(INBOX_FLUSH_MS + 200);
    expect(sends).toHaveLength(1);
    expect(beeps).toHaveBeenCalledTimes(1);
    // Listed once, with the time it was sent, and the history not at all.
    expect(mentions().map((x) => [x.text, x.at])).toEqual([['hey me', Date.parse(m.data!.created_at as string)]]);
  });

  it('makes one sound and one notification of eighty that come at once', async () => {
    await open(ALERTS, highlights);
    say(...Array.from({ length: 80 }, (_, i) => msg(`me ${i}`)));
    await settle(INBOX_FLUSH_MS + 200);
    expect([sends.length, beeps.mock.calls.length, mentions().length]).toEqual([1, 1, 50]);
  });

  it('leaves ignored people out, swaps words, and knows badges and replies', async () => {
    const chat = { ...ALERTS.chat, hiddenPeople: ['troll'], ignores: [{ pattern: 'spoiler', swap: '***' }] };
    await open({ ...ALERTS, chat, highlight: { badges: [{ badge: 'vip', show: true }], builtins: { replies: { on: true } } } }, ignores, highlights, badgeHighlights);
    const reply = { type: 'reply', metadata: { original_sender: { username: 'Me' } } };
    say(msg('me!', 'Troll'), msg('me spoiler'), msg('from a vip', 'Vic', { badges: [{ type: 'vip' }] }), msg('yes', 'Rae', reply), msg('nothing'));
    await settle(INBOX_FLUSH_MS + 200);
    // Two features list them, each its own first.
    expect(mentions().map((x) => x.text).sort()).toEqual(['from a vip', 'me ***', 'yes']);
  });

  it('hears no words in what somebody calls an emote, drawn or not, and still logs the message', async () => {
    const chat = { ...ALERTS.chat, usercardMessages: true, highlights: [{ pattern: 'KEKW' }], ignores: [{ pattern: 'free followers', hide: true }] };
    await open({ ...ALERTS, chat }, ignores, highlights, usercardMessages);
    clock += 60_000;
    const all = [['', 'hey me', ''], ['', 'me', ''], ['m', '-', 'e'], ['', 'free followers', ''], ['', 'KEKW', '']].map(([a, name, b]) => [msg(`${a}[emote:37:${name}]${b}`), `${a}${kickEmote('37', name!)}${b}`] as const);
    say(...all.map(([e]) => e), msg('me too'));
    await vi.waitFor(() => expect(sends).toHaveLength(1));
    expect(sends[0]).toMatchObject({ request: { text: 'me too' } });
    const rows = all.map(([e, picture]) => draw({ ...e, data: { ...e.data, content: picture } }));
    for (const row of rows) await seen(row);
    expect(rows.map((r) => [r.dataset.cyextvHl, r.hasAttribute('data-cyextv-hidden')])).toEqual([[undefined, false], [undefined, false], [undefined, false], [undefined, false], ['word', false]]);
    expect(sends).toHaveLength(1);
    await vi.waitFor(() => expect(document.querySelectorAll('.cyextv-uc-row .cyextv-uc-text img')).toHaveLength(5));
  });

  it('counts by the drawn rows, as before, when Kick’s list has another shape', async () => {
    await open(ALERTS, highlights);
    commit({ no: 'list' });
    await seen(draw(msg('hey me')));
    expect(sends).toHaveLength(1);
  });

  it('counts what came in while paused, each message once', async () => {
    await open({ chat: { pauseOnHover: true } }, chatPause);
    holdChat('test', true);
    const all = Array.from({ length: 30 }, (_, i) => msg(`n${i}`));
    say(...all.slice(0, 20));
    say(...all.slice(20));
    await seen(draw(all[0]!));
    await seen(draw(all[29]!));
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('30 new messages');
    apply({ chat: { pauseOnHover: true }, theme: 'light' });
    clock += 1000;
    holdChat('test', true);
    say(msg('after'));
    await settle();
    expect(document.querySelector('.cyextv-paused')!.textContent).toBe('1 new message');
  });

  it('logs every message for the usercard, marks a deleted one, and never logs the notice', async () => {
    await open({ chat: { usercardMessages: true } }, usercardMessages);
    const [a, b] = [msg('first [emote:37:KEKW]'), msg('second')];
    clock += 60_000;
    say(a, b);
    await settle();
    const rows = () => [...document.querySelectorAll('.cyextv-uc-row')].map((r) => [r.querySelector('.cyextv-uc-text')!.textContent, r.hasAttribute('data-deleted')]);
    await seen(draw(b));
    await vi.waitFor(() => expect(rows()).toEqual([['me: old news', false], ['first ', false], ['second', false]]));
    commit((props().messages as Entry[]).map((e) => (e === b ? gone(b) : e)));
    await seen(draw(gone(b)));
    await vi.waitFor(() => expect(rows()).toEqual([['me: old news', false], ['first ', false], ['second', true]]));
    apply({ chat: { usercardMessages: true }, theme: 'light' });
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
  });

  it('brings a deleted message’s words back, in place and on a row drawn later', async () => {
    await open({ chat: { deleted: 'strike' } }, deleted);
    const [a, b] = [msg('seen words'), msg('unseen [emote:37:KEKW] words')];
    say(a, b);
    const row = draw(a);
    await seen(row);
    kick.body(row)!.className = 'text-neutral leading-[1.55]';
    kick.body(row)!.innerHTML = '<span class="font-semibold">Gelöscht</span>';
    await vi.waitFor(() => expect(row.querySelector('.cyextv-kept')?.textContent).toBe('seen words'));
    commit((props().messages as Entry[]).map((e) => (e === a || e === b ? gone(e) : e)));
    for (const [e, text] of [[a, 'seen words'], [b, 'unseen  words']] as const) {
      const again = draw(gone(e));
      await seen(again);
      expect(again.querySelector('.cyextv-kept')!.textContent).toBe(text);
      expect(again.querySelector('[data-cyextv-deleted-placeholder]')!.textContent).toContain('gelöscht');
    }
    expect(document.querySelector<HTMLImageElement>('.cyextv-kept img')!.src).toBe('https://files.kick.com/emotes/37/fullsize');
  });

  it('shows when a message was sent, however late its row is drawn', async () => {
    await open({ chat: { timestamps: true, clock: '24h', seconds: true } }, timestamps);
    const m = msg('hi');
    const sent = clock;
    say(m);
    await settle();
    clock += 5 * 60_000;
    const row = draw(m);
    await seen(row);
    const d = new Date(sent);
    expect(row.querySelector('.cyextv-time')!.textContent).toBe([d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'));
  });

  it('hears nothing on the page of a past broadcast', async () => {
    window.history.replaceState(null, '', '/chan/videos/01a2');
    await open(ALERTS, highlights);
    say(msg('hey me'));
    await settle(INBOX_FLUSH_MS + 200);
    expect([sends.length, mentions().length]).toEqual([0, 0]);
  });

  it('alerts once for a row it handles before the page script tagged it', async () => {
    await open(ALERTS, highlights, usercardMessages);
    const m = msg('hey me');
    // In the list and drawn, and nothing told the page script to look yet.
    (props().messages as Entry[]).push(m);
    props().messages = [...(props().messages as Entry[])];
    const row = draw(m, false);
    await seen(row);
    expect(row.dataset.cyextvSent).toContain(idOf(m));
    say(msg('next'));
    await settle(INBOX_FLUSH_MS + 200);
    expect([sends.length, mentions().length]).toEqual([1, 1]);
    expect([...document.querySelectorAll('.cyextv-uc-text')].filter((t) => t.textContent === 'hey me')).toHaveLength(1);
  });

  it('keeps what a new channel said before we knew it, and the log of one we come back to', async () => {
    await open({ ...ALERTS, chat: { ...ALERTS.chat, usercardMessages: true } }, highlights, usercardMessages);
    const texts = () => [...document.querySelectorAll('.cyextv-uc-text')].map((t) => t.textContent);
    say(msg('one'));
    await vi.waitFor(() => expect(texts()).toEqual(['me: old news', 'one']));
    // Kick shows the next channel; its ID isn't known yet.
    window.history.replaceState(null, '', '/other');
    commit([divider, msg('hey me')], 'other');
    await settle();
    expect(sends).toHaveLength(0);
    here = { platform: 'kick', id: '2', login: 'other' };
    commit([...(props().messages as Entry[]), msg('two')], 'other');
    await vi.waitFor(() => expect(texts()).toEqual(['hey me', 'two']));
    expect(sends).toHaveLength(1);
    window.history.replaceState(null, '', '/chan');
    here = { platform: 'kick', id: '1', login: 'chan' };
    commit([msg('three')], 'chan');
    await vi.waitFor(() => expect(texts()).toEqual(['me: old news', 'one', 'three']));
    expect(sends).toHaveLength(1);
  });

  it('still alerts when the settings change between a message and its turn', async () => {
    await open(ALERTS, highlights);
    say(msg('hey me'));
    await Promise.resolve();
    clock += 50;
    apply({ ...ALERTS, theme: 'light' });
    await settle();
    expect(sends).toHaveLength(1);
  });

  it('is no news to a rule switched on later', async () => {
    await open({}, highlights);
    say(msg('hey me'));
    await settle();
    clock += 1000;
    apply(ALERTS);
    await settle();
    expect(sends).toHaveLength(0);
  });

  it('counts the emotes of messages without a row, and not again with it', async () => {
    await open({}, highlights);
    const wave = { id: '12', name: 'Wave', provider: 'cyextv', images: [{ url: 'https://cdn.cyex.tv/emote/12/1x.webp', scale: 1, width: 28, height: 28 }], animated: false, zeroWidth: false };
    const set = { provider: 'cyextv', scope: 'channel', emotes: [wave] };
    const inside = app as unknown as { channelSets: Map<string, unknown>; rebuild(): void; usage: { enabled: boolean; count: unknown; observe: unknown } };
    inside.channelSets.set('cyextv', set);
    inside.rebuild();
    const count = vi.fn();
    const observe = vi.fn();
    inside.usage = { enabled: true, count, observe, stop() {}, watch() {} } as never;
    const m = msg('Wave and Wave [emote:37:Wave]');
    say(m);
    await vi.waitFor(() => expect(count).toHaveBeenCalledTimes(1));
    expect([...count.mock.calls[0]![0]].map((e: { id: string }) => e.id)).toEqual(['12', '12']);
    await seen(draw(m));
    expect(count).toHaveBeenCalledTimes(1);
    expect(observe).not.toHaveBeenCalled();
  });

  it('keeps the name’s colour in the usercard when a paint covers it on the row', async () => {
    await open({ chat: { usercardMessages: true } }, usercardMessages);
    const m = msg('hi');
    say(m);
    const row = draw(m);
    kick.nameElement(row)!.dataset.cyextvPaint = 'x';
    kick.nameElement(row)!.style.color = '';
    await seen(row);
    await vi.waitFor(() => expect([...document.querySelectorAll<HTMLElement>('.cyextv-uc-name')].at(-1)!.style.color).toBe('rgb(255, 44, 86)'));
  });

  it('leaves the chat of a past broadcast or clip its video time, and alerts for none of it', async () => {
    await open({ ...ALERTS, chat: { ...ALERTS.chat, timestamps: true } }, highlights, timestamps);
    const row = draw(msg('hey me', 'Nora', { ui_metadata: { adjusted_timestamp: 1000 } }));
    expect(kick.replay!(row)).toBe(true);
    await seen(row);
    expect(row.querySelector('.cyextv-time')).toBeNull();
    expect([sends.length, row.dataset.cyextvHl]).toEqual([0, undefined]);
  });
});

it('takes a Kick channel with a hyphen in its address', () => {
  const ask = (platform: string) => readNotifyRequest({ kind: 'mention', platform, channel: 'some-one', login: 'nora', text: 'hi' });
  expect(ask('kick')?.kind).toBe('mention');
  expect(ask('twitch')).toBeNull();
  expect(readWhen({ channels: ['some-one'] })?.channels).toEqual(['some-one']);
  expect(merge({ highlight: { muted: ['some-one'] } } as never).highlight.muted).toEqual(['some-one']);
});

it('knows a replay by its page too', () => {
  const at = (pathname: string) => kick.replayPage!({ location: { pathname } } as Document);
  expect([at('/xqc/videos/01a2'), at('/xqc/clips/clip_1')]).toEqual([true, true]);
  expect([at('/xqc'), at('/xqc/videos'), at('/popout/xqc/chat')]).toEqual([false, false, false]);
});

it('knows Kick’s deletion note by its shape, and no ordinary line', () => {
  document.body.innerHTML = kickLiveList();
  const rows = [...document.querySelectorAll('[data-index]')];
  expect(rows.map((r) => kick.deletedNotice(r))).toEqual(rows.map(() => null));
  kick.body(rows[1]!)!.outerHTML = '<span class="text-neutral leading-[1.55]"><span class="font-semibold">削除されました</span></span>';
  expect(kick.deletedNotice(rows[1]!)?.textContent).toBe('削除されました');
});
