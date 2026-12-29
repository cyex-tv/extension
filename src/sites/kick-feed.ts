// How the page script (src/main/kick-feed.ts) hands the content script every message Kick holds,
// drawn or not: a DOM event with a JSON string as `detail`, sent only while the content script asks
// (an attribute on <html>; a new value asks for everything again). Kick draws only the rows near
// the view, so a tab in the background or a paused chat has most messages in its list alone.
import { CHANNEL_ID } from './index';

export const FEED_EVENT = 'cyextv:kick-feed';
export const WANT_FEED = 'data-cyextv-want-feed';
/** Sent on a row the page script hasn't tagged yet: it does so at once, and looks at the list. */
export const TAG_EVENT = 'cyextv:kick-tag';
/** Messages in one event, at most (Kick keeps 300, and 1500 while its chat is paused). */
export const FEED_MAX = 1500;
export const FEED_TEXT_MAX = 2000;

export type FeedItem = {
  id: string;
  sender: string;
  /** The name as written; the login is the same in lower case, as on the row. */
  name: string;
  /** When it was sent (ms). */
  sent: number;
  text: string;
  color?: string;
  badges?: string[];
  reply?: string;
  /** Loaded with the chat, never news. */
  old?: boolean;
  deleted?: boolean;
  /** The stand-in ID your own message had until Kick confirmed it. */
  was?: string;
};
export type Feed = { channel: string; items: FeedItem[] };

/** A piece of a message: words, or one of Kick's own emotes by its ID (`text` is its name, or '', see `emoteWords`). */
export type FeedPart = { text: string; emote?: string; kick?: true };

const ID = /^[\w-]{1,64}$/;
const NAME = /^[\w.-]{1,40}$/;
const SLUG = /^[a-z0-9_-]{1,40}$/;
const BADGE = /^[a-z0-9_-]{1,40}$/;
const EMOTE = /\[emote:(\d+):([^\]]*)\]/g;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readItem(v: unknown): FeedItem | null {
  if (!isObject(v)) return null;
  const { id, sender, name, sent, text, color, badges, reply, was } = v;
  if (typeof id !== 'string' || !ID.test(id) || typeof sender !== 'string' || !CHANNEL_ID.test(sender)) return null;
  if (typeof name !== 'string' || !NAME.test(name) || typeof text !== 'string' || text.length > FEED_TEXT_MAX) return null;
  // A time in ms, as on the rows (12 to 14 digits).
  if (typeof sent !== 'number' || !Number.isInteger(sent) || sent < 1e11 || sent >= 1e14) return null;
  return {
    id,
    sender,
    name,
    sent,
    text,
    ...(typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color) ? { color } : {}),
    badges: Array.isArray(badges) ? badges.filter((b): b is string => typeof b === 'string' && BADGE.test(b)).slice(0, 12) : [],
    ...(typeof reply === 'string' && NAME.test(reply) ? { reply: reply.toLowerCase() } : {}),
    old: v.old === true,
    deleted: v.deleted === true,
    ...(typeof was === 'string' && ID.test(was) ? { was } : {}),
  };
}

/** The event's `detail`, checked piece by piece: the page can send this event too. */
export function readFeed(detail: unknown): Feed | null {
  if (typeof detail !== 'string' || detail.length > 4_000_000) return null;
  try {
    const v: unknown = JSON.parse(detail);
    if (!isObject(v) || typeof v.channel !== 'string' || !SLUG.test(v.channel) || !Array.isArray(v.items)) return null;
    return { channel: v.channel, items: v.items.slice(0, FEED_MAX).map(readItem).filter((i) => i !== null) };
  } catch {
    return null;
  }
}

/**
 * The words one of Kick's own emotes counts as: its name, when it looks like one. The sender writes
 * that name, and others see only the picture.
 */
export const emoteWords = (name: string): string => (/^\w{1,100}$/.test(name) ? name : '');

/** Kick writes its own emotes as `[emote:id:name]`: the message as words and emotes. */
export function feedParts(text: string): FeedPart[] {
  const out: FeedPart[] = [];
  let at = 0;
  for (const m of text.matchAll(EMOTE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: emoteWords(m[2]!), emote: m[1]!, kick: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
