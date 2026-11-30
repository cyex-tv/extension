// The user card's Twitch mod-view messages: the protocol between the content script and the
// page-world script (src/main/modlogs.ts). The page script runs Twitch's own viewer-card query
// through the page's own GraphQL client, so we never see, copy or send a token: Twitch decides
// who gets an answer (the channel's mods, the broadcaster, and anyone on their own card).
//
// Both directions are DOM events on `document` with a JSON string as `detail` (a string crosses
// between the worlds in every browser; objects don't). Anything on the page can send or read
// these events, so each side checks what it gets: the content script takes only plain text,
// digit ids, UUID message ids, ISO timestamps and a short cursor, and builds every node itself.

/** Content script to page: "the messages of this user in this channel". */
export const MODLOGS_REQUEST = 'cyextv:modlogs';
/** Page to content script: the answer, matched by `rid`. */
export const MODLOGS_REPLY = 'cyextv:modlogs-reply';

export type ModLogsRequest = {
  /** Matches the reply to the request. */
  rid: string;
  /** Twitch's channel ID (digits). */
  channelID: string;
  /** The card's login; the page script looks up the ID when `targetID` is null. */
  login: string;
  targetID: string | null;
  /** Twitch's cursor for the next, older page. */
  cursor: string | null;
};

/** A piece of a message: text, or a Twitch emote (its ID) with the text it stands for. */
export type Part = { text: string; emote?: string };
export type TwitchLine = { id: string; at: number; text: string; deleted: boolean; parts: Part[] };

export type ModLogsError = 'no-client' | 'failed' | 'bad-request';
export type ModLogsReply =
  | { rid: string; ok: true; userId: string; lines: TwitchLine[]; cursor: string | null; more: boolean }
  | { rid: string; ok: false; error: ModLogsError; userId: string | null };

export const RID = /^[a-z0-9]{1,24}$/;
export const DIGITS = /^\d{1,20}$/;
export const LOGIN = /^[a-z0-9_]{1,25}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Twitch's emote IDs: digits, or `emotesv2_` and hex. */
export const EMOTE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Twitch's cursors are opaque, printable and short. */
export const CURSOR = /^[\x21-\x7e]{1,512}$/;
const ISO = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const MAX_LINES = 100;
export const MAX_PARTS = 200;
export const MAX_TEXT = 2000;

/** Control characters and bidi overrides out, as in chat history. */
export const cleanText = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '');

/** An ISO time (Twitch sends nanoseconds) as ms, or null. */
export function isoMs(v: unknown): number | null {
  if (typeof v !== 'string' || v.length > 40) return null;
  const m = ISO.exec(v);
  if (!m) return null;
  const ms = Date.parse(`${m[1]}${m[2] ? m[2].slice(0, 4) : ''}${m[3]}`);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.length <= MAX_TEXT ? cleanText(v) : null);

function readLine(v: unknown): TwitchLine | null {
  if (!isObj(v) || typeof v.id !== 'string' || !UUID.test(v.id)) return null;
  const at = isoMs(v.sentAt);
  const body = text(v.text);
  if (at === null || body === null) return null;
  const parts: Part[] = [];
  if (Array.isArray(v.parts)) {
    for (const p of v.parts.slice(0, MAX_PARTS)) {
      if (!isObj(p)) continue;
      const t = text(p.text);
      if (t === null) continue;
      if (typeof p.emote === 'string' && EMOTE_ID.test(p.emote) && t.trim()) parts.push({ text: t, emote: p.emote });
      else if (t) parts.push({ text: t });
    }
  }
  return { id: v.id, at, text: body, deleted: v.deleted === true, parts: parts.length ? parts : [{ text: body }] };
}

/** The page's reply, checked field by field; null when it isn't one (or isn't well-formed). */
export function readReply(detail: unknown): ModLogsReply | null {
  if (typeof detail !== 'string' || detail.length > 1_000_000) return null;
  let v: unknown;
  try {
    v = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.rid !== 'string' || !RID.test(v.rid)) return null;
  const userId = typeof v.userId === 'string' && DIGITS.test(v.userId) ? v.userId : null;
  if (v.ok !== true) {
    const error: ModLogsError = v.error === 'no-client' || v.error === 'bad-request' ? v.error : 'failed';
    return { rid: v.rid, ok: false, error, userId };
  }
  if (!userId || !Array.isArray(v.lines)) return null;
  const lines = v.lines.slice(0, MAX_LINES).flatMap((l) => readLine(l) ?? []);
  const cursor = typeof v.cursor === 'string' && CURSOR.test(v.cursor) ? v.cursor : null;
  return { rid: v.rid, ok: true, userId, lines, cursor, more: v.more === true && cursor !== null };
}

/** The content script's request, checked by the page script. */
export function readRequest(detail: unknown): ModLogsRequest | null {
  if (typeof detail !== 'string' || detail.length > 2000) return null;
  let v: unknown;
  try {
    v = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.rid !== 'string' || !RID.test(v.rid)) return null;
  if (typeof v.channelID !== 'string' || !DIGITS.test(v.channelID)) return null;
  if (typeof v.login !== 'string' || !LOGIN.test(v.login)) return null;
  const targetID = typeof v.targetID === 'string' && DIGITS.test(v.targetID) ? v.targetID : null;
  const cursor = typeof v.cursor === 'string' && CURSOR.test(v.cursor) ? v.cursor : null;
  return { rid: v.rid, channelID: v.channelID, login: v.login, targetID, cursor };
}

let seq = 0;

/**
 * Asks the page script (content-script side). Resolves to the checked reply, or null when none
 * comes in `timeoutMs` (no page script, Twitch slow) or it isn't well-formed.
 */
export function askPage(doc: Document, req: Omit<ModLogsRequest, 'rid'>, timeoutMs = 8000): Promise<ModLogsReply | null> {
  const rid = `r${Date.now().toString(36)}${(seq++).toString(36)}`.slice(0, 24);
  const win = doc.defaultView;
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: ModLogsReply | null) => {
      if (done) return;
      done = true;
      doc.removeEventListener(MODLOGS_REPLY, onReply);
      clearTimeout(timer);
      resolve(r);
    };
    const onReply = (e: Event) => {
      const r = readReply((e as CustomEvent<unknown>).detail);
      if (r && r.rid === rid) finish(r);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    doc.addEventListener(MODLOGS_REPLY, onReply);
    const Ev = (win?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
    doc.dispatchEvent(new Ev(MODLOGS_REQUEST, { detail: JSON.stringify({ rid, ...req }) }));
  });
}
