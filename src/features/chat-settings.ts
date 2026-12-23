// Settings for the chat parity features (names, lines, similar messages, badge highlights,
// the message box, emote effects), each group with its defaults and a `merge` that takes
// anything stored and falls back per field. Kept apart from src/settings.ts so that file only
// wires the groups in. Defaults follow cyex deck unless the site already does it itself.
// Lists that can grow past synced storage's 8 KB per item (quick replies, custom commands,
// emote aliases) are kept on the device instead: src/features/composer/lists.ts.

import { type When, readWhen } from './highlights/when';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const int = (v: unknown, min: number, max: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
const color = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');

// --- Names ------------------------------------------------------------------------------------

/** How a chatter's name shows: display name, "Display (login)" when they differ beyond case, login, "login (Display)". */
export type NameDisplay = 'display' | 'both' | 'login' | 'loginDisplay';
export const NAME_DISPLAYS: readonly NameDisplay[] = ['display', 'both', 'login', 'loginDisplay'];
/** What a click on a chatter's name does. `card` is the site's own user card. */
export type NameClick = 'card' | 'reply' | 'mention' | 'copy' | 'timeout' | 'logs' | 'none' | 'ban';
export const NAME_CLICKS: readonly NameClick[] = ['card', 'reply', 'mention', 'copy', 'timeout', 'logs', 'none', 'ban'];
export type ClickKey = 'plain' | 'ctrl' | 'shift' | 'middle';
export const CLICK_KEYS: readonly ClickKey[] = ['plain', 'ctrl', 'shift', 'middle'];

export type NameSettings = { display: NameDisplay; click: Record<ClickKey, NameClick> };
/** cyex deck's: the card for a click with or without Ctrl or Shift, nothing for the middle button. */
export const NAME_DEFAULTS: NameSettings = { display: 'both', click: { plain: 'card', ctrl: 'card', shift: 'card', middle: 'none' } };

export function mergeNames(v: unknown): NameSettings {
  const o = isObj(v) ? v : {};
  const c = isObj(o.click) ? o.click : {};
  const d = NAME_DEFAULTS;
  return {
    display: oneOf(o.display, NAME_DISPLAYS, d.display),
    click: Object.fromEntries(CLICK_KEYS.map((k) => [k, oneOf(c[k], NAME_CLICKS, d.click[k])])) as Record<ClickKey, NameClick>,
  };
}

// --- Lines --------------------------------------------------------------------------------------

export type MeStyle = 'none' | 'italic' | 'colored' | 'both';
export type MentionStyle = 'default' | 'colored' | 'painted';
export type LineSettings = {
  /** Ticks on the chat's scrollbar edge at highlighted lines; a click jumps there. */
  scrollMarks: boolean;
  /** A line with the date when it changes between two messages. */
  daySeparators: boolean;
  /** /me messages: Twitch colours them already, so "colored" is the site's own look. */
  meStyle: MeStyle;
  /** @mentions in the mentioned person's colour, or with their name paint. */
  mentionStyle: MentionStyle;
  /** Twitch shared chat: lines from the other channels of the session. */
  hideShared: boolean;
};
// Scroll marks start off: they never drew before 2026/12/23, and their placement still needs work
// (they don't follow a chat that moves, and sit over cards and the scroll bar).
export const LINE_DEFAULTS: LineSettings = { scrollMarks: false, daySeparators: true, meStyle: 'colored', mentionStyle: 'colored', hideShared: false };

export function mergeLines(v: unknown): LineSettings {
  const o = isObj(v) ? v : {};
  const d = LINE_DEFAULTS;
  return {
    scrollMarks: bool(o.scrollMarks, d.scrollMarks),
    daySeparators: bool(o.daySeparators, d.daySeparators),
    meStyle: oneOf(o.meStyle, ['none', 'italic', 'colored', 'both'] as const, d.meStyle),
    mentionStyle: oneOf(o.mentionStyle, ['default', 'colored', 'painted'] as const, d.mentionStyle),
    hideShared: bool(o.hideShared, d.hideShared),
  };
}

// --- Similar messages (R9K) -------------------------------------------------------------------------

export type SimilarMode = 'off' | 'dim' | 'hide';
export type SimilarSettings = {
  mode: SimilarMode;
  /** Percent alike, 50 to 100. */
  threshold: number;
  /** Seconds a message is compared against, 1 to SIMILAR_MAX_AGE (cyex deck's 600). */
  maxAge: number;
  /** How many of the latest messages are compared, 1 to 20 (deck stops at 5; ours was wider already). */
  depth: number;
  /** Only against the same chatter's earlier messages. */
  sameUser: boolean;
  /** Your own messages are checked too (cyex deck's "Check your own messages"). */
  own: boolean;
};
export const SIMILAR_MAX_AGE = 600;
export const SIMILAR_DEFAULTS: SimilarSettings = { mode: 'off', threshold: 90, maxAge: 5, depth: 3, sameUser: true, own: false };

export function mergeSimilar(v: unknown): SimilarSettings {
  const o = isObj(v) ? v : {};
  const d = SIMILAR_DEFAULTS;
  return {
    mode: oneOf(o.mode, ['off', 'dim', 'hide'] as const, d.mode),
    threshold: int(o.threshold, 50, 100, d.threshold),
    maxAge: int(o.maxAge, 1, SIMILAR_MAX_AGE, d.maxAge),
    depth: int(o.depth, 1, 20, d.depth),
    sameUser: bool(o.sameUser, d.sameUser),
    own: bool(o.own, d.own),
  };
}

// --- Highlights by badge, highlight look ------------------------------------------------------------

/** A badge rule (Highlights → Badges): lines from someone wearing this badge. */
export type BadgeRule = { badge: string; color: string; sound: boolean; show?: boolean; notify?: boolean; when?: When };
export type HighlightStyle = 'standard' | 'minimal' | 'none';

/** cyex deck's built-in highlights the extension didn't have: replies to you, channel-point highlights, and notice rows. */
export type BuiltinKey = 'replies' | 'redeemed' | 'subs' | 'announcements' | 'watchStreaks';
export const BUILTIN_KEYS: readonly BuiltinKey[] = ['replies', 'redeemed', 'subs', 'announcements', 'watchStreaks'];
export type Builtin = {
  on: boolean;
  /** `#rrggbb`; empty: the built-in's own (BUILTIN_COLORS). */
  color: string;
  sound: boolean;
  /** Also keep it in the mentions list. */
  show: boolean;
  /** A desktop notification too (needs Notifications → mentions on). */
  notify: boolean;
};
/** cyex deck's colours: replies like your name, points and notices in Twitch purple, streaks cyan. */
export const BUILTIN_COLORS: Record<BuiltinKey, string> = { replies: '#3d7bff', redeemed: '#a970ff', subs: '#a970ff', announcements: '#a970ff', watchStreaks: '#4fd6ff' };
const builtin = (show = false): Builtin => ({ on: true, color: '', sound: false, show, notify: false });

export type HighlightSettings = {
  badges: BadgeRule[];
  /** Standard: tint and bar; minimal: the bar only; none: neither (words-only marks stay). */
  style: HighlightStyle;
  /** The tint's strength in percent, 5 to 60. */
  opacity: number;
  /** Deck's built-ins, each on by default; replies also go to the mentions list. Sounds start off. */
  builtins: Record<BuiltinKey, Builtin>;
  /** Silent chats: channel logins where nothing plays a sound or notifies. */
  muted: string[];
  /** Ignores also match look-alike letters. */
  lookalikes: boolean;
};
export const MAX_BADGE_RULES = 20;
export const MAX_MUTED = 100;
export const HIGHLIGHT_DEFAULTS: HighlightSettings = {
  badges: [],
  style: 'standard',
  opacity: 18,
  builtins: { replies: builtin(true), redeemed: builtin(), subs: builtin(), announcements: builtin(), watchStreaks: builtin() },
  muted: [],
  lookalikes: false,
};
/** Badge names as the page script writes them: lower case, `_` for spaces. */
export const BADGE_NAME = /^[a-z0-9_-]{1,40}$/;

export function badgeRule(o: Obj): BadgeRule | null {
  const badge = typeof o.badge === 'string' ? o.badge.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40) : '';
  if (!BADGE_NAME.test(badge)) return null;
  const when = readWhen(o.when);
  return { badge, color: color(o.color), sound: bool(o.sound, false), ...(o.show === true ? { show: true } : {}), ...(o.notify === true ? { notify: true } : {}), ...(when ? { when } : {}) };
}

function mergeBuiltin(v: unknown, d: Builtin): Builtin {
  const o = isObj(v) ? v : {};
  return { on: bool(o.on, d.on), color: color(o.color), sound: bool(o.sound, d.sound), show: bool(o.show, d.show), notify: bool(o.notify, d.notify) };
}

const LOGIN = /^[a-z0-9_]{2,25}$/;
const logins = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? [...new Set(v.flatMap((x) => (typeof x === 'string' ? [x.trim().replace(/^[#@]/, '').toLowerCase()] : [])).filter((x) => LOGIN.test(x)))].slice(0, max) : [];

export function mergeHighlight(v: unknown): HighlightSettings {
  const o = isObj(v) ? v : {};
  const d = HIGHLIGHT_DEFAULTS;
  const rules = Array.isArray(o.badges) ? o.badges.flatMap((r) => (isObj(r) ? (badgeRule(r) ?? []) : [])).slice(0, MAX_BADGE_RULES) : [];
  const b = isObj(o.builtins) ? o.builtins : {};
  return {
    badges: rules,
    style: oneOf(o.style, ['standard', 'minimal', 'none'] as const, d.style),
    opacity: int(o.opacity, 5, 60, d.opacity),
    builtins: Object.fromEntries(BUILTIN_KEYS.map((k) => [k, mergeBuiltin(b[k], d.builtins[k])])) as Record<BuiltinKey, Builtin>,
    muted: logins(o.muted, MAX_MUTED),
    lookalikes: bool(o.lookalikes, d.lookalikes),
  };
}

// --- Message box ---------------------------------------------------------------------------------

export type ColonMode = 'off' | 'colon' | 'always';
export type MatchMode = 'start' | 'includes';
export type ComposerSettings = {
  /** A button by the message box with your saved phrases. */
  quickReplies: boolean;
  /** Your own `/name` commands, expanded before sending. */
  commands: boolean;
  /** Ctrl+Enter (Cmd+Enter) sends and keeps the text in the box. */
  ctrlEnter: boolean;
  /** Twitch turns down the same message twice within 30 s; this varies it with an invisible tag character. */
  bypassDuplicate: boolean;
  /** Tab after `/` finishes the site's commands and yours. */
  commandCompletion: boolean;
  /** Emote suggestions: off, after ":" only, or for any word. */
  colon: ColonMode;
  match: MatchMode;
  /** Emoji in the suggestions too. */
  emoji: boolean;
};
export const COMPOSER_DEFAULTS: ComposerSettings = {
  quickReplies: false,
  commands: true,
  ctrlEnter: true,
  bypassDuplicate: false,
  commandCompletion: true,
  colon: 'colon',
  match: 'start',
  emoji: false,
};

export function mergeComposer(v: unknown): ComposerSettings {
  const o = isObj(v) ? v : {};
  const d = COMPOSER_DEFAULTS;
  const b = (k: keyof ComposerSettings) => bool(o[k], d[k] as boolean);
  return {
    quickReplies: b('quickReplies'),
    commands: b('commands'),
    ctrlEnter: b('ctrlEnter'),
    bypassDuplicate: b('bypassDuplicate'),
    commandCompletion: b('commandCompletion'),
    colon: oneOf(o.colon, ['off', 'colon', 'always'] as const, d.colon),
    match: oneOf(o.match, ['start', 'includes'] as const, d.match),
    emoji: b('emoji'),
  };
}

// --- Emote looks ----------------------------------------------------------------------------------

export type UnlistedStyle = 'blur' | 'hide' | 'show';
export type EmoteFxSettings = {
  /** 7TV emotes their owner hasn't listed (not reviewed for the public catalogue). */
  unlisted: UnlistedStyle;
  /** BTTV's w! h! v! z! and FFZ's modifier emotes (flip, rotate, wide, grow). */
  effects: boolean;
  /** cyex.tv's emote modifiers: `KEKW+w`, `catJAM+f+rb`. */
  modifiers: boolean;
  /** Your own names for emotes (tooltips, completion). */
  aliases: boolean;
  /** Extra space either side of an emote in px, -6 to 10; 0 keeps it. */
  spacing: number;
};
export const EMOTE_FX_DEFAULTS: EmoteFxSettings = { unlisted: 'blur', effects: true, modifiers: true, aliases: true, spacing: 0 };

export function mergeEmoteFx(v: unknown): EmoteFxSettings {
  const o = isObj(v) ? v : {};
  const d = EMOTE_FX_DEFAULTS;
  return {
    unlisted: oneOf(o.unlisted, ['blur', 'hide', 'show'] as const, d.unlisted),
    effects: bool(o.effects, d.effects),
    modifiers: bool(o.modifiers, d.modifiers),
    aliases: bool(o.aliases, d.aliases),
    spacing: int(o.spacing, -6, 10, d.spacing),
  };
}
