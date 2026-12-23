// When a desktop notification is shown, as plain rules the content script and the background
// both use. Mentions: a live message (not history, not the backlog at load), from someone else,
// with the switch on, and (by default) only while the tab isn't the one in use; at most one every
// 10 seconds per chat. Live alerts: a followed channel that wasn't live in the last 10 minutes.
import type { NotifySettings } from '../../settings';

export const CHANNEL_LOGIN = /^[a-z0-9_]{2,25}$/;
/** Kick's channel addresses have a hyphen where the name has an underscore. */
const KICK_CHANNEL = /^[a-z0-9_-]{2,40}$/;
/** One mention notification per chat this often, at most; the rest still show in chat. */
export const MENTION_GAP_MS = 10_000;
/** A channel seen live within this long isn't news when it shows up again. */
export const LIVE_FORGET_MS = 10 * 60_000;
export const TEXT_MAX = 200;

export type NotifyRequest =
  | { kind: 'mention' | 'highlight'; platform: 'twitch' | 'kick'; channel: string; login: string; text: string }
  | { kind: 'live'; platform: 'twitch'; channel: string; text: string }
  /** New items under Twitch's notification bell: only their count is on the page. */
  | { kind: 'bell'; count: number };

const clean = (s: string, max: number) => {
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : t;
};

/** A request from a content script, checked field by field; null when anything is off. */
export function readNotifyRequest(raw: unknown): NotifyRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === 'bell') return typeof o.count === 'number' && Number.isInteger(o.count) && o.count > 0 && o.count < 1000 ? { kind: 'bell', count: o.count } : null;
  const channel = typeof o.channel === 'string' ? o.channel.toLowerCase() : '';
  const text = typeof o.text === 'string' ? clean(o.text, TEXT_MAX) : '';
  if (!(o.platform === 'kick' ? KICK_CHANNEL : CHANNEL_LOGIN).test(channel)) return null;
  if (o.kind === 'live') return o.platform === 'twitch' ? { kind: 'live', platform: 'twitch', channel, text } : null;
  if ((o.kind !== 'mention' && o.kind !== 'highlight') || (o.platform !== 'twitch' && o.platform !== 'kick')) return null;
  const login = typeof o.login === 'string' ? o.login.toLowerCase() : '';
  if (!/^[a-z0-9_.-]{1,40}$/.test(login) || !text) return null;
  return { kind: o.kind, platform: o.platform, channel, login, text };
}

export type MentionCheck = {
  settings: NotifySettings;
  /** When the message reached us; 0 for history and the backlog at load. */
  at: number;
  /** The sender is you (or one of your names). */
  own: boolean;
  /** The tab is visible and its window in use. */
  focused: boolean;
  now: number;
  /** When this chat last notified, or -Infinity. */
  last: number;
  /** Streamer mode is on and keeps notifications quiet. */
  streamerMode?: boolean;
};

export function shouldNotifyMention(c: MentionCheck): boolean {
  if (!c.settings.mentions || c.streamerMode) return false;
  if (c.at <= 0 || c.own) return false;
  if (c.settings.onlyUnfocused && c.focused) return false;
  return c.now - c.last >= MENTION_GAP_MS;
}

/** Whether a document counts as in use (visible, and its window focused). */
export function isFocused(doc: Document): boolean {
  return !doc.hidden && (typeof doc.hasFocus !== 'function' || doc.hasFocus());
}

/**
 * Channels that went live since the last look. `seen` (login → last time seen live) is updated in
 * place. The first look only learns who is live (`seen` empty and `primed` false): nothing is news.
 */
export function newlyLive(seen: Map<string, number>, live: readonly string[], now: number, primed: boolean): string[] {
  const fresh: string[] = [];
  for (const raw of live) {
    const login = raw.toLowerCase();
    if (!CHANNEL_LOGIN.test(login)) continue;
    const last = seen.get(login);
    if (primed && (last === undefined || now - last > LIVE_FORGET_MS)) fresh.push(login);
    seen.set(login, now);
  }
  // Forget the ones long gone, so the map stays small.
  for (const [login, at] of seen) if (now - at > LIVE_FORGET_MS * 6) seen.delete(login);
  return [...new Set(fresh)];
}
