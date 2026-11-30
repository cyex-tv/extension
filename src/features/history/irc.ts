// Twitch IRC lines, as the recent-messages service and logs.cyex.app hand them back, read into
// plain records: tags (unescaped), sender, text, /me, Twitch emote positions (in code points, as
// Twitch counts them), badges, replies, and which lines were deleted (the service's `rm-deleted`
// tag, or a later CLEARMSG / CLEARCHAT in the same batch). Everything is checked: a line that
// doesn't parse is skipped, never half-read.

export type Badge = { name: string; version: string };
/** A Twitch emote in a message: its ID and the code points it covers (`end` inclusive). */
export type TwitchEmote = { id: string; start: number; end: number };

export type HistoryLine = {
  kind: 'message' | 'notice';
  /** Twitch's message ID, when given. */
  id: string;
  login: string;
  /** Digits, or empty. */
  userId: string;
  displayName: string;
  /** `#rrggbb`, or empty. */
  color: string;
  badges: Badge[];
  text: string;
  /** Sent with /me. */
  action: boolean;
  emotes: TwitchEmote[];
  /** When it was sent (ms); 0 when unknown. */
  at: number;
  deleted: boolean;
  /** The message this one answers, when it is a reply. */
  reply: { login: string; text: string } | null;
};

export type Irc = { tags: Record<string, string>; prefix: string; command: string; params: string[] };

const TEXT_MAX = 2000;
const LOGIN = /^[a-z0-9_]{1,25}$/;
const EMOTE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** IRCv3 tag value escapes: `\:` `;`, `\s` space, `\\` backslash, `\r` `\n`; a lone backslash goes. */
export function unescapeTag(v: string): string {
  return v.replace(/\\(.?)/g, (_, c: string) => ({ ':': ';', s: ' ', '\\': '\\', r: '\r', n: '\n' })[c] ?? c);
}

/** One raw line, or null when it isn't IRC. */
export function parseIrc(raw: string): Irc | null {
  if (typeof raw !== 'string' || raw.length > 16384) return null;
  let rest = raw.replace(/\r?\n$/, '');
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    for (const part of rest.slice(1, sp).split(';')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const key = eq < 0 ? part : part.slice(0, eq);
      tags[key] = eq < 0 ? '' : unescapeTag(part.slice(eq + 1));
    }
    rest = rest.slice(sp + 1).trimStart();
  }
  let prefix = '';
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1).trimStart();
  }
  const params: string[] = [];
  const trail = rest.indexOf(' :');
  const head = trail >= 0 ? rest.slice(0, trail) : rest;
  const words = head.split(' ').filter(Boolean);
  const command = words.shift()?.toUpperCase() ?? '';
  if (!/^[A-Z]+$|^\d{3}$/.test(command)) return null;
  params.push(...words);
  if (trail >= 0) params.push(rest.slice(trail + 2));
  return { tags, prefix, command, params };
}

/** `name/version,name/version`, checked. */
export function parseBadges(tag: string | undefined): Badge[] {
  if (!tag) return [];
  return tag.split(',').flatMap((b) => {
    const [name = '', version = ''] = b.split('/');
    return /^[a-z0-9_-]{1,40}$/i.test(name) && /^[a-z0-9_-]{0,40}$/i.test(version) ? [{ name, version }] : [];
  });
}

/** `id:0-4,6-10/id2:12-16` as positions inside a text of `length` code points; overlapping or out-of-range ones are dropped. */
export function parseEmotes(tag: string | undefined, length: number): TwitchEmote[] {
  if (!tag) return [];
  const out: TwitchEmote[] = [];
  for (const group of tag.split('/')) {
    const colon = group.indexOf(':');
    if (colon < 0) continue;
    const id = group.slice(0, colon);
    if (!EMOTE_ID.test(id)) continue;
    for (const range of group.slice(colon + 1).split(',')) {
      const m = /^(\d{1,5})-(\d{1,5})$/.exec(range);
      if (!m) continue;
      const start = Number(m[1]);
      const end = Number(m[2]);
      if (end < start || end >= length) continue;
      out.push({ id, start, end });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out.filter((e, i) => i === 0 || e.start > out[i - 1]!.end);
}

const color = (v: string | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
// eslint-disable-next-line no-control-regex
export const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '');

/** A chat line, or null for anything that isn't a message or a notice to show. */
export function toLine(irc: Irc): HistoryLine | null {
  const t = irc.tags;
  if (irc.command !== 'PRIVMSG' && irc.command !== 'USERNOTICE') return null;
  const nick = irc.prefix.split('!')[0]?.toLowerCase() ?? '';
  const login = (t.login ?? nick).toLowerCase();
  let text = irc.params[1] ?? '';
  let action = false;
  const me = /^\u0001ACTION (.*)\u0001?$/s.exec(text);
  if (me) {
    action = true;
    text = me[1]!.replace(/\u0001$/, '');
  }
  if (text.length > TEXT_MAX) text = text.slice(0, TEXT_MAX);
  const at = Number(t['tmi-sent-ts'] ?? t['rm-received-ts'] ?? 0);
  const base = {
    id: /^[a-f0-9-]{1,64}$/i.test(t.id ?? '') ? t.id! : '',
    userId: /^\d{1,20}$/.test(t['user-id'] ?? '') ? t['user-id']! : '',
    displayName: clean(t['display-name'] ?? '').trim().slice(0, 60) || login,
    color: color(t.color),
    badges: parseBadges(t.badges),
    at: Number.isFinite(at) && at > 0 ? at : 0,
    deleted: t['rm-deleted'] === '1',
  };
  if (irc.command === 'USERNOTICE') {
    const system = clean(t['system-msg'] ?? '').trim().slice(0, 500);
    if (!system && !text) return null;
    // Sub and gift notices: the system's words, then what the person wrote, if anything.
    return { ...base, kind: 'notice', login: LOGIN.test(login) ? login : '', text, action: false, emotes: parseEmotes(t.emotes, [...text].length), reply: system ? { login: '', text: system } : null };
  }
  if (!LOGIN.test(login)) return null;
  const parentLogin = (t['reply-parent-user-login'] ?? '').toLowerCase();
  const reply = LOGIN.test(parentLogin) ? { login: parentLogin, text: clean(t['reply-parent-msg-body'] ?? '').slice(0, 300) } : null;
  return { ...base, kind: 'message', login, text, action, emotes: parseEmotes(t.emotes, [...text].length), reply };
}

/**
 * The lines to show, oldest first: messages and notices, with deletions applied (CLEARMSG by
 * message ID, CLEARCHAT for a person's earlier lines or, without one, everything before it).
 * At most `limit`, the newest kept.
 */
export function readHistory(raw: readonly unknown[], limit: number): HistoryLine[] {
  const lines: HistoryLine[] = [];
  for (const r of raw) {
    if (typeof r !== 'string') continue;
    const irc = parseIrc(r);
    if (!irc) continue;
    if (irc.command === 'CLEARMSG') {
      const target = irc.tags['target-msg-id'];
      for (const l of lines) if (target && l.id === target) l.deleted = true;
      continue;
    }
    if (irc.command === 'CLEARCHAT') {
      const who = irc.params[1]?.toLowerCase();
      for (const l of lines) if (!who || l.login === who) l.deleted = true;
      continue;
    }
    const line = toLine(irc);
    if (line) lines.push(line);
  }
  return lines.slice(-Math.max(1, limit));
}

export type Fragment = { kind: 'text'; text: string } | { kind: 'emote'; id: string; name: string };

/** The text cut into plain parts and Twitch emotes, by code point (emoji count as one, as Twitch counts them). */
export function fragments(text: string, emotes: readonly TwitchEmote[]): Fragment[] {
  const chars = [...text];
  const out: Fragment[] = [];
  let at = 0;
  for (const e of emotes) {
    if (e.start < at || e.end >= chars.length) continue;
    if (e.start > at) out.push({ kind: 'text', text: chars.slice(at, e.start).join('') });
    out.push({ kind: 'emote', id: e.id, name: chars.slice(e.start, e.end + 1).join('') });
    at = e.end + 1;
  }
  if (at < chars.length) out.push({ kind: 'text', text: chars.slice(at).join('') });
  return out;
}
