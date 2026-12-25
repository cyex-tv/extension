// The user card uses the selected source. Recent filters a channel page locally.
// 1. Twitch's own mod view (the viewer card's mod logs), asked by the page-world script through
//    the page's own GraphQL client (src/modlogs.ts, src/main/modlogs.ts). Nothing leaves the
//    browser through us; Twitch answers mods, the broadcaster, and anyone on their own card.
// 2. logs.cyex.app (optional host permission), the same endpoints cyex deck's usercard uses:
//    `/channel/{channel}/userid/{id}` (or `/user/{login}`) for the messages, newest first, 100 a
//    page by offset, and `/namehistory/{id}` for earlier names. Sent: the channel's and the
//    person's login or id, nothing else.
//
// Every string goes into the card with textContent; our emotes are drawn from the emote index,
// Twitch's from Twitch's CDN by checked id.
import { parseColor, readable } from '../looks/readable';
import type { Find } from '../../chat/tokenize';
import { tokenize } from '../../chat/tokenize';
import { EMOTE_CLASS, type RenderOptions, emoteElement } from '../../chat/render';
import type { Site } from '../../sites/index';
import { type ModLogsReply, type Part, DIGITS, LOGIN, askPage, cleanText, isoMs } from '../../modlogs';
import type { FetchJson } from '../../providers/types';
import type { UsercardLogs } from '../../settings';
import { recentLines, recentUrl } from '../history';
import { HISTORY_SERVICE_MAX } from '../../settings';
import { fragments, parseIrc, toLine, readHistory, type HistoryLine } from '../history/irc';

export type LineBadge = { label: string; src?: string; key?: string };
export type LineIdentity = { color?: string; name?: string; badges?: LineBadge[] };
/** A piece of a line; `kick` marks one of Kick's own emotes (its id), drawn from Kick's CDN. */
export type CardPart = Part & { kick?: true };
export type CardLine = LineIdentity & { id: string; at: number; parts: CardPart[]; deleted: boolean };
export type SourceId = 'recent' | 'twitch' | 'logs';
export type Failure = 'permission' | 'opted-out' | 'failed';
export type PageResult = { kind: 'lines'; lines: CardLine[]; next: string | null } | { kind: 'none' } | { kind: 'error'; reason: Failure };

export interface LineSource {
  readonly id: SourceId;
  page(cursor: string | null): Promise<PageResult>;
}

export const LOGS_BASE = 'https://logs.cyex.app';
/** Logs go back to before logs.cyex.app existed. */
const LOGS_FROM = '2015-01-01T00:00:00Z';
export const LOGS_PAGE = 100;

/** The sources to try, in order. */
export function sourceOrder(mode: UsercardLogs): SourceId[] {
  return mode === 'recent' ? ['recent'] : mode === 'twitch-logs' ? ['logs'] : mode === 'twitch' ? ['twitch'] : [];
}

export type FirstPage =
  | { source: LineSource; lines: CardLine[]; next: string | null }
  /** Nothing from any source; `why`: each source's answer, in the order tried. */
  | { source: null; why: { id: SourceId; result: PageResult }[] };

/** The first source (in order) that has lines; the next ones are only asked when it has none. Never throws. */
export async function firstPage(sources: readonly LineSource[]): Promise<FirstPage> {
  const why: { id: SourceId; result: PageResult }[] = [];
  for (const s of sources) {
    const result = await s.page(null).catch((): PageResult => ({ kind: 'error', reason: 'failed' }));
    if (result.kind === 'lines' && result.lines.length) return { source: s, lines: result.lines, next: result.next };
    why.push({ id: s.id, result: result.kind === 'lines' ? { kind: 'none' } : result });
  }
  return { source: null, why };
}

// --- Twitch ----------------------------------------------------------------------------------------

export type Ask = (req: { channelID: string; login: string; targetID: string | null; cursor: string | null }) => Promise<ModLogsReply | null>;

/** Twitch's mod view, through the page script. `userId()`: the person's id once Twitch said it. */
export function twitchSource(ask: Ask, channelID: string, login: string, targetID: string | null): LineSource & { userId(): string | null } {
  let userId = targetID;
  return {
    id: 'twitch',
    userId: () => userId,
    async page(cursor) {
      if (!DIGITS.test(channelID) || !LOGIN.test(login)) return { kind: 'error', reason: 'failed' };
      const r = await ask({ channelID, login, targetID: userId, cursor });
      if (r?.userId) userId = r.userId;
      if (!r || !r.ok) return { kind: 'error', reason: 'failed' };
      if (!r.lines.length) return { kind: 'none' };
      return { kind: 'lines', lines: r.lines.map((l) => ({ id: l.id, at: l.at, parts: l.parts, deleted: l.deleted })), next: r.more ? r.cursor : null };
    },
  };
}

export const pageAsk =
  (doc: Document, timeoutMs?: number): Ask =>
  (req) =>
    askPage(doc, req, timeoutMs);

// --- logs.cyex.app ---------------------------------------------------------------------------------

/** A person's messages in a channel, newest first, from `offset`. By id where known, else by login. */
export function logsUserUrl(channel: string, who: { id: string | null; login: string }, offset: number, now: number): string {
  const q = new URLSearchParams({ from: LOGS_FROM, to: new Date(now).toISOString(), json: '1', reverse: '1', limit: String(LOGS_PAGE + 1), offset: String(offset) });
  const path = who.id ? `userid/${encodeURIComponent(who.id)}` : `user/${encodeURIComponent(who.login)}`;
  return `${LOGS_BASE}/channel/${encodeURIComponent(channel)}/${path}?${q}`;
}

export const namesUrl = (id: string) => `${LOGS_BASE}/namehistory/${encodeURIComponent(id)}`;

function cardLine(l: HistoryLine): CardLine {
  const parts = fragments(l.text, l.emotes).map((f): Part => (f.kind === 'emote' ? { text: f.name, emote: f.id } : { text: cleanText(f.text) }));
  return { id: l.id, at: l.at, parts, deleted: l.deleted, name: l.displayName, ...(l.color ? { color: l.color } : {}),
    badges: l.badges.slice(0, 12).map(({name, version}) => ({
      key: name + '/' + version,
      label: name === 'subscriber' && /^[1-9]\d{0,2}$/.test(version) ? 'Sub · ' + version + ' mo' : name.replaceAll('-', ' '),
    })) };
}

// The service has a channel window, not a per-user archive. Never send it the target's identity.
export function recentSource(fetch: FetchJson, channel: string, login: string, id: string | null): LineSource {
  let matches: CardLine[] = [];
  return {
    id: 'recent',
    async page(cursor) {
      if (!LOGIN.test(channel) || !LOGIN.test(login)) return { kind: 'error', reason: 'failed' };
      if (!cursor) {
        try {
          const raw = recentLines(await fetch(recentUrl(channel, HISTORY_SERVICE_MAX)));
          matches = readHistory(raw ?? [], HISTORY_SERVICE_MAX)
            .filter(l => l.kind === 'message' && l.at && (id && l.userId ? id === l.userId : l.login === login))
            .reverse().map(cardLine);
        } catch (e) { return { kind: 'error', reason: failure(e) }; }
      }
      const offset = Number(cursor ?? 0);
      const lines = matches.slice(offset, offset + LOGS_PAGE);
      const end = offset + lines.length;
      return lines.length ? { kind: 'lines', lines, next: end < matches.length ? String(end) : null } : { kind: 'none' };
    },
  };
}

/** logs.cyex.app's lines (raw IRC) as card lines, in the order given; anything else is left out. */
export function readLogLines(data: unknown): { lines: CardLine[]; count: number } {
  const m = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).messages : null;
  if (!Array.isArray(m)) return { lines: [], count: 0 };
  const lines: CardLine[] = [];
  for (const x of m) {
    const raw = typeof x === 'object' && x !== null ? (x as { raw?: unknown }).raw : null;
    const irc = typeof raw === 'string' ? parseIrc(raw) : null;
    const l = irc ? toLine(irc) : null;
    if (!l || l.kind !== 'message' || !l.at) continue;
    lines.push(cardLine(l));
  }
  return { lines, count: m.length };
}

/** What a failed fetch through the background means. */
export function failure(e: unknown): Failure {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.includes('no_permission')) return 'permission';
  if (msg.includes('(403)')) return 'opted-out';
  return 'failed';
}

/** logs.cyex.app, through the background's fetch. `who.id` is read at each page (Twitch may have said it). */
export function logsSource(fetch: FetchJson, channel: string, who: { login: string; id: () => string | null }, now: () => number): LineSource {
  const until = now();
  return {
    id: 'logs',
    async page(cursor) {
      const offset = cursor && /^\d{1,6}$/.test(cursor) ? Number(cursor) : 0;
      const id = who.id();
      if (!LOGIN.test(channel) || !LOGIN.test(who.login)) return { kind: 'error', reason: 'failed' };
      let data: unknown;
      try {
        data = await fetch(logsUserUrl(channel, { id: id && DIGITS.test(id) ? id : null, login: who.login }, offset, until));
      } catch (e) {
        return { kind: 'error', reason: failure(e) };
      }
      if (data === null) return { kind: 'none' };
      const { lines, count } = readLogLines(data);
      if (!lines.length && !offset) return { kind: 'none' };
      return { kind: 'lines', lines: lines.slice(0, LOGS_PAGE), next: count > LOGS_PAGE ? String(offset + LOGS_PAGE) : null };
    },
  };
}

export type NameChange = { login: string; first: number; last: number };

/** logs.cyex.app's name history, newest first; empty names and bad dates left out; at most 20. */
export function readNames(data: unknown): NameChange[] {
  if (!Array.isArray(data)) return [];
  const out: NameChange[] = [];
  for (const n of data) {
    if (typeof n !== 'object' || n === null) continue;
    const o = n as Record<string, unknown>;
    const login = typeof o.user_login === 'string' ? o.user_login.trim().toLowerCase() : '';
    const first = isoMs(o.first_timestamp);
    const last = isoMs(o.last_timestamp) ?? first;
    if (!LOGIN.test(login) || first === null || last === null) continue;
    out.push({ login, first, last });
  }
  return out.sort((a, b) => b.last - a.last).slice(0, 20);
}

/** Earlier names (not the one they use now); never throws, null when it couldn't ask. */
export async function loadNames(fetch: FetchJson, id: string, current: string): Promise<NameChange[] | null> {
  if (!DIGITS.test(id)) return null;
  try {
    return readNames(await fetch(namesUrl(id))).filter((n) => n.login !== current);
  } catch {
    return null;
  }
}

// --- Drawing ---------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
/** `yyyy/mm/dd`, the cyex date format. */
export const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
};
export const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** `HH:mm` today, the date before that; the full time in the tooltip. */
export function stamp(ms: number, now: number): { text: string; title: string } {
  const title = `${day(ms)} ${hm(ms)}`;
  return { text: day(ms) === day(now) ? hm(ms) : day(ms), title };
}

/** A Twitch emote id that may go into a CDN address. */
const TWITCH_EMOTE = /^[A-Za-z0-9_-]{1,64}$/;
/** A Kick emote id. */
const KICK_EMOTE = /^\d{1,20}$/;

/**
 * A message body as parts, with the site's own emotes (Kick's) kept as emotes, so the card can
 * draw them later; null when it has none (the plain text does). Our emotes go back to their words.
 */
export function nativeParts(body: Element, site: Pick<Site, 'nativeEmote'>): CardPart[] | null {
  const out: CardPart[] = [];
  let text = '';
  let found = false;
  const walk = (n: Node) => {
    if (n instanceof Element) {
      const own = n.hasAttribute('data-emote-id') ? site.nativeEmote?.(n) : null;
      if (own) {
        if (text) out.push({ text });
        text = '';
        out.push({ text: own.name, emote: own.id, kick: true });
        found = true;
      } else if (n.classList.contains(EMOTE_CLASS) || n.classList.contains('cyextv-zw')) text += (n as HTMLElement).dataset.text ?? '';
      else if (n instanceof HTMLImageElement) text += n.alt;
      else n.childNodes.forEach(walk);
    } else if (n.nodeType === 3) text += n.nodeValue ?? '';
  };
  walk(body);
  if (!found) return null;
  if (text) out.push({ text });
  // Spaces as the plain text has them: runs made one, none at the ends.
  for (const p of out) if (!p.kick) p.text = p.text.replace(/\s+/g, ' ');
  const first = out[0]!, last = out[out.length - 1]!;
  if (!first.kick) first.text = first.text.trimStart();
  if (!last.kick) last.text = last.text.trimEnd();
  return out.filter((p) => p.kick || p.text);
}

/** A name's colour as "Readable name colors" draws it in chat: light enough for the card, dark enough for Twitch's light one. */
function onCard(doc: Document, color: string): string {
  const own = parseColor(color);
  const light = doc.documentElement.classList.contains('tw-root--theme-light');
  return own ? `rgb(${readable(own, light ? [255, 255, 255] : [24, 24, 27]).join(', ')})` : color;
}

/** One fetched line: time, then the message with our emotes and Twitch's. Text only through textContent. */
export function lineRow(doc: Document, l: CardLine, find: Find, opts: RenderOptions & { readable?: boolean }, now: number): HTMLElement {
  const row = doc.createElement('div');
  row.className = 'cyextv-uc-row';
  if (l.deleted) row.setAttribute('data-deleted', '');
  const t = doc.createElement('span');
  t.className = 'cyextv-uc-time';
  const s = stamp(l.at, now);
  t.textContent = s.text;
  t.title = l.deleted ? `${s.title}, deleted` : s.title;
  const x = doc.createElement('span');
  x.className = 'cyextv-uc-text';
  for (const p of l.parts) {
    if (p.emote && (p.kick ? KICK_EMOTE : TWITCH_EMOTE).test(p.emote)) {
      const img = doc.createElement('img');
      img.className = 'cyextv-uc-emote';
      img.src = p.kick ? `https://files.kick.com/emotes/${p.emote}/fullsize` : `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(p.emote)}/default/dark/1.0`;
      img.alt = p.text;
      img.title = p.text;
      img.loading = 'lazy';
      img.decoding = 'async';
      x.append(img);
      continue;
    }
    for (const tok of tokenize(p.text, find)) {
      if (tok.kind === 'text') x.append(doc.createTextNode(tok.text));
      else x.append(emoteElement(doc, tok, opts));
    }
  }
  const body = doc.createElement('span');
  body.className = 'cyextv-uc-body';
  for (const badge of l.badges ?? []) {
    // Kick draws some badges as inline SVGs; those were kept as data URLs (pictures only, no script).
    if (badge.src && (/^https:\/\//.test(badge.src) || badge.src.startsWith('data:image/svg+xml;'))) {
      const img = doc.createElement('img');
      img.className = 'cyextv-uc-badge';
      img.src = badge.src;
      img.alt = img.title = badge.label;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      body.append(img);
    } else {
      const chip = doc.createElement('span');
      chip.className = 'cyextv-uc-tag';
      chip.textContent = badge.label;
      body.append(chip);
    }
  }
  if (l.name) {
    const name = doc.createElement('bdi');
    name.className = 'cyextv-uc-name';
    name.textContent = l.name;
    if (l.color && /^(?:#[a-f0-9]{6}|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\))$/i.test(l.color)) name.style.color = opts.readable ? onCard(doc, l.color) : l.color;
    body.append(name, ': ');
  }
  body.append(x);
  row.append(t, body);
  return row;
}

export const FROM_TEXT: Record<SourceId, string> = { recent: 'From recent-messages.zneix.eu', twitch: 'From Twitch’s mod view', logs: 'From logs.cyex.app' };

/** The quiet line when no source had anything: the most telling reason, in the order tried. */
export function emptyText(why: { id: SourceId; result: PageResult }[]): { text: string; settings: boolean } {
  const recent = why.find(w => w.id === 'recent')?.result;
  if (recent) {
    if (recent.kind === 'error' && recent.reason === 'permission') return { text: 'Allow recent-messages.zneix.eu to load earlier messages.', settings: true };
    return { text: recent.kind === 'error' ? 'Couldn’t load recent messages.' : 'No matches in recent chat. Try logs.cyex.app for earlier messages.', settings: true };
  }
  const logs = why.find((w) => w.id === 'logs')?.result;
  if (logs?.kind === 'error' && logs.reason === 'permission') return { text: 'Earlier messages from logs.cyex.app need your OK.', settings: true };
  if (logs?.kind === 'error' && logs.reason === 'opted-out') return { text: 'They asked logs.cyex.app not to keep their messages.', settings: false };
  if (logs?.kind === 'error') return { text: 'Couldn’t load earlier messages.', settings: false };
  // Twitch alone: it answers only mods, the broadcaster and your own card (and says no the same way it fails).
  if (!logs) return { text: 'Twitch shows earlier messages to mods, the broadcaster and on your own card.', settings: false };
  return { text: 'No earlier messages found.', settings: false };
}
