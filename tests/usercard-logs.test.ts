// @vitest-environment jsdom
// The user card's earlier messages and names: the page script's query and its answer, the checks
// on what crosses into the content script, the source order, logs.cyex.app, the card's list, the
// settings, and the menu's permission questions to the background.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscriberTitle } from '../src/features/people/badge-hover';
import { EmoteIndex } from '../src/chat/index';
import { answerHasPermission, releaseSaved } from '../src/background/pages';
import { allowed, optionalOrigin } from '../src/background/fetcher';
import {
  type LineSource,
  type PageResult,
  emptyText,
  failure,
  firstPage,
  lineRow,
  recentSource,
  logsSource,
  logsUserUrl,
  readLogLines,
  readNames,
  sourceOrder,
  stamp,
  twitchSource,
} from '../src/features/people/card-logs';
import { LOGS_EVENT } from '../src/features/names/clicks';
import { LOOKING, MessageLog, buildSection, usercardMessages } from '../src/features/people/usercard';
import type { FeatureContext } from '../src/features/types';
import { MESSAGES_QUERY, USER_ID_QUERY, answer, findClient, listen, shapeMessages } from '../src/main/modlogs';
import { MENU_ID, openMenu, resetMenuForTests } from '../src/menu/index';
import { MODLOGS_REPLY, MODLOGS_REQUEST, askPage, isoMs, readReply, readRequest } from '../src/modlogs';
import { LOGS_ORIGIN, needsFor, needsPermission } from '../src/permissions';
import { DEFAULTS, STORAGE_KEY, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const UUID1 = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const UUID2 = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

const edge = (id: string, sentAt: string, text: string, extra: Record<string, unknown> = {}) => ({
  cursor: 'c1',
  node: { __typename: 'ViewerCardModLogsChatMessage', id, sentAt, isDeleted: false, content: { text, fragments: [{ text, content: null }] }, ...extra },
});

describe('the page script', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('writes the query as a syntax tree with one operation and its variables', () => {
    const op = MESSAGES_QUERY.definitions[0]!;
    expect(MESSAGES_QUERY.kind).toBe('Document');
    expect(MESSAGES_QUERY.definitions).toHaveLength(1);
    expect(op.operation).toBe('query');
    expect(op.variableDefinitions.map((v) => (v as { variable: { name: { value: string } } }).variable.name.value)).toEqual(['channelID', 'senderID', 'cursor']);
    const root = op.selectionSet.selections[0] as { name: { value: string }; arguments: { name: { value: string } }[] };
    expect(root.name.value).toBe('viewerCardModLogs');
    expect(root.arguments.map((a) => a.name.value)).toEqual(['channelID', 'targetID']);
    expect(JSON.stringify(MESSAGES_QUERY)).not.toMatch(/token|authorization|oauth/i);
    expect(USER_ID_QUERY.definitions[0]!.operation).toBe('query');
  });

  it('finds the Apollo client on a provider above an element, and nothing else', () => {
    const client = { query: vi.fn(), watchQuery: vi.fn(), cache: {} };
    const el = document.createElement('div');
    (el as unknown as Record<string, unknown>)['__reactFiber$x'] = { memoizedProps: {}, return: { memoizedProps: { value: { client } }, return: null } };
    expect(findClient(document, [el])).toBe(client);
    const lookalike = document.createElement('div');
    (lookalike as unknown as Record<string, unknown>)['__reactFiber$x'] = { memoizedProps: { client: { query: () => 0 } }, return: null };
    expect(findClient(document, [lookalike, null])).toBeNull();
  });

  it('shapes Twitch’s answer: chat messages only, emote ids, the cursor and whether there is more', () => {
    const data = {
      viewerCardModLogs: {
        messages: {
          edges: [
            edge(UUID1, '2026-08-22T10:16:21.180548189Z', 'hi Kappa', { isDeleted: true, content: { text: 'hi Kappa', fragments: [{ text: 'hi ', content: null }, { text: 'Kappa', content: { __typename: 'Emote', id: '25' } }] } }),
            { cursor: 'c1', node: { __typename: 'ViewerCardModLogsModActionsMessage' } },
          ],
          pageInfo: { hasNextPage: true },
        },
      },
    };
    const page = shapeMessages(data)!;
    expect(page.cursor).toBe('c1');
    expect(page.more).toBe(true);
    expect(page.lines).toEqual([{ id: UUID1, sentAt: '2026-08-22T10:16:21.180548189Z', text: 'hi Kappa', deleted: true, parts: [{ text: 'hi ' }, { text: 'Kappa', emote: '25' }] }]);
    expect(shapeMessages({ viewerCardModLogs: null })).toBeNull();
    expect(shapeMessages(null)).toBeNull();
  });

  it('asks the id first when it isn’t known, never caches in Twitch’s store, and never throws', async () => {
    const query = vi.fn(async (o: { query: unknown; variables: unknown; fetchPolicy: string }) =>
      o.query === USER_ID_QUERY ? { data: { user: { id: '77' } } } : { data: { viewerCardModLogs: { messages: { edges: [edge(UUID1, '2026-08-22T10:00:00Z', 'first')], pageInfo: { hasNextPage: false } } } } },
    );
    const client = { query };
    const r = await answer(client, { rid: 'r1', channelID: '1', login: 'vay', targetID: null, cursor: null });
    expect(r).toMatchObject({ rid: 'r1', ok: true, userId: '77', more: false });
    expect(query).toHaveBeenCalledTimes(2);
    for (const call of query.mock.calls) expect((call[0] as { fetchPolicy: string }).fetchPolicy).toBe('no-cache');
    expect((query.mock.calls[1]![0] as { variables: unknown }).variables).toEqual({ channelID: '1', senderID: '77', cursor: null });
    expect(await answer(null, { rid: 'r2', channelID: '1', login: 'vay', targetID: '77', cursor: null })).toEqual({ rid: 'r2', ok: false, error: 'no-client', userId: '77' });
    const failing = { query: vi.fn(async () => Promise.reject(new Error('forbidden'))) };
    expect(await answer(failing, { rid: 'r3', channelID: '1', login: 'vay', targetID: '77', cursor: null })).toMatchObject({ ok: false, error: 'failed' });
  });

  it('turns down malformed requests', () => {
    expect(readRequest(JSON.stringify({ rid: 'a1', channelID: '12', login: 'vay', targetID: null, cursor: null }))).not.toBeNull();
    expect(readRequest(JSON.stringify({ rid: 'a1', channelID: '12x', login: 'vay' }))).toBeNull();
    expect(readRequest(JSON.stringify({ rid: 'a1', channelID: '12', login: '<b>' }))).toBeNull();
    expect(readRequest({ rid: 'a1' })).toBeNull();
    expect(readRequest('{')).toBeNull();
    expect(readRequest(JSON.stringify({ rid: 'a1', channelID: '12', login: 'vay', targetID: '1; drop', cursor: 'a b' }))).toMatchObject({ targetID: null, cursor: null });
  });

  it('answers a request on the page with no client found, round trip through the events', async () => {
    const stop = listen(document);
    const r = await askPage(document, { channelID: '12', login: 'vay', targetID: '77', cursor: null }, 1000);
    stop();
    expect(r).toEqual(expect.objectContaining({ ok: false, error: 'no-client' }));
  });
});

describe('what crosses into the content script', () => {
  const reply = (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) =>
    JSON.stringify({ rid: 'r1', ok: true, userId: '77', cursor: 'c1', more: true, lines: [{ id: UUID1, sentAt: '2026-08-22T10:16:21.180548189Z', text: 'hi', deleted: false, parts: [{ text: 'hi' }], ...line }], ...over });

  it('takes plain text, UUID ids, ISO times, digit ids and a short cursor', () => {
    const r = readReply(reply())!;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines[0]).toEqual({ id: UUID1, at: Date.parse('2026-08-22T10:16:21.180Z'), text: 'hi', deleted: false, parts: [{ text: 'hi' }] });
    expect(r.cursor).toBe('c1');
  });

  it('drops lines with a bad id or time, bad emote ids, and markup stays text', () => {
    const r = readReply(
      JSON.stringify({
        rid: 'r1',
        ok: true,
        userId: '77',
        cursor: null,
        more: true,
        lines: [
          { id: 'not-a-uuid', sentAt: '2026-08-22T10:00:00Z', text: 'x' },
          { id: UUID1, sentAt: 'yesterday', text: 'x' },
          { id: UUID2, sentAt: '2026-08-22T10:00:00Z', text: '<img src=x onerror=1>‮', parts: [{ text: 'a', emote: '../../evil' }, { text: 'b', emote: 'emotesv2_ab12' }, 5] },
        ],
      }),
    )!;
    expect(r.ok && r.lines).toEqual([{ id: UUID2, at: Date.parse('2026-08-22T10:00:00Z'), text: '<img src=x onerror=1>', deleted: false, parts: [{ text: 'a' }, { text: 'b', emote: 'emotesv2_ab12' }] }]);
    // No cursor: no "more".
    expect(r.ok && r.more).toBe(false);
  });

  it('turns down what isn’t a reply', () => {
    expect(readReply(reply({ rid: 'R!' }))).toBeNull();
    expect(readReply(reply({ userId: '7a' }))).toBeNull();
    expect(readReply(reply({ lines: 'x' }))).toBeNull();
    expect(readReply({ rid: 'r1' })).toBeNull();
    expect(readReply('not json')).toBeNull();
    expect(readReply(reply({ cursor: 'has space' }))).toMatchObject({ cursor: null, more: false });
    expect(readReply(JSON.stringify({ rid: 'r1', ok: false, error: 'whatever', userId: 'x' }))).toEqual({ rid: 'r1', ok: false, error: 'failed', userId: null });
  });

  it('reads ISO times with nanoseconds or an offset, and nothing else', () => {
    expect(isoMs('2026-08-22T10:16:21.180548189Z')).toBe(Date.parse('2026-08-22T10:16:21.180Z'));
    expect(isoMs('2026-08-22T10:16:21+02:00')).toBe(Date.parse('2026-08-22T08:16:21Z'));
    expect(isoMs('2026-08-22')).toBeNull();
    expect(isoMs(1)).toBeNull();
  });

  it('a reply for another request, or none at all, isn’t taken', async () => {
    const pending = askPage(document, { channelID: '12', login: 'vay', targetID: null, cursor: null }, 50);
    document.dispatchEvent(new CustomEvent(MODLOGS_REPLY, { detail: reply({ rid: 'other' }) }));
    expect(await pending).toBeNull();
  });

  it('sends only the channel id, the login, the id and the cursor', async () => {
    let sent: unknown = null;
    const on = (e: Event) => {
      sent = JSON.parse((e as CustomEvent<string>).detail);
      const rid = (sent as { rid: string }).rid;
      document.dispatchEvent(new CustomEvent(MODLOGS_REPLY, { detail: reply({ rid }) }));
    };
    document.addEventListener(MODLOGS_REQUEST, on);
    const r = await askPage(document, { channelID: '12', login: 'vay', targetID: '77', cursor: null }, 500);
    document.removeEventListener(MODLOGS_REQUEST, on);
    expect(r?.ok).toBe(true);
    expect(Object.keys(sent as object).sort()).toEqual(['channelID', 'cursor', 'login', 'rid', 'targetID']);
  });
});

describe('sources', () => {
  const src = (id: 'twitch' | 'logs', result: PageResult): LineSource & { calls: number } => {
    const s = { id, calls: 0, page: async () => (s.calls++, result) };
    return s;
  };
  const line = { id: UUID1, at: 1, parts: [{ text: 'x' }], deleted: false };

  it('follow the picked order', () => {
    expect(sourceOrder('recent')).toEqual(['recent']);
    expect(sourceOrder('twitch-logs')).toEqual(['logs']);
    expect(sourceOrder('twitch')).toEqual(['twitch']);
    expect(sourceOrder('off')).toEqual([]);
  });

  it('Twitch first; logs.cyex.app only when Twitch has nothing', async () => {
    const t = src('twitch', { kind: 'lines', lines: [line], next: 'c' });
    const l = src('logs', { kind: 'lines', lines: [line], next: null });
    const got = await firstPage([t, l]);
    expect(got.source?.id).toBe('twitch');
    expect(l.calls).toBe(0);
    const t2 = src('twitch', { kind: 'error', reason: 'failed' });
    const got2 = await firstPage([t2, l]);
    expect(got2.source?.id).toBe('logs');
    const t3 = src('twitch', { kind: 'lines', lines: [], next: null });
    expect((await firstPage([t3, l])).source?.id).toBe('logs');
  });

  it('nothing anywhere: the most telling reason', async () => {
    const none = await firstPage([src('twitch', { kind: 'error', reason: 'failed' }), src('logs', { kind: 'error', reason: 'permission' })]);
    expect(none.source).toBeNull();
    if (none.source) return;
    expect(emptyText(none.why)).toEqual({ text: 'Earlier messages from logs.cyex.app need your OK.', settings: true });
    expect(emptyText([{ id: 'twitch', result: { kind: 'none' } }, { id: 'logs', result: { kind: 'error', reason: 'opted-out' } }]).text).toMatch(/asked logs.cyex.app not to keep/);
    expect(emptyText([{ id: 'twitch', result: { kind: 'error', reason: 'failed' } }]).text).toMatch(/mods, the broadcaster/);
    expect(emptyText([{ id: 'twitch', result: { kind: 'none' } }, { id: 'logs', result: { kind: 'none' } }]).text).toBe('No earlier messages found.');
    expect(emptyText([{ id: 'twitch', result: { kind: 'none' } }, { id: 'logs', result: { kind: 'error', reason: 'failed' } }]).text).toBe('Couldn’t load earlier messages.');
  });

  it('a source that throws counts as failed', async () => {
    const bad: LineSource = { id: 'twitch', page: async () => Promise.reject(new Error('x')) };
    const got = await firstPage([bad]);
    expect(got.source === null && got.why[0]!.result).toEqual({ kind: 'error', reason: 'failed' });
  });

  it('Twitch’s source keeps the id Twitch said, and pages by cursor', async () => {
    const ask = vi.fn(async (req: { cursor: string | null }) => ({ rid: 'r', ok: true as const, userId: '77', lines: [{ id: UUID1, at: 5, text: 'x', deleted: false, parts: [{ text: 'x' }] }], cursor: req.cursor ? null : 'c1', more: !req.cursor }));
    const t = twitchSource(ask, '12', 'vay', null);
    expect(await t.page(null)).toMatchObject({ kind: 'lines', next: 'c1' });
    expect(t.userId()).toBe('77');
    expect(await t.page('c1')).toMatchObject({ kind: 'lines', next: null });
    expect(ask.mock.calls[1]![0]).toEqual({ channelID: '12', login: 'vay', targetID: '77', cursor: 'c1' });
    expect(await twitchSource(async () => null, '12', 'vay', null).page(null)).toEqual({ kind: 'error', reason: 'failed' });
  });
});

describe('logs.cyex.app', () => {
  const raw = (id: string, ts: number, text: string) => `@emotes=25:0-4;id=${id};tmi-sent-ts=${ts};user-id=77;display-name=Vay :vay!vay@vay.tmi.twitch.tv PRIVMSG #chan :${text}`;

  it('filters recent messages locally, newest first, without disclosing the selected user', async () => {
    const fetch = vi.fn(async (_url:string) => ({messages:[
      raw(UUID1, 1764500000000, 'first'),
      raw(UUID2, 1764500000001, 'second'),
      raw(UUID1, 1764500000002, 'other').replace('user-id=77','user-id=11'),
    ]}));
    const source = recentSource(fetch,'chan','vay','77');
    expect(await source.page(null)).toMatchObject({kind:'lines',lines:[{id:UUID2},{id:UUID1}],next:null});
    expect(fetch.mock.calls[0]![0]).toBe('https://recent-messages.zneix.eu/api/v2/recent-messages/chan?limit=800');
  });

  it('uses cyex deck’s endpoints: by id, else by login, newest first, 100 a page with one lookahead', () => {
    const url = new URL(logsUserUrl('chan', { id: '77', login: 'vay' }, 50, Date.UTC(2026, 0, 2)));
    expect(url.origin + url.pathname).toBe('https://logs.cyex.app/channel/chan/userid/77');
    expect(Object.fromEntries(url.searchParams)).toEqual({ from: '2015-01-01T00:00:00Z', to: '2026-01-02T00:00:00.000Z', json: '1', reverse: '1', limit: '101', offset: '50' });
    expect(logsUserUrl('chan', { id: null, login: 'vay' }, 0, 0)).toMatch(/^https:\/\/logs\.cyex\.app\/channel\/chan\/user\/vay\?/);
    expect(optionalOrigin('https://logs.cyex.app/namehistory/77')).toBe(LOGS_ORIGIN);
    expect(allowed('https://logs.cyex.app/namehistory/77')).toBe(true);
    expect(allowed('https://logs.cyex.app/list')).toBe(false);
  });

  it('reads the IRC lines into card lines with Twitch emotes', () => {
    const { lines, count } = readLogLines({ messages: [{ raw: raw(UUID1, 1764500000000, 'Kappa hi') }, { raw: 'junk' }, 5] });
    expect(count).toBe(3);
    expect(lines).toEqual([{ id: UUID1, at: 1764500000000, name: 'Vay', badges: [], deleted: false, parts: [{ text: 'Kappa', emote: '25' }, { text: ' hi' }] }]);
    expect(readLogLines(null).lines).toEqual([]);
  });

  it('pages, says none for 404, and tells a missing permission or an opt-out apart', async () => {
    const full = { messages: Array.from({ length: 101 }, (_, i) => ({ raw: raw(UUID1, 1764500000000 + i, 'hi') })) };
    const fetch = vi.fn(async (url: string) => (url.includes('offset=0') ? full : { messages: [] }));
    const s = logsSource(fetch, 'chan', { login: 'vay', id: () => '77' }, () => 0);
    expect(await s.page(null)).toMatchObject({ kind: 'lines', next: '100' });
    expect(await s.page('100')).toEqual({ kind: 'lines', lines: [], next: null });
    expect(await logsSource(async () => null, 'chan', { login: 'vay', id: () => null }, () => 0).page(null)).toEqual({ kind: 'none' });
    const denied = logsSource(async () => Promise.reject(new Error('no_permission (0) for x')), 'chan', { login: 'vay', id: () => null }, () => 0);
    expect(await denied.page(null)).toEqual({ kind: 'error', reason: 'permission' });
    expect(failure(new Error('http (403) for x'))).toBe('opted-out');
    expect(failure(new Error('timeout (0) for x'))).toBe('failed');
  });

  it('reads earlier names, newest first, leaving out empty ones and bad dates', () => {
    const names = readNames([
      { user_login: 'old_one', first_timestamp: '2021-03-04T00:00:00Z', last_timestamp: '2022-01-01T00:00:00Z' },
      { user_login: ' ', first_timestamp: '2021-03-04T00:00:00Z', last_timestamp: '2022-01-01T00:00:00Z' },
      { user_login: 'vay', first_timestamp: '2022-01-02T00:00:00Z', last_timestamp: '2026-01-01T00:00:00Z' },
      { user_login: '<b>', first_timestamp: '2021-03-04T00:00:00Z' },
      { user_login: 'x', first_timestamp: 'soon' },
    ]);
    expect(names.map((n) => n.login)).toEqual(['vay', 'old_one']);
    expect(readNames({})).toEqual([]);
  });
});

describe('the card’s list', () => {
  it('keeps the display name and badges recorded with each historical message', () => {
    const raw = '@badges=moderator/1,subscriber/48;color=#9ACD32;display-name=Vay;tmi-sent-ts=1764500000000;user-id=77 :vay!vay@vay.tmi.twitch.tv PRIVMSG #chan :hello';
    const {lines} = readLogLines({messages:[{raw}]});
    const row = lineRow(document, lines[0]!, () => undefined, {animations:'on', tooltips:true}, Date.now());
    expect(row.querySelector('bdi')?.textContent).toBe('Vay');
    expect(row.querySelector('bdi')?.style.color).toBe('rgb(154, 205, 50)');
    expect(lines[0]?.badges?.[1]?.key).toBe('subscriber/48');
    expect([...row.querySelectorAll('.cyextv-uc-tag')].map(t => t.textContent)).toEqual(['moderator','Sub · 48 mo']);
    expect(row.querySelector('.cyextv-uc-text')?.textContent).toBe('hello');
  });

  it('renders English subscriber tenure without changing unrelated badge titles', () => {
    expect(subscriberTitle('Predplatiteľ na 4 roky')).toBe('Subscriber for 4 years');
    expect(subscriberTitle('Subscriber', '1')).toBe('Subscriber for 1 month');
    expect(subscriberTitle('Video Games Day')).toBeNull();
  });

  it('draws text with textContent, our emotes from the index, Twitch emotes by checked id', () => {
    const index = new EmoteIndex(['7tv']);
    index.setSets([{ provider: '7tv', scope: 'channel', id: 's', emotes: [{ provider: '7tv', id: 'e1', name: 'catJAM', animated: false, images: [{ scale: 1, url: 'https://cdn.7tv.app/emote/e1/1x.webp', width: 28, height: 28 }] }] } as never]);
    const now = new Date(2026, 0, 2, 12, 0).getTime();
    const row = lineRow(
      document,
      { id: UUID1, at: new Date(2026, 0, 1, 9, 5).getTime(), deleted: true, parts: [{ text: '<b>bold</b> catJAM ' }, { text: 'Kappa', emote: '25' }, { text: 'x', emote: '../evil' }] },
      (w) => index.find(w),
      { animations: 'on', tooltips: true },
      now,
    );
    expect(row.querySelector('b')).toBeNull();
    expect(row.querySelector('.cyextv-uc-text')!.textContent).toContain('<b>bold</b>');
    expect(row.querySelector('.cyextv-emote img')!.getAttribute('src')).toContain('cdn.7tv.app');
    const twitchImg = row.querySelector<HTMLImageElement>('.cyextv-uc-emote')!;
    expect(twitchImg.src).toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0');
    expect(row.querySelectorAll('.cyextv-uc-emote')).toHaveLength(1);
    expect(row.querySelector('.cyextv-uc-time')!.textContent).toBe('2026/01/01');
    expect(row.hasAttribute('data-deleted')).toBe(true);
    expect(stamp(now, now).text).toBe('12:00');
  });

  it('shows where the lines came from, Load more, the names, and the way to settings', () => {
    const log = new MessageLog();
    const opened = vi.fn();
    const more = vi.fn();
    const hooks = { find: () => undefined, opts: { animations: 'on' as const, tooltips: true }, now: 0, loadMore: more, openSettings: opened };
    const el = buildSection(document, 'vay', log, { loading: false, lines: [{ id: UUID1, at: 1, parts: [{ text: 'hi' }], deleted: false }], from: 'twitch', more: true, busy: false, note: null, names: [{ login: 'old_one', first: 0, last: Date.UTC(2022, 0, 1, 12) }] }, hooks);
    expect(el.querySelector('.cyextv-uc-from')!.textContent).toBe('From Twitch’s mod view');
    expect(el.querySelector('.cyextv-uc-count')!.textContent).toBe('1');
    el.querySelector<HTMLButtonElement>('.cyextv-uc-more')!.click();
    expect(more).toHaveBeenCalled();
    expect(el.querySelector('.cyextv-uc-names')!.textContent).toBe('Earlier names: old_one (2022/01/01)');
    const note = buildSection(document, 'vay', log, { loading: false, lines: null, from: null, more: false, busy: false, note: { text: 'Earlier messages from logs.cyex.app need your OK.', settings: true }, names: null }, hooks);
    expect(note.querySelector('.cyextv-uc-empty')).not.toBeNull();
    note.querySelector<HTMLButtonElement>('.cyextv-uc-link')!.click();
    expect(opened).toHaveBeenCalled();
    const loading = buildSection(document, 'vay', log, { loading: true, lines: null, from: null, more: false, busy: false, note: null, names: null }, hooks);
    expect(loading.querySelector('.cyextv-uc-from')!.textContent).toBe(LOOKING);
  });
});

describe('the feature on Twitch', () => {
  let time = new Date(2026, 0, 1, 9, 5).getTime();
  const raf = async () => {
    await new Promise((r) => setTimeout(r, 30));
  };
  const ctx = (settings = DEFAULTS, fetch?: FeatureContext['fetch']): FeatureContext => ({
    doc: document,
    site: twitch,
    settings,
    index: new EmoteIndex([]),
    now: () => time,
    channel: () => ({ platform: 'twitch', id: '12', login: 'chan' }),
    others: () => [],
    local: null,
    ...(fetch ? { fetch } : {}),
  });
  let onRequest: ((e: Event) => void) | null = null;
  afterEach(() => {
    if (onRequest) document.removeEventListener(MODLOGS_REQUEST, onRequest);
    onRequest = null;
    document.body.innerHTML = '';
  });
  const twitchAnswers = (ok: boolean) => {
    onRequest = (e) => {
      const req = JSON.parse((e as CustomEvent<string>).detail) as { rid: string };
      const detail = ok
        ? JSON.stringify({ rid: req.rid, ok: true, userId: '77', cursor: null, more: false, lines: [{ id: UUID1, sentAt: '2026-01-01T08:00:00Z', text: 'from twitch', parts: [{ text: 'from twitch' }] }] })
        : JSON.stringify({ rid: req.rid, ok: false, error: 'failed', userId: '77' });
      queueMicrotask(() => document.dispatchEvent(new CustomEvent(MODLOGS_REPLY, { detail })));
    };
    document.addEventListener(MODLOGS_REQUEST, onRequest);
  };
  const card = '<div data-a-target="viewer-card"><h4><a href="/vay">V</a></h4></div>';

  it('shows Twitch’s lines with the source, after the tab’s own first', async () => {
    twitchAnswers(true);
    const fetch = vi.fn(async () => []);
    const f = usercardMessages();
    f.start?.(ctx(merge({ chat: { usercardLogs:'twitch', usercardNames: false } }), fetch));
    f.message?.(document.createElement('div'), { sender: '77', login: 'vay', text: 'seen here', at: 1 });
    document.body.innerHTML = card;
    await raf();
    await raf();
    expect(document.querySelector('.cyextv-uc-text')!.textContent).toBe('from twitch');
    expect(document.querySelector('.cyextv-uc-from')!.textContent).toBe('From Twitch’s mod view');
    expect(fetch).not.toHaveBeenCalled();
    f.stop?.();
  });

  it('uses native history first for moderators without contacting external logs', async () => {
    twitchAnswers(true);
    const fetch = vi.fn(async () => []);
    const f = usercardMessages();
    try {
      document.documentElement.dataset.cyextvRole = 'mod';
      f.start?.(ctx(merge({chat:{usercardLogs:'recent'}}), fetch));
      document.body.innerHTML = card;
      await vi.waitFor(() => expect(document.querySelector('.cyextv-uc-text')?.textContent).toBe('from twitch'));
      expect(fetch).not.toHaveBeenCalled();
    } finally { delete document.documentElement.dataset.cyextvRole; f.stop?.(); }
  });

  it('pages session messages without any external history', async () => {
    const f = usercardMessages();
    try {
      f.start?.(ctx(merge({chat:{usercardLogs:'off'}})));
      for (let i = 0; i < 201; i++) f.message?.(document.createElement('div'), { sender:'77', login:'vay', text:String(i), at:i+1 });
      document.body.innerHTML = card;
      await vi.waitFor(() => expect(document.querySelector('.cyextv-uc-count')?.textContent).toBe('100+'));
      expect(document.querySelector('.cyextv-uc-text')?.textContent).toBe('101');
      document.querySelector<HTMLButtonElement>('.cyextv-uc-more')!.click();
      await vi.waitFor(() => expect(document.querySelector('.cyextv-uc-count')?.textContent).toBe('200+'));
      expect(document.querySelector('.cyextv-uc-row:last-child .cyextv-uc-text')?.textContent).toBe('200');
    } finally { f.stop?.(); }
  });

  it('gives the list its full height while lines are on their way, but not again after a missing permission', async () => {
    let answer: (v: unknown) => void = () => {};
    const fetch = vi.fn(() => new Promise((ok, no) => { answer = (v) => (v instanceof Error ? no(v) : ok(v)); }));
    const f = usercardMessages();
    const list = () => document.querySelector('.cyextv-uc-list');
    // Each time someone else: a person is looked up once.
    const open = async (who: string) => {
      document.querySelector('.viewer-card, [data-a-target="viewer-card"]')?.remove();
      await new Promise((r) => setTimeout(r, 40));
      const asked = fetch.mock.calls.length;
      document.body.insertAdjacentHTML('beforeend', card.replaceAll('vay', who).replaceAll('Vay', who));
      await vi.waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(asked));
      await vi.waitFor(() => expect(list()).not.toBeNull());
    };
    try {
      f.start?.(ctx(merge({chat:{usercardLogs:'twitch-logs'}}), fetch as never));
      await open('ada');
      expect(list()!.hasAttribute('data-room')).toBe(true);
      answer({ messages: [] });
      await vi.waitFor(() => expect(document.querySelector('.cyextv-uc-from')?.textContent).not.toContain('Looking'));
      expect(list()!.hasAttribute('data-room')).toBe(true);
      await open('bea');
      answer(new Error('no_permission'));
      await vi.waitFor(() => expect(list()!.hasAttribute('data-room')).toBe(false));
      // The next card says so from the start: "Looking…" would grow into that note a moment later.
      const note = document.querySelector('.cyextv-uc-foot')!.textContent;
      await open('cleo');
      expect(list()!.hasAttribute('data-room')).toBe(false);
      expect(document.querySelector('.cyextv-uc-foot')!.textContent).toBe(note);
      // Asked again all the same.
      answer({ messages: [] });
      await vi.waitFor(() => expect(document.querySelector('.cyextv-uc-foot')?.textContent).not.toBe(note));
    } finally { f.stop?.(); }
  });

  it('loads the next archive page on scroll and preserves position', async () => {
    const fetch = vi.fn(async (url: string) => {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return {messages:Array.from({length:offset ? 1 : 101}, (_,i) => ({
        raw: '@id=' + (i+offset) + ';tmi-sent-ts=1767254400000;user-id=77 :vay!vay@vay.tmi.twitch.tv PRIVMSG #chan :line ' + (offset+i),
      }))};
    });
    const f = usercardMessages();
    try {
      f.start?.(ctx(merge({chat:{usercardLogs:'twitch-logs'}}), fetch));
      document.body.innerHTML = card;
      await vi.waitFor(() => expect(document.querySelectorAll('.cyextv-uc-row')).toHaveLength(100));
      const list = document.querySelector<HTMLElement>('.cyextv-uc-list')!;
      Object.defineProperty(list, 'scrollHeight', { value: 1000 });
      list.scrollTop = 10;
      list.dispatchEvent(new Event('scroll'));
      await vi.waitFor(() => expect(document.querySelectorAll('.cyextv-uc-row')).toHaveLength(101));
      expect(document.querySelector('.cyextv-uc-row .cyextv-uc-text')?.textContent).toBe('line 100');
      expect(fetch.mock.calls[1]![0]).toContain('offset=100');
      expect(document.querySelector('.cyextv-uc-more')).toBeNull();
    } finally { f.stop?.(); }
  });

  it('selects logs.cyex.app and loads earlier names', async () => {
    twitchAnswers(false);
    const fetch = vi.fn(async (url: string) =>
      url.includes('/namehistory/')
        ? [{ user_login: 'old_one', first_timestamp: '2021-03-04T00:00:00Z', last_timestamp: '2022-01-01T00:00:00Z' }]
        : { messages: [{ raw: `@id=${UUID2};tmi-sent-ts=1767254400000;user-id=77 :vay!vay@vay.tmi.twitch.tv PRIVMSG #chan :from logs` }] },
    );
    const f = usercardMessages();
    f.start?.(ctx(merge({chat:{usercardLogs:'twitch-logs',usercardNames:true}}), fetch));
    f.message?.(document.createElement('div'), {sender:'77',login:'vay',text:'live',at:1});
    document.body.innerHTML = card;
    for (let i = 0; i < 4; i++) await raf();
    expect(document.querySelector('.cyextv-uc-text')!.textContent).toBe('from logs');
    expect(document.querySelector('.cyextv-uc-from')!.textContent).toBe('From logs.cyex.app');
    expect(document.querySelector('.cyextv-uc-names')!.textContent).toContain('old_one');
    expect(fetch.mock.calls.map((c) => c[0] as string).some((u) => u.startsWith('https://logs.cyex.app/channel/chan/userid/77?'))).toBe(true);
    f.stop?.();
  });

  it('brings the card’s logs into view when a name click asks, once the card is open', async () => {
    const f = usercardMessages();
    f.start?.(ctx(merge({ chat: { usercardLogs: 'off', usercardNames: false } })));
    const scrolled: string[] = [];
    const proto = Element.prototype as { scrollIntoView?: unknown };
    const before = proto.scrollIntoView;
    proto.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute('data-cyextv-usercard') ?? '');
    };
    try {
      document.dispatchEvent(new CustomEvent(LOGS_EVENT, { detail: { login: 'Vay' } }));
      await raf();
      expect(scrolled).toEqual([]);
      document.body.innerHTML = card;
      await raf();
      expect(scrolled).toEqual(['vay']);
      // Asked once: a later redraw doesn't scroll again.
      f.message?.(document.createElement('div'), { sender: '1', login: 'vay', text: 'again', at: 2 });
      await raf();
      expect(scrolled).toEqual(['vay']);
    } finally {
      proto.scrollIntoView = before;
      f.stop?.();
    }
  });

  it('off: no lookups, only the tab’s own messages', async () => {
    const fetch = vi.fn(async () => null);
    let asked = 0;
    onRequest = () => asked++;
    document.addEventListener(MODLOGS_REQUEST, onRequest);
    const f = usercardMessages();
    f.start?.(ctx(merge({ chat: { usercardLogs: 'off', usercardNames: false } }), fetch));
    document.body.innerHTML = card;
    await raf();
    expect(asked).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector('.cyextv-uc-foot')).toBeNull();
    f.stop?.();
  });
});

describe('settings', () => {
  it('default to recent messages without earlier names, and check every value', () => {
    expect(DEFAULTS.chat.usercardLogs).toBe('recent');
    expect(DEFAULTS.chat.usercardNames).toBe(false);
    expect(merge({ chat: { usercardLogs: 'evil', usercardNames: 'yes' } }).chat).toMatchObject({ usercardLogs: 'recent', usercardNames: false });
    expect(merge({ chat: { usercardLogs: 'twitch', usercardNames: false } }).chat).toMatchObject({ usercardLogs: 'twitch', usercardNames: false });
  });

  it('need logs.cyex.app only for logs.cyex.app’s parts', () => {
    expect(needsFor('chat.usercardLogs', merge({ chat: { usercardLogs: 'twitch-logs', usercardNames: false } })).origins).toEqual([LOGS_ORIGIN]);
    expect(needsFor('chat.usercardLogs', merge({ chat: { usercardLogs: 'twitch', usercardNames: false } })).origins).toEqual([]);
    expect(needsFor('chat.usercardNames', merge({ chat: { usercardLogs: 'off', usercardNames: true } })).origins).toEqual([LOGS_ORIGIN]);
    expect(needsFor('chat.usercardMessages', merge({ chat: { usercardMessages: false } })).origins).toEqual([]);
  });
});

describe('the background, for the menu over a site', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has-permission answers only for known keys, with checked settings', async () => {
    const check = vi.fn(async () => true);
    expect(await answerHasPermission({ key: 'history.enabled', settings: { history: { enabled: true } } }, check)).toBe(true);
    expect(check).toHaveBeenCalledWith('history.enabled', expect.objectContaining({ history: expect.objectContaining({ enabled: true }) }));
    for (const key of ['emotes', 'chat.usercardNotes', '__proto__', 5, undefined]) expect(await answerHasPermission({ key, settings: {} }, check)).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    expect(needsPermission('chat.usercardLogs')).toBe(true);
    expect(await answerHasPermission({ key: 'history.enabled' }, async () => Promise.reject(new Error('x')))).toBe(false);
  });

  it('release-unused gives back by the saved settings, not the asker’s', async () => {
    const area: ExtStorageArea = { get: async () => ({ [STORAGE_KEY]: { history: { enabled: true } } }), set: async () => {} };
    const release = vi.fn(async () => {});
    await releaseSaved(area, release);
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ history: expect.objectContaining({ enabled: true }) }));
  });
});

describe('the menu over a site', () => {
  type Data = Record<string, unknown>;
  const area = (d: Data): ExtStorageArea => ({
    get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
    set: async (items) => void Object.assign(d, items),
  });
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  let sync: Data;
  let sendMessage: ReturnType<typeof vi.fn>;
  function stub(granted: boolean) {
    sendMessage = vi.fn(async (m: { type: string }) => (m.type === 'has-permission' ? granted : undefined));
    vi.stubGlobal('chrome', {
      runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0.1.0' }), sendMessage, openOptionsPage: vi.fn(), onMessage: { addListener() {} } },
      tabs: { query: async () => [], create: vi.fn() },
      storage: { sync: area(sync), local: area({}), onChanged: { addListener() {} } },
    });
  }
  beforeEach(() => {
    resetMenuForTests();
    document.body.innerHTML = '<button id="opener">open</button>';
    sync = {};
  });
  afterEach(() => {
    resetMenuForTests();
    vi.unstubAllGlobals();
  });
  const shadow = () => document.getElementById(MENU_ID)!.shadowRoot!;
  async function open() {
    await openMenu({ opener: document.querySelector<HTMLButtonElement>('#opener') });
    shadow().querySelector<HTMLButtonElement>('[data-fk="nav:chat"]')!.click();
  }
  const historySwitch = () => shadow().querySelector<HTMLInputElement>('#sp-chat-history .switch')!;

  it('saves straight away when the background says it is granted already', async () => {
    sync[STORAGE_KEY] = { history: { enabled: false } };
    stub(true);
    await open();
    historySwitch().click();
    await flush();
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'has-permission', key: 'history.enabled' }));
    expect(merge(sync[STORAGE_KEY]).history.enabled).toBe(true);
    expect(shadow().querySelector('#sp-chat-history .perm-note')?.textContent).toContain('Browser access granted');
  });

  it('switching off saves and asks the background to give back what is unused', async () => {
    sync[STORAGE_KEY] = { history: { enabled: true } };
    stub(false);
    await open();
    historySwitch().click();
    await flush();
    expect(merge(sync[STORAGE_KEY]).history.enabled).toBe(false);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'release-unused' });
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'has-permission',ask:true }));
  });
});

describe('native chat integration', () => {
  it('opens the mentioned login with the original message ID and leaves links and email alone', async () => {
    const { linkMentions } = await import('../src/features/lines/messages');
    const { openMention } = await import('../src/main/react');
    const row = document.createElement('div');
    row.dataset.aTarget = 'chat-line-message';
    row.dataset.cyextvMsgid = UUID1;
    row.innerHTML = '<span class="mention-fragment">@Nora</span>, hey @user_2! x@y.com <a>@link</a>';
    const onUsernameClick = vi.fn();
    Object.assign(row, { __reactFiber$test: { return: { memoizedProps: { onUsernameClick } } } });
    linkMentions(row);
    linkMentions(row);
    const buttons = row.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    expect(row.textContent).toBe('@Nora, hey @user_2! x@y.com @link');
    expect(openMention(buttons[0]!)).toBe(true);
    expect(onUsernameClick).toHaveBeenCalledWith('nora', 'chat_message', UUID1, 0);
  });

  it('picks the recorded sub tier and month from channel art and rejects untrusted URLs', async () => {
    const { badgeCatalogue } = await import('../src/main/react');
    const list = document.createElement('div');
    const badge = { setID: 'subscriber', version: '48', image1x: 'https://static-cdn.jtvnw.net/badges/v1/' + UUID1 + '/1' };
    Object.assign(list, { __reactFiber$test: { memoizedProps: {
      globalBadgeData: { badges: [{ ...badge, image1x: 'https://example.org/' }] },
      data: { user: { broadcastBadges: [badge, { ...badge, version: '49', image1x: 'https://example.org/' }] } },
    } } });
    const art = badgeCatalogue(list);
    expect(art).toEqual({ 'subscriber/48': UUID1 });
    const el = buildSection(document, 'vay', new MessageLog(), {
      loading: false, lines: [{ id: UUID1, name: 'Vay', at: 1, parts: [], deleted: false, badges: [{ key: 'subscriber/48', label: 'Sub' }] }],
      from: 'logs', more: false, busy: false, note: null, names: null,
    }, { find: () => undefined, opts: { animations:'on', tooltips:true }, now: 0, artwork: () => art });
    expect(el.querySelector('img')?.src).toBe(badge.image1x.slice(0, -1) + '2');
  });

  it('sizes a disabled gift control nested beside follow and whisper without touching the header', async () => {
    const { markCardActions } = await import('../src/features/people/card-header');
    const card = document.createElement('div');
    card.innerHTML = '<button>Close</button><div><div><span><button disabled>Gift a Sub</button></span></div><div><div><button data-a-target="follow-button">Follow</button></div><div><button data-a-target="usercard-whisper-button">Whisper</button></div></div></div>';
    markCardActions(card);
    expect(card.querySelector('.cyextv-action-row')).toBe(card.lastElementChild);
    expect(card.querySelectorAll('.cyextv-card-action')).toHaveLength(3);
    expect(card.querySelector('button:disabled')?.classList.contains('cyextv-card-action')).toBe(true);
    expect(card.firstElementChild?.className).toBe('');
  });

  it('compacts the padded outer bar including More without resizing moderation controls', async () => {
    const { markCardActions } = await import('../src/features/people/card-header');
    const card = document.createElement('div');
    card.innerHTML = '<section><div><div><button>Gift a Sub</button><button data-a-target="unfollow-button">Heart</button><button data-a-target="usercard-whisper-button">Whisper</button></div><div><button aria-label="More">…</button></div></div></section><div><button>Ban</button><button>Warn</button></div>';
    markCardActions(card);
    expect(card.querySelector('.cyextv-action-row')).toBe(card.firstElementChild);
    expect(card.querySelectorAll('.cyextv-card-action')).toHaveLength(4);
    expect(card.lastElementChild?.querySelector('[class]')).toBeNull();
  });
});

it('keeps details above native mod tabs and never shows a second panel', async () => {
  const { arrangeCard, cardTabClick } = await import('../src/features/people/card-layout');
  const card = document.createElement('div');
  card.className = 'viewer-card';
  card.innerHTML = '<div role="tablist"><button role="tab">Messages</button><button role="tab">Mod Actions</button><button role="tab">Mod Comments</button></div><div data-cyextv-cardfacts></div><div data-cyextv-modbar></div><details data-cyextv-usercard-notes></details><div data-cyextv-usercard></div>';
  card.addEventListener('click', cardTabClick);
  arrangeCard(card);
  expect(card.children[0]?.hasAttribute('data-cyextv-cardfacts')).toBe(true);
  expect(card.children[2]?.tagName).toBe('DETAILS');
  expect(card.children[3]?.getAttribute('role')).toBe('tablist');
  card.querySelectorAll('button')[1]!.click();
  expect(card.querySelector<HTMLElement>('[data-cyextv-usercard]')!.hidden).toBe(true);
});

it('caps counters and marks only full pages with more history', async () => {
  const { messageCount } = await import('../src/features/people/usercard');
  expect([99,100,200,300,1000].map(n => messageCount(n,true))).toEqual(['99','100+','200+','300+','999+']);
  expect(messageCount(100,false)).toBe('100');
  expect(messageCount(1000,false)).toBe('999+');
});

it('a dark name on the card is lightened like in chat, while that setting is on', () => {
  const line = { id: 'a', at: 1, parts: [{ text: 'hi' }], deleted: false, name: 'nora', color: '#0000ff' };
  const color = (readable: boolean) => lineRow(document, line, () => undefined, { animations: 'on', tooltips: true, readable }, 2).querySelector<HTMLElement>('.cyextv-uc-name')!.style.color;
  expect(color(false)).toBe('rgb(0, 0, 255)');
  expect(color(true)).not.toBe('rgb(0, 0, 255)');
  document.documentElement.classList.add('tw-root--theme-light');
  expect(color(true)).toBe('rgb(0, 0, 255)');
  document.documentElement.classList.remove('tw-root--theme-light');
});
