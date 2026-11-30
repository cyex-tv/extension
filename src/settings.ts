// The user's choices, kept in the browser's synced storage. Every provider can be switched off
// on its own; emotes and cosmetics (badges, paints) are separate switches. The chat features
// (`chat`) follow cyex deck's settings: same names, same defaults, except that sounds start off
// and anything the sites already do themselves starts off too.
import { KICK_HIDE_KEYS, type KickHide, TWITCH_HIDE_KEYS, type TwitchHide } from './hide';
import { DEFAULT_ORDER } from './providers';
import type { ProviderId } from './providers/types';

export type Animations = 'on' | 'off' | 'hover';
/** The extension's own pages (popup, settings, welcome); the sites keep theirs. */
export type Theme = 'dark' | 'light' | 'system';
export type DeletedStyle = 'site' | 'strike' | 'faded' | 'hidden';
export type Clock = '24h' | '12h';
export type ChatFont = 'site' | 'system' | 'serif' | 'mono';
export type EmoteClick = 'off' | 'insert' | 'copy';
/** How repeated messages from different chatters show: not folded, folded with a x N, or kept and faded. */
export type Repeats = 'off' | 'count' | 'dim';
/** What a hidden emote shows as: its name, or nothing. */
export type HiddenEmoteStyle = 'text' | 'none';
export type Sound = 'chime' | 'ping' | 'pop';

/** A word rule (cyex deck's Highlights → Words). */
export type HighlightRule = {
  pattern: string;
  regex: boolean;
  wholeWord: boolean;
  matchCase: boolean;
  /** `#rrggbb`; empty means the default (red for words). */
  color: string;
  sound: boolean;
  /** Colour only the matched words; the line stays plain. */
  wordsOnly: boolean;
};

/** A people rule (Highlights → People): messages from this login. */
export type PersonRule = { name: string; color: string; sound: boolean };

/** An ignore rule (Ignores → Words). */
export type IgnoreRule = {
  pattern: string;
  regex: boolean;
  matchCase: boolean;
  /** Hide the whole message; off swaps the matched words for `swap`. */
  hide: boolean;
  swap: string;
};

/** Parts of Twitch's page that can be hidden (see src/hide.ts); Kick's are `hideKick`. */
export const CLUTTER = TWITCH_HIDE_KEYS;
export type Clutter = TwitchHide;

export type ChatSettings = {
  // Messages
  deleted: DeletedStyle;
  readableColors: boolean;
  alternate: boolean;
  separators: boolean;
  /** Chat text size in px; 0 keeps the site's. */
  fontSize: number;
  font: ChatFont;
  /** Line height in percent; 0 keeps the site's. */
  lineHeight: number;
  compact: boolean;
  /** Emote size in percent of the sites' 28 px; 0 keeps it. */
  emoteScale: number;
  emoteClick: EmoteClick;
  /** Right-click an emote to hide it (the list is kept on this device). */
  emoteHide: boolean;
  hiddenEmoteStyle: HiddenEmoteStyle;
  /** Strip invisible characters (zero-width spaces, 7TV's duplicate bypass) from messages. */
  cleanInvisible: boolean;
  /** Cut stacks of combining marks ("zalgo") down to three. */
  cleanZalgo: boolean;
  lastRead: boolean;
  /** Fold the same message from different chatters into the first, with a counter. */
  repeats: Repeats;
  // Timestamps
  timestamps: boolean;
  seconds: boolean;
  clock: Clock;
  // Highlights
  mentions: boolean;
  mentionSound: boolean;
  sound: Sound;
  /** 0 to 100. */
  volume: number;
  /** Keep the latest mentions on this device, for the popup's list. */
  mentionsInbox: boolean;
  firstMessages: boolean;
  ownMessages: boolean;
  /** Other names that count as yours (nicknames, a second account). */
  myNames: string[];
  highlights: HighlightRule[];
  people: PersonRule[];
  neverHighlight: string[];
  // Ignores
  ignores: IgnoreRule[];
  hiddenPeople: string[];
  // Writing
  tabComplete: boolean;
  mentionComma: boolean;
  emoteMenu: boolean;
  // Usercard
  usercardMessages: boolean;
  // Hide on Twitch, Hide on Kick
  hide: Record<TwitchHide, boolean>;
  hideKick: Record<KickHide, boolean>;
  autoClaim: boolean;
  // Emotes
  richTooltips: boolean;
  // People
  /** Show your local nicknames instead of display names. */
  nicknames: boolean;
  /** Nickname and note fields on the site's user card. */
  usercardNotes: boolean;
  // Keyboard
  shortcuts: boolean;
};

/** Recent chat history when a Twitch chat opens (recent-messages.zneix.eu, as cyex deck). */
export type HistorySettings = {
  enabled: boolean;
  /** How many earlier lines, 1 to HISTORY_MAX. */
  lines: number;
  /** When the history service has nothing, logs.cyex.app stands in (cyex deck's default: on). */
  fromLogs: boolean;
};
export type Thumbnails = 'small' | 'medium' | 'large';
/** Who builds link previews: cyex's own resolver (Chatterino's for the rest), or Chatterino's alone. */
export type Resolver = 'cyex' | 'chatterino';
/** Link previews on hover (asked of a link resolver in the background). */
export type LinkSettings = { enabled: boolean; thumbnails: Thumbnails; resolver: Resolver };
/** Desktop notifications. */
export type NotifySettings = {
  /** A message that mentions you. */
  mentions: boolean;
  /** Only while the tab isn't the one in use. */
  onlyUnfocused: boolean;
  /** A followed channel went live (read from Twitch's side bar). */
  live: boolean;
};
/** The "Translate" action on a chat line (translate.googleapis.com). */
export type TranslateSettings = { enabled: boolean; /** Target language; empty means the browser's. */ to: string };

export type Settings = {
  emotes: Record<ProviderId, boolean>;
  cosmetics: { cyextv: boolean; cyexdeck: boolean; '7tv': boolean; bttv: boolean; ffz: boolean };
  /** Which provider's emote wins a shared name; earlier wins. */
  order: ProviderId[];
  animations: Animations;
  /** With Animations on: emotes, badges and cyex.tv paints hold still while the window isn't the one in use. */
  animateOnlyFocused: boolean;
  /** `platform:login` of channels where the extension stays out. */
  disabledChannels: string[];
  tooltips: boolean;
  /** Draw a provider's emotes even when its own extension (7TV, BTTV, FFZ) is installed. */
  overrideOthers: boolean;
  theme: Theme;
  chat: ChatSettings;
  history: HistorySettings;
  links: LinkSettings;
  notify: NotifySettings;
  translate: TranslateSettings;
};

/** Lists are capped so the settings stay inside synced storage's 8 KB per item. */
export const MAX_RULES = 40;
export const MAX_NAMES = 100;
/** Channels the extension can be switched off in. */
export const MAX_CHANNELS = 200;
/** Earlier chat lines asked for at most; the service keeps 800 per channel. */
export const HISTORY_MAX = 800;
/** Languages the Translate action can translate into (Google Translate codes). Empty: the browser's. */
export const TRANSLATE_LANGUAGES: readonly [string, string][] = [
  ['', 'Like the browser'],
  ['ar', 'Arabic'],
  ['zh-CN', 'Chinese (simplified)'],
  ['zh-TW', 'Chinese (traditional)'],
  ['cs', 'Czech'],
  ['da', 'Danish'],
  ['nl', 'Dutch'],
  ['en', 'English'],
  ['fi', 'Finnish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['el', 'Greek'],
  ['he', 'Hebrew'],
  ['hi', 'Hindi'],
  ['hu', 'Hungarian'],
  ['id', 'Indonesian'],
  ['it', 'Italian'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['no', 'Norwegian'],
  ['pl', 'Polish'],
  ['pt', 'Portuguese'],
  ['ro', 'Romanian'],
  ['ru', 'Russian'],
  ['es', 'Spanish'],
  ['sv', 'Swedish'],
  ['th', 'Thai'],
  ['tr', 'Turkish'],
  ['uk', 'Ukrainian'],
  ['vi', 'Vietnamese'],
];
/** Synced storage keeps 8 KB per item (the key and the JSON of the value, in bytes). */
export const SYNC_QUOTA_BYTES = 8192;

function offAll<K extends string>(keys: readonly K[]): Record<K, boolean> {
  return Object.fromEntries(keys.map((k) => [k, false])) as Record<K, boolean>;
}

export const CHAT_DEFAULTS: ChatSettings = {
  deleted: 'strike',
  readableColors: true,
  alternate: false,
  separators: false,
  fontSize: 0,
  font: 'site',
  lineHeight: 0,
  compact: false,
  emoteScale: 0,
  emoteClick: 'insert',
  emoteHide: true,
  hiddenEmoteStyle: 'text',
  cleanInvisible: true,
  cleanZalgo: true,
  lastRead: true,
  repeats: 'off',
  timestamps: false,
  seconds: false,
  clock: '24h',
  mentions: true,
  mentionSound: false,
  sound: 'chime',
  volume: 60,
  mentionsInbox: true,
  firstMessages: true,
  ownMessages: false,
  myNames: [],
  highlights: [],
  people: [],
  neverHighlight: [],
  ignores: [],
  hiddenPeople: [],
  tabComplete: true,
  mentionComma: false,
  emoteMenu: true,
  usercardMessages: true,
  hide: offAll(TWITCH_HIDE_KEYS),
  hideKick: offAll(KICK_HIDE_KEYS),
  autoClaim: false,
  richTooltips: true,
  nicknames: true,
  usercardNotes: true,
  shortcuts: true,
};

export const DEFAULTS: Settings = {
  emotes: { cyextv: true, '7tv': true, bttv: true, ffz: true },
  cosmetics: { cyextv: true, cyexdeck: true, '7tv': true, bttv: true, ffz: true },
  order: [...DEFAULT_ORDER],
  animations: 'on',
  animateOnlyFocused: false,
  disabledChannels: [],
  tooltips: true,
  overrideOthers: false,
  theme: 'system',
  chat: CHAT_DEFAULTS,
  // Everything below needs a permission the user grants when switching it on, so it starts off.
  history: { enabled: false, lines: 100, fromLogs: true },
  links: { enabled: false, thumbnails: 'medium', resolver: 'cyex' },
  notify: { mentions: false, onlyUnfocused: true, live: false },
  translate: { enabled: false, to: '' },
};

const KEY = 'settings';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const color = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');

/** Logins: trimmed, lower case, without @, unique. */
export function names(v: unknown, max = MAX_NAMES): string[] {
  if (!Array.isArray(v)) return [];
  const out = v.flatMap((n) => {
    const s = str(n, 60)?.trim().replace(/^@/, '').toLowerCase();
    return s ? [s] : [];
  });
  return [...new Set(out)].slice(0, max);
}

function list<T>(v: unknown, item: (o: Obj) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((o) => {
    const r = isObj(o) ? item(o) : null;
    return r ? [r] : [];
  }).slice(0, MAX_RULES);
}

export function highlightRule(o: Obj): HighlightRule | null {
  const pattern = str(o.pattern)?.trim();
  if (!pattern) return null;
  return {
    pattern,
    regex: bool(o.regex, false),
    wholeWord: bool(o.wholeWord, true),
    matchCase: bool(o.matchCase, false),
    color: color(o.color),
    sound: bool(o.sound, false),
    wordsOnly: bool(o.wordsOnly, false),
  };
}

export function personRule(o: Obj): PersonRule | null {
  const name = names([o.name])[0];
  return name ? { name, color: color(o.color), sound: bool(o.sound, false) } : null;
}

export function ignoreRule(o: Obj): IgnoreRule | null {
  const pattern = str(o.pattern)?.trim();
  if (!pattern) return null;
  return { pattern, regex: bool(o.regex, false), matchCase: bool(o.matchCase, false), hide: bool(o.hide, false), swap: str(o.swap, 60) ?? '***' };
}

export function mergeChat(stored: unknown): ChatSettings {
  const c = isObj(stored) ? stored : {};
  const d = CHAT_DEFAULTS;
  const b = (k: keyof ChatSettings) => bool(c[k], d[k] as boolean);
  const flags = <K extends string>(keys: readonly K[], over: unknown, base: Record<K, boolean>): Record<K, boolean> => {
    const o = isObj(over) ? over : {};
    return Object.fromEntries(keys.map((k) => [k, bool(o[k], base[k])])) as Record<K, boolean>;
  };
  const size = typeof c.fontSize === 'number' && Number.isFinite(c.fontSize) ? Math.round(c.fontSize) : 0;
  /** A whole number in [min, max], or `zero` (meaning "like the site") for 0 and junk. */
  const range = (v: unknown, min: number, max: number, zero: number) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.round(v) === 0) return zero;
    return Math.min(max, Math.max(min, Math.round(v)));
  };
  return {
    deleted: oneOf(c.deleted, ['site', 'strike', 'faded', 'hidden'] as const, d.deleted),
    readableColors: b('readableColors'),
    alternate: b('alternate'),
    separators: b('separators'),
    fontSize: size === 0 ? 0 : Math.min(32, Math.max(9, size)),
    font: oneOf(c.font, ['site', 'system', 'serif', 'mono'] as const, d.font),
    lineHeight: range(c.lineHeight, 100, 200, 0),
    compact: b('compact'),
    emoteScale: range(c.emoteScale, 50, 300, 0),
    emoteClick: oneOf(c.emoteClick, ['off', 'insert', 'copy'] as const, d.emoteClick),
    emoteHide: b('emoteHide'),
    hiddenEmoteStyle: oneOf(c.hiddenEmoteStyle, ['text', 'none'] as const, d.hiddenEmoteStyle),
    cleanInvisible: b('cleanInvisible'),
    cleanZalgo: b('cleanZalgo'),
    lastRead: b('lastRead'),
    repeats: oneOf(c.repeats, ['off', 'count', 'dim'] as const, d.repeats),
    timestamps: b('timestamps'),
    seconds: b('seconds'),
    clock: oneOf(c.clock, ['24h', '12h'] as const, d.clock),
    mentions: b('mentions'),
    mentionSound: b('mentionSound'),
    sound: oneOf(c.sound, ['chime', 'ping', 'pop'] as const, d.sound),
    volume: typeof c.volume === 'number' && Number.isFinite(c.volume) ? Math.min(100, Math.max(0, Math.round(c.volume))) : d.volume,
    mentionsInbox: b('mentionsInbox'),
    firstMessages: b('firstMessages'),
    ownMessages: b('ownMessages'),
    myNames: names(c.myNames, 10),
    highlights: list(c.highlights, highlightRule),
    people: list(c.people, personRule),
    neverHighlight: names(c.neverHighlight),
    ignores: list(c.ignores, ignoreRule),
    hiddenPeople: names(c.hiddenPeople),
    tabComplete: b('tabComplete'),
    mentionComma: b('mentionComma'),
    emoteMenu: b('emoteMenu'),
    usercardMessages: b('usercardMessages'),
    hide: flags(TWITCH_HIDE_KEYS, c.hide, d.hide),
    hideKick: flags(KICK_HIDE_KEYS, c.hideKick, d.hideKick),
    autoClaim: b('autoClaim'),
    richTooltips: b('richTooltips'),
    nicknames: b('nicknames'),
    usercardNotes: b('usercardNotes'),
    shortcuts: b('shortcuts'),
  };
}

export function mergeHistory(v: unknown): HistorySettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.history;
  const lines = typeof o.lines === 'number' && Number.isFinite(o.lines) ? Math.min(HISTORY_MAX, Math.max(1, Math.round(o.lines))) : d.lines;
  return { enabled: bool(o.enabled, d.enabled), lines, fromLogs: bool(o.fromLogs, d.fromLogs) };
}

export function mergeLinks(v: unknown): LinkSettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.links;
  return { enabled: bool(o.enabled, d.enabled), thumbnails: oneOf(o.thumbnails, ['small', 'medium', 'large'] as const, d.thumbnails), resolver: oneOf(o.resolver, ['cyex', 'chatterino'] as const, d.resolver) };
}

export function mergeNotify(v: unknown): NotifySettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.notify;
  return { mentions: bool(o.mentions, d.mentions), onlyUnfocused: bool(o.onlyUnfocused, d.onlyUnfocused), live: bool(o.live, d.live) };
}

export function mergeTranslate(v: unknown): TranslateSettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.translate;
  return { enabled: bool(o.enabled, d.enabled), to: oneOf(o.to, TRANSLATE_LANGUAGES.map(([code]) => code), d.to) };
}

/** Stored settings over the defaults; anything missing or of the wrong type falls back. */
export function merge(stored: unknown): Settings {
  const s = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Settings>;
  const bools = <T extends Record<string, boolean>>(base: T, over: unknown): T => {
    const out = { ...base };
    if (typeof over === 'object' && over !== null) {
      for (const k of Object.keys(base) as (keyof T)[]) {
        const v = (over as Record<keyof T, unknown>)[k];
        if (typeof v === 'boolean') out[k] = v as T[keyof T];
      }
    }
    return out;
  };
  const order = Array.isArray(s.order) ? s.order.filter((p): p is ProviderId => DEFAULT_ORDER.includes(p as ProviderId)) : [];
  return {
    emotes: bools(DEFAULTS.emotes, s.emotes),
    cosmetics: bools(DEFAULTS.cosmetics, s.cosmetics),
    // Keep the user's order, then add any provider they haven't placed (a new one, say).
    order: [...new Set([...order, ...DEFAULT_ORDER])],
    animations: s.animations === 'off' || s.animations === 'hover' ? s.animations : 'on',
    animateOnlyFocused: typeof s.animateOnlyFocused === 'boolean' ? s.animateOnlyFocused : DEFAULTS.animateOnlyFocused,
    disabledChannels: Array.isArray(s.disabledChannels) ? [...new Set(s.disabledChannels.filter((c): c is string => typeof c === 'string').map((c) => c.slice(0, 60)))].slice(0, MAX_CHANNELS) : [],
    tooltips: typeof s.tooltips === 'boolean' ? s.tooltips : DEFAULTS.tooltips,
    overrideOthers: typeof s.overrideOthers === 'boolean' ? s.overrideOthers : DEFAULTS.overrideOthers,
    theme: oneOf(s.theme, ['dark', 'light', 'system'] as const, DEFAULTS.theme),
    chat: mergeChat(s.chat),
    history: mergeHistory(s.history),
    links: mergeLinks(s.links),
    notify: mergeNotify(s.notify),
    translate: mergeTranslate(s.translate),
  };
}

export async function load(area: ExtStorageArea): Promise<Settings> {
  return merge((await area.get(KEY))[KEY]);
}

/**
 * What is stored: only what differs from the defaults (synced storage allows 8 KB per item, and
 * most of the switches stay as they are). `merge` fills the rest back in.
 */
export function compact(settings: Settings): Record<string, unknown> {
  return (diff(settings, DEFAULTS) ?? {}) as Record<string, unknown>;
}

function diff(value: unknown, base: unknown): unknown {
  if (isObj(value) && isObj(base)) {
    const out: Obj = {};
    for (const [k, v] of Object.entries(value)) {
      const d = k in base ? diff(v, base[k]) : v;
      if (d !== undefined) out[k] = d;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return JSON.stringify(value) === JSON.stringify(base) ? undefined : value;
}

export async function save(area: ExtStorageArea, settings: Settings): Promise<void> {
  await area.set({ [KEY]: compact(settings) });
}

/** What the settings take in synced storage, in bytes (the key plus the JSON of what is stored). */
export function syncBytes(settings: Settings): number {
  return new TextEncoder().encode(KEY + JSON.stringify(compact(settings))).length;
}

const kb = (bytes: number) => (Math.round(bytes / 102.4) / 10).toFixed(1).replace(/\.0$/, '');

/** The human message for settings that don't fit synced storage. */
export const tooBigMessage = (bytes: number) => `Too big to sync: ${kb(bytes)} KB of ${SYNC_QUOTA_BYTES / 1024} KB. Remove some rules or names.`;

export const SAVING_TOO_FAST = 'Saving too fast, try again in a moment.';
export const COULD_NOT_SAVE = 'Couldn’t save your settings. Try again in a moment.';

export type SaveResult = { ok: true } | { ok: false; message: string };

/** Whether the settings fit synced storage; the message says by how much when they don't. */
export function fits(settings: Settings): SaveResult {
  const bytes = syncBytes(settings);
  return bytes > SYNC_QUOTA_BYTES ? { ok: false, message: tooBigMessage(bytes) } : { ok: true };
}

/**
 * `save` that never throws: too big (checked first, nothing written) or refused by the browser
 * (byte quota, too many writes a minute, a broken profile) comes back as a message the page can show.
 */
export async function trySave(area: ExtStorageArea, settings: Settings): Promise<SaveResult> {
  const size = fits(settings);
  if (!size.ok) return size;
  try {
    await save(area, settings);
    return { ok: true };
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    // Synced storage also limits writes a minute and an hour (MAX_WRITE_OPERATIONS_PER_MINUTE):
    // that's "too fast", not "too big".
    if (/WRITE_OPERATIONS|too many writes|rate limit/i.test(text)) return { ok: false, message: SAVING_TOO_FAST };
    if (/QUOTA_BYTES/i.test(text)) return { ok: false, message: tooBigMessage(syncBytes(settings)) };
    return { ok: false, message: COULD_NOT_SAVE };
  }
}

export const STORAGE_KEY = KEY;
