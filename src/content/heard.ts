// Every message of the chat, drawn or not, on a site whose page script hands them over (Kick, see
// src/sites/kick-feed.ts). Kept per page, not per App: after a settings change the next App knows
// what was heard before, so nothing is news twice. Without a feed this stays empty and the lines
// drawn count, as on Twitch.
import type { HeardInfo } from '../features/types';
import { FEED_EVENT, type FeedItem, type FeedPart, WANT_FEED, feedParts, readFeed } from '../sites/kick-feed';

/** Messages remembered, at most: more than Kick itself keeps while its chat is paused. */
export const HEARD_MAX = 2000;

/** One message as heard; `at` as in MessageInfo (0: it came with the chat). */
export type Heard = FeedItem & { channel: string; at: number; parts: FeedPart[]; /** The features had it: the first time it can be news. */ passed?: true };

export class HeardLog {
  private all = new Map<string, Heard>();
  /** Channels something came of. */
  private covered = new Set<string>();
  /** Drawn before they were heard: they had their chance as a line. */
  private drawn = new Set<string>();

  get(id: string): Heard | undefined {
    return this.all.get(id);
  }

  /** The latest `n`, oldest first. */
  latest(n: number): Heard[] {
    return [...new Set(this.all.values())].slice(-n);
  }

  /** All of one channel, oldest first. */
  of(channel: string): Heard[] {
    return this.latest(HEARD_MAX).filter((m) => m.channel === channel);
  }

  /** Whether the feed works in this channel: a line without an ID is no message of its own then. */
  covers(channel: string | undefined): boolean {
    return !!channel && this.covered.has(channel);
  }

  /** A line that alerts and counts by itself, as nothing was heard of it. */
  sawLine(id: string): void {
    this.drawn.add(id);
    if (this.drawn.size > HEARD_MAX) this.drawn.delete(this.drawn.values().next().value!);
  }

  /** Takes one event in: what is new, and what is known but deleted now. */
  take(detail: unknown, now: number): { channel: string; heard: Heard[]; deleted: Heard[] } | null {
    const feed = readFeed(detail);
    if (!feed) return null;
    const heard: Heard[] = [];
    const deleted: Heard[] = [];
    this.covered.add(feed.channel);
    if (this.covered.size > 50) this.covered.delete(this.covered.values().next().value!);
    for (const item of feed.items) {
      const known = this.all.get(item.id) ?? (item.was ? this.all.get(item.was) : undefined);
      if (known) {
        // Your own message, confirmed: found under both IDs, and still the one it was.
        this.all.set(item.id, known);
        if (item.deleted && !known.deleted) {
          known.deleted = true;
          deleted.push(known);
        }
        continue;
      }
      const m: Heard = { ...item, channel: feed.channel, at: item.old || item.deleted || this.drawn.has(item.id) ? 0 : now, parts: feedParts(item.text) };
      this.all.set(m.id, m);
      heard.push(m);
    }
    while (this.all.size > HEARD_MAX) this.all.delete(this.all.keys().next().value!);
    return { channel: feed.channel, heard, deleted };
  }
}

const logs = new WeakMap<Document, { log: HeardLog; ask: string }>();

/** The page's log, and the words that ask its page script for the feed. */
export function heardOn(doc: Document): { log: HeardLog; ask: string } {
  let mine = logs.get(doc);
  // A content script that starts anew (an update) asks with other words, and gets it all again.
  if (!mine) logs.set(doc, (mine = { log: new HeardLog(), ask: String(Date.now()) }));
  return mine;
}

/** Asks for the feed and hands over each part. Returns the way to stop. */
export function listenHeard(doc: Document, now: () => number, news: (n: NonNullable<ReturnType<HeardLog['take']>>) => void): () => void {
  const { log, ask } = heardOn(doc);
  const on = (e: Event) => {
    const got = log.take((e as CustomEvent).detail, now());
    if (got && (got.heard.length || got.deleted.length)) news(got);
  };
  doc.addEventListener(FEED_EVENT, on);
  doc.documentElement.setAttribute(WANT_FEED, ask);
  return () => {
    doc.removeEventListener(FEED_EVENT, on);
    doc.documentElement.removeAttribute(WANT_FEED);
  };
}

/** What features get of a message heard. */
export function heardInfo(m: Heard): HeardInfo {
  return {
    id: m.id,
    sender: m.sender,
    login: m.name.toLowerCase(),
    text: m.parts.map((p) => p.text).join('').replace(/\s+/g, ' ').trim(),
    at: m.at,
    sent: m.sent,
    parts: m.parts,
    badges: m.badges ?? [],
    replyTo: m.reply ?? null,
    name: m.name,
    color: m.color ?? '',
    ...(m.deleted ? { deleted: true } : {}),
  };
}
