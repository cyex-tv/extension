// The user's choices, kept in the browser's synced storage. Every provider can be switched off
// on its own; emotes and cosmetics (badges, paints) are separate switches. The chat features
// (`chat`) follow cyex deck's settings: same names, same defaults, except that sounds start off
// and anything the sites already do themselves starts off too.
import { KICK_HIDE_KEYS, type KickHide, TWITCH_HIDE_KEYS, type TwitchHide } from './hide';
import { DEFAULT_ORDER } from './providers';
import { STORAGE_KEY as KEY } from './settings-key';
import { type When, readWhen } from './features/highlights/when';
import type { ProviderId } from './providers/types';
// Chat parity groups (names, lines, similar messages, badge highlights, message box, emote looks).
import {
  COMPOSER_DEFAULTS,
  type ComposerSettings,
  EMOTE_FX_DEFAULTS,
  type EmoteFxSettings,
  HIGHLIGHT_DEFAULTS,
  type HighlightSettings,
  LINE_DEFAULTS,
  type LineSettings,
  NAME_DEFAULTS,
  type NameSettings,
  SIMILAR_DEFAULTS,
  type SimilarSettings,
  mergeComposer,
  mergeEmoteFx,
  mergeHighlight,
  mergeLines,
  mergeNames,
  mergeSimilar,
} from './features/chat-settings';
// Deck tools groups (user card, extra badge sets, more mod tools, message box helpers, live alerts).
import {
  ALERT_DEFAULTS,
  type AlertSettings,
  BADGE_SET_DEFAULTS,
  type BadgeSetSettings,
  BOX_DEFAULTS,
  type BoxSettings,
  CARD_DEFAULTS,
  type CardSettings,
  MOD_PLUS_DEFAULTS,
  type ModPlusSettings,
  mergeAlerts,
  mergeBadgeSets,
  mergeBox,
  mergeCard,
  mergeModPlus,
} from './features/tools-settings';

export type Animations = 'on' | 'off' | 'hover';
/** The extension's own pages (popup, settings, welcome); the sites keep theirs. */
export type Theme = 'dark' | 'light' | 'system';
export type DeletedStyle = 'site' | 'strike' | 'faded' | 'hidden';
export type Clock = '24h' | '12h';
export type ChatFont = 'site' | 'system' | 'serif' | 'mono';
export type EmoteClick = 'card' | 'off' | 'insert' | 'copy';
/** How repeated messages from different chatters show: not folded, folded with a x N, or kept and faded. */
export type Repeats = 'off' | 'count' | 'dim';
/** What a hidden emote shows as: its name, or nothing. */
export type HiddenEmoteStyle = 'text' | 'none';
export type Sound = 'chime' | 'ping' | 'pop';
export type UsercardLogs = 'recent' | 'twitch-logs' | 'twitch' | 'off';
/** A key that stops chat while it is held (cyex deck's "Pause while holding"). */
export type PauseKey = 'none' | 'ctrl' | 'alt' | 'shift';
export const PAUSE_KEYS: readonly PauseKey[] = ['none', 'ctrl', 'alt', 'shift'];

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
  /** Look-alike letters count (Cyrillic a, fancy maths letters). */
  lookalikes?: boolean;
} & RuleExtras;

/**
 * What any highlight rule can add (cyex deck's per-rule alert and conditions). Only stored when
 * set, so rules stay small in synced storage.
 */
export type RuleExtras = {
  /** Also keep the message in the mentions list. */
  show?: boolean;
  /** A desktop notification too (needs Notifications → mentions on, which holds the permission). */
  notify?: boolean;
  /** Only applies while these hold. */
  when?: When;
};

/** A people rule (Highlights → People): messages from this login, or logins matching a regex. */
export type PersonRule = { name: string; color: string; sound: boolean; regex?: boolean } & RuleExtras;

/** An ignore rule (Ignores → Words). */
export type IgnoreRule = {
  pattern: string;
  regex: boolean;
  matchCase: boolean;
  /** Hide the whole message; off swaps the matched words for `swap`. */
  hide: boolean;
  swap: string;
  /** Only applies while these hold. */
  when?: When;
};

/** Someone hidden in one chat only (Filters → Hidden people). */
export type HiddenIn = { name: string; channel: string };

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
  /** A click on a badge opens a card about it. */
  badgeCards: boolean;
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
  /** People hidden in one chat only. */
  hiddenIn: HiddenIn[];
  // Writing
  tabComplete: boolean;
  /** Pictures of the matches above the message box while Tab goes through them. */
  tabPreview: boolean;
  mentionComma: boolean;
  emoteMenu: boolean;
  /** Hide the site's own emote button (Twitch, Kick) once its emotes are in ours. */
  emoteMenuOnly: boolean;
  // Usercard
  usercardMessages: boolean;
  /**
   * Their earlier messages on the card (Twitch): from Twitch's mod view first (mods, the
   * broadcaster, your own card), then logs.cyex.app; Twitch's only; or none (the messages seen
   * in this tab only).
   */
  usercardLogs: UsercardLogs;
  /** Their earlier names on the card, from logs.cyex.app. */
  usercardNames: boolean;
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
  // Scrolling (cyex deck's pause)
  /** Chat stops moving while the pointer is over it. */
  pauseOnHover: boolean;
  /** Once the pointer rests over chat this long (seconds), chat moves on; 0: only when it leaves. */
  pauseStill: number;
  pauseKey: PauseKey;
  /** Lines kept: our History block gives up its oldest lines once it and live chat hold more. */
  scrollback: number;
  /** A line in chat when a channel's emotes change (cyex.tv, 7TV live; BTTV and FFZ on the same reload). */
  emoteChanges: boolean;
  /** A name typed without @ opens that person's card, when they chatted here. */
  plainNames: boolean;
};

/** Recent chat history when a Twitch chat opens (recent-messages.zneix.eu, as cyex deck). */
export type HistorySettings = {
  enabled: boolean;
  /** How many earlier lines, HISTORY_MIN to HISTORY_MAX (cyex deck's range and default). */
  lines: number;
  /** Optionally fill short history windows from logs.cyex.app. */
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

/** A mod button at the start of a chat line. */
export type ModButton = 'delete' | 'timeout' | 'ban' | 'warn' | 'unban' | 'pin';
export const MOD_BUTTONS: readonly ModButton[] = ['delete', 'timeout', 'ban', 'warn', 'unban', 'pin'];
export type NukeAction = 'delete' | 'timeout' | 'ban';
/** Lines only mods are told about: suspicious users (monitored, restricted), raiders, returning chatters. */
export type ModFlag = 'monitored' | 'restricted' | 'raider' | 'returning';
export const MOD_FLAGS: readonly ModFlag[] = ['monitored', 'restricted', 'raider', 'returning'];

/** Moderation (cyex deck's mod tools). Nothing here shows unless you moderate the channel you watch. */
export type ModSettings = {
  /** Mod tools in channels where you are a mod, lead mod or the broadcaster. */
  enabled: boolean;
  /** Buttons at the start of each line, in this order; empty shows none. */
  buttons: ModButton[];
  /** Drag a line's handle right: further is a longer timeout, all the way is a ban. */
  slider: boolean;
  /** Timeout lengths in seconds, 1 to 8; the first is the line button's. */
  timeouts: number[];
  /** Timeouts, ban, unban, warn and delete on the site's user card. */
  usercardBar: boolean;
  /** Tint that person's lines while their card is open. */
  cardHighlight: boolean;
  /** A button by the message box for slow, followers-only, subscribers-only, emote-only, unique chat and clear. */
  modesMenu: boolean;
  /** Slow mode lengths in seconds. */
  slowPresets: number[];
  /** Followers-only: how long someone must have followed, in minutes (0: any follower). */
  followerPresets: number[];
  /** The /nuke command. */
  nuke: boolean;
  nukeAction: NukeAction;
  /** Timeout length for /nuke, in seconds. */
  nukeDuration: number;
  /** How far back /nuke looks, in seconds. */
  nukeLookback: number;
  /** How long after confirming /nuke keeps acting on new matches, in seconds (0: not at all). */
  nukeForward: number;
  /** Keep the messages on screen when a mod clears chat (for everyone, not only mods). */
  keepOnClear: boolean;
  /** A short note on a person's lines after you time them out or ban them from here. */
  reasonLines: boolean;
  /** Mod-only highlights, where the site puts them in the page. */
  flags: Record<ModFlag, boolean>;
  flagColors: Record<ModFlag, string>;
};

/** Page features (Twitch): the player, the side bar, chat replay, whispers and drops. */
export type VideoClick = 'none' | 'pause' | 'mute';
/** Whisper windows and the whisper button: never hidden, only while something is full screen, or always. */
export type WhisperHide = 'never' | 'fullscreen' | 'always';
/** A subscriber's offline screen on an offline channel: moving, its still picture, or not at all. */
export type OfflineScreens = 'animated' | 'still' | 'off';
export type PageSettings = {
  /** Click Twitch's own "Start watching" on a mature-content warning. */
  skipMature: boolean;
  /** A small latency and video overlay on the player. */
  stats: boolean;
  /** What a click on the video does. */
  videoClick: VideoClick;
  /** A stream thumbnail when the pointer rests on a live channel in the side bar. */
  sidePreview: boolean;
  /** The collapsed side bar opens while the pointer is on it. */
  sideExpand: boolean;
  /** Our emotes, badges and paints in a past broadcast's or clip's chat replay. */
  replay: boolean;
  whispers: WhisperHide;
  /** Click Twitch's own claim button for a finished drop on the page you're on. */
  claimDrops: boolean;
  offlineScreens: OfflineScreens;
};
export const VIDEO_CLICKS: readonly VideoClick[] = ['none', 'pause', 'mute'];
export const WHISPER_HIDES: readonly WhisperHide[] = ['never', 'fullscreen', 'always'];
export const OFFLINE_SCREENS: readonly OfflineScreens[] = ['animated', 'still', 'off'];

/** Streamer mode: when it's on, and what it hides or mutes while on. */
export type StreamerWhen = 'auto' | 'always' | 'never';
export type StreamerSettings = {
  /** `auto`: while you're live on your own channel (read from the page). */
  when: StreamerWhen;
  /** Alt+Shift+S switches it on or off in this tab, whatever `when` says. */
  shortcut: boolean;
  links: boolean;
  avatars: boolean;
  modNotes: boolean;
  whispers: boolean;
  sounds: boolean;
  notifications: boolean;
};
export const STREAMER_WHEN: readonly StreamerWhen[] = ['auto', 'always', 'never'];

export type Settings = {
  emotes: Record<ProviderId, boolean>;
  cosmetics: { cyextv: boolean; cyexdeck: boolean; '7tv': boolean; bttv: boolean; ffz: boolean };
  /** Which provider's emote wins a shared name; earlier wins. */
  order: ProviderId[];
  animations: Animations;
  /** With Animations on: emotes, badges and cyex.tv paints hold still while the window isn't the one in use. */
  shareEmoteCounts: boolean;
  animateOnlyFocused: boolean;
  /** `platform:login` of channels where the extension stays out. */
  disabledChannels: string[];
  tooltips: boolean;
  /** Draw a provider's emotes even when its own extension (7TV, BTTV, FFZ) is installed. */
  overrideOthers: boolean;
  theme: Theme;
  corners: 'rounded' | 'sharp';
  /** Names in the font their owner picked on cyex.tv. */
  nameFonts: boolean;
  sevenMirror: boolean;
  sevenPresence: boolean;
  twitchCorners: boolean;
  twitchAccent: boolean;
  twitchColor: string;
  chat: ChatSettings;
  history: HistorySettings;
  links: LinkSettings;
  notify: NotifySettings;
  translate: TranslateSettings;
  mod: ModSettings;
  // Chat parity (src/features/chat-settings.ts).
  names: NameSettings;
  lines: LineSettings;
  similar: SimilarSettings;
  highlight: HighlightSettings;
  composer: ComposerSettings;
  emoteFx: EmoteFxSettings;
  page: PageSettings;
  streamer: StreamerSettings;
  // Deck tools (src/features/tools-settings.ts).
  card: CardSettings;
  badgeSets: BadgeSetSettings;
  modPlus: ModPlusSettings;
  box: BoxSettings;
  alerts: AlertSettings;
};

/** Lists are capped so the settings stay inside synced storage's 8 KB per item. */
export const MAX_RULES = 40;
export const MAX_NAMES = 100;
/** Channels the extension can be switched off in. */
export const MAX_CHANNELS = 200;
/** The longest "pause lasts" after the pointer rests, in seconds (cyex deck: 60 s, in tenths). */
export const MAX_PAUSE_STILL = 60;
/** Earlier chat lines asked for (cyex deck's range); the service keeps 800 per channel, logs.cyex.app fills the rest. */
export const HISTORY_MIN = 50;
export const HISTORY_MAX = 2000;
/** History service's own limit per channel. */
export const HISTORY_SERVICE_MAX = 800;
/** Lines our History block and live chat keep together (cyex deck's "Messages kept"). */
export const SCROLLBACK_MIN = 100;
export const SCROLLBACK_MAX = 8000;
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
  // cyex deck's defaults (2026/11/30). Stored settings are a diff, so only untouched ones move.
  alternate: true,
  separators: false,
  fontSize: 0,
  font: 'site',
  lineHeight: 0,
  compact: false,
  emoteScale: 0,
  emoteClick: 'card',
  badgeCards: true,
  emoteHide: true,
  hiddenEmoteStyle: 'text',
  cleanInvisible: true,
  cleanZalgo: true,
  lastRead: true,
  repeats: 'off',
  // Ours replace the site's own on the lines we time (src/features/looks/timestamps.ts).
  timestamps: true,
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
  hiddenIn: [],
  tabComplete: true,
  tabPreview: true,
  mentionComma: false,
  emoteMenu: true,
  emoteMenuOnly: true,
  usercardMessages: true,
  usercardLogs: 'recent',
  usercardNames: false,
  hide: offAll(TWITCH_HIDE_KEYS),
  hideKick: offAll(KICK_HIDE_KEYS),
  autoClaim: false,
  richTooltips: true,
  nicknames: true,
  usercardNotes: true,
  shortcuts: true,
  pauseOnHover: true,
  pauseStill: 0,
  pauseKey: 'alt',
  scrollback: 1000,
  emoteChanges: true,
  plainNames: true,
};

/** Twitch's longest timeout: 14 days. */
export const MAX_TIMEOUT = 1_209_600;
export const MAX_TIMEOUT_PRESETS = 8;
export const MAX_MODE_PRESETS = 10;
/** /nuke looks back and ahead at most this long (the messages kept for it cover 5 minutes). */
export const MAX_NUKE_WINDOW = 300;
/** Followers-only goes up to three months on Twitch (in minutes). */
const MAX_FOLLOW_MINUTES = 129_600;

export const MOD_DEFAULTS: ModSettings = {
  enabled: true,
  buttons: ['delete', 'timeout', 'ban', 'pin'],
  slider: true,
  timeouts: [60, 600, 3600, 86400],
  usercardBar: true,
  cardHighlight: false,
  modesMenu: true,
  slowPresets: [3, 5, 10, 20, 30, 60, 120],
  // cyex deck's: 10 minutes to 3 months, with "any follower" (0) first.
  followerPresets: [0, 10, 30, 60, 1440, 10080, 43200, 129600],
  nuke: false,
  nukeAction: 'timeout',
  nukeDuration: 60,
  nukeLookback: 30,
  nukeForward: 0,
  keepOnClear: true,
  reasonLines: true,
  flags: { monitored: true, restricted: true, raider: true, returning: false },
  flagColors: { monitored: '#d9822b', restricted: '#e5484d', raider: '#8e6cf0', returning: '#2f9e6e' },
};

const UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/** "90", "90s", "10m", "1h30m", "1d" in seconds; null for anything else (or 0). */
export function parseDuration(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (/^\d{1,9}$/.test(t)) return Number(t) || null;
  if (!/^(?:\d{1,7}[smhdw]){1,5}$/.test(t)) return null;
  let total = 0;
  for (const [, n, u] of t.matchAll(/(\d+)([smhdw])/g)) total += Number(n) * UNITS[u!]!;
  return total || null;
}

/** A list of whole numbers in [min, max] (numbers, or durations for seconds), unique, at most `cap`; the default when nothing is left. */
function numberList(v: unknown, min: number, max: number, cap: number, d: number[], parse: (x: unknown) => number | null): number[] {
  if (!Array.isArray(v)) return [...d];
  const out: number[] = [];
  for (const x of v) {
    const n = parse(x);
    if (n === null || n < min || n > max || out.includes(n)) continue;
    out.push(n);
    if (out.length >= cap) break;
  }
  return out.length ? out : [...d];
}

const wholeNumber = (x: unknown): number | null => {
  const n = typeof x === 'string' && /^\s*\d{1,9}\s*$/.test(x) ? Number(x) : x;
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null;
};

/** Minutes for followers-only: a number, or a duration ("1d") turned into minutes; 0 means any follower. */
const minutes = (x: unknown): number | null => {
  const n = wholeNumber(x);
  if (n !== null) return n;
  const s = parseDuration(x);
  return s === null ? null : Math.round(s / 60);
};

export function mergeMod(stored: unknown): ModSettings {
  const m = isObj(stored) ? stored : {};
  const d = MOD_DEFAULTS;
  const b = (k: keyof ModSettings) => bool(m[k], d[k] as boolean);
  const buttons = Array.isArray(m.buttons) ? [...new Set(m.buttons.filter((x): x is ModButton => MOD_BUTTONS.includes(x as ModButton)))] : [...d.buttons];
  const secs = (v: unknown, min: number, max: number, def: number) => {
    const n = parseDuration(v) ?? (v === 0 ? 0 : null);
    return n === null ? def : Math.min(max, Math.max(min, n));
  };
  const flagsIn = isObj(m.flags) ? m.flags : {};
  const colorsIn = isObj(m.flagColors) ? m.flagColors : {};
  return {
    enabled: b('enabled'),
    buttons,
    slider: b('slider'),
    timeouts: numberList(m.timeouts, 1, MAX_TIMEOUT, MAX_TIMEOUT_PRESETS, d.timeouts, parseDuration),
    usercardBar: b('usercardBar'),
    cardHighlight: b('cardHighlight'),
    modesMenu: b('modesMenu'),
    slowPresets: numberList(m.slowPresets, 1, 1800, MAX_MODE_PRESETS, d.slowPresets, parseDuration),
    followerPresets: numberList(m.followerPresets, 0, MAX_FOLLOW_MINUTES, MAX_MODE_PRESETS, d.followerPresets, minutes),
    nuke: b('nuke'),
    nukeAction: oneOf(m.nukeAction, ['delete', 'timeout', 'ban'] as const, d.nukeAction),
    nukeDuration: secs(m.nukeDuration, 1, MAX_TIMEOUT, d.nukeDuration),
    nukeLookback: secs(m.nukeLookback, 1, MAX_NUKE_WINDOW, d.nukeLookback),
    nukeForward: secs(m.nukeForward, 0, MAX_NUKE_WINDOW, d.nukeForward),
    keepOnClear: b('keepOnClear'),
    reasonLines: b('reasonLines'),
    flags: Object.fromEntries(MOD_FLAGS.map((k) => [k, bool(flagsIn[k], d.flags[k])])) as Record<ModFlag, boolean>,
    flagColors: Object.fromEntries(MOD_FLAGS.map((k) => [k, color(colorsIn[k]) || d.flagColors[k]])) as Record<ModFlag, string>,
  };
}

export const DEFAULTS: Settings = {
  emotes: { cyextv: true, '7tv': true, bttv: true, ffz: true },
  cosmetics: { cyextv: true, cyexdeck: true, '7tv': true, bttv: true, ffz: true },
  order: [...DEFAULT_ORDER],
  animations: 'on',
  shareEmoteCounts: false,
  animateOnlyFocused: false,
  disabledChannels: [],
  tooltips: true,
  overrideOthers: false,
  theme: 'system',
  corners: 'rounded',
  nameFonts: true,
  sevenMirror: false,
  sevenPresence: false,
  twitchCorners: false,
  twitchAccent: false,
  twitchColor: '#9147ff',
  chat: CHAT_DEFAULTS,
  // Everything below needs a permission the user grants when switching it on, so it starts off.
  history: { enabled: true, lines: 500, fromLogs: false },
  links: { enabled: false, thumbnails: 'medium', resolver: 'cyex' },
  notify: { mentions: false, onlyUnfocused: true, live: false },
  translate: { enabled: false, to: '' },
  mod: MOD_DEFAULTS,
  // Chat parity (src/features/chat-settings.ts).
  names: NAME_DEFAULTS,
  lines: LINE_DEFAULTS,
  similar: SIMILAR_DEFAULTS,
  highlight: HIGHLIGHT_DEFAULTS,
  composer: COMPOSER_DEFAULTS,
  emoteFx: EMOTE_FX_DEFAULTS,
  // Page features change how Twitch's own page behaves, so they start off; chat replay draws what chat does.
  page: { skipMature: false, stats: false, videoClick: 'none', sidePreview: false, sideExpand: false, replay: true, whispers: 'never', claimDrops: false, offlineScreens: 'animated' },
  streamer: { when: 'auto', shortcut: true, links: true, avatars: true, modNotes: true, whispers: true, sounds: true, notifications: true },
  // Deck tools (src/features/tools-settings.ts): lookups and badge lists need a permission, so they start off.
  card: CARD_DEFAULTS,
  badgeSets: BADGE_SET_DEFAULTS,
  modPlus: MOD_PLUS_DEFAULTS,
  box: BOX_DEFAULTS,
  alerts: ALERT_DEFAULTS,
};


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
    const s = str(n, 60)?.trim().replace(/^[@\s]+/, '').toLowerCase();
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

/** A rule's extras, only the ones set. */
export function ruleExtras(o: Obj): RuleExtras {
  const when = readWhen(o.when);
  return { ...(o.show === true ? { show: true } : {}), ...(o.notify === true ? { notify: true } : {}), ...(when ? { when } : {}) };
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
    ...(o.lookalikes === true ? { lookalikes: true } : {}),
    ...ruleExtras(o),
  };
}

export function personRule(o: Obj): PersonRule | null {
  // A regex rule keeps its pattern as typed (RE2, any case); a plain one is a login. So does a
  // pattern whose Regex switch is off (an import), to be the same once it's switched on.
  const regex = o.regex === true;
  const typed = str(o.name)?.trim();
  const name = regex || (typed && /[\\^$.*+?()[\]{}|]/.test(typed)) ? typed : names([o.name])[0];
  return name ? { name, color: color(o.color), sound: bool(o.sound, false), ...(regex ? { regex: true } : {}), ...ruleExtras(o) } : null;
}

export function ignoreRule(o: Obj): IgnoreRule | null {
  const pattern = str(o.pattern)?.trim();
  if (!pattern) return null;
  const when = readWhen(o.when);
  return { pattern, regex: bool(o.regex, false), matchCase: bool(o.matchCase, false), hide: bool(o.hide, false), swap: str(o.swap, 60) ?? '***', ...(when ? { when } : {}) };
}

/** Someone hidden in one chat; "nora in lumen_fox" (or "nora #lumen_fox") typed as the name works too. */
export function hiddenInRule(o: Obj): HiddenIn | null {
  let rawName = o.name;
  let rawChannel = o.channel;
  const both = typeof rawName === 'string' && !(typeof rawChannel === 'string' && rawChannel.trim()) ? /^\s*@?(\S+)\s+(?:in\s+)?#?(\S+)\s*$/i.exec(rawName) : null;
  if (both) [rawName, rawChannel] = [both[1], both[2]];
  const name = names([rawName])[0];
  const channel = names([typeof rawChannel === 'string' ? rawChannel.trim().replace(/^#/, '') : rawChannel])[0];
  // Kick's channel addresses can have hyphens.
  const login = /^[a-z0-9_-]{2,40}$/;
  return name && channel && login.test(name) && login.test(channel) ? { name, channel } : null;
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
    emoteClick: oneOf(c.emoteClick, ['card', 'off', 'insert', 'copy'] as const, d.emoteClick),
    badgeCards: b('badgeCards'),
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
    hiddenIn: list(c.hiddenIn, hiddenInRule),
    tabComplete: b('tabComplete'),
    tabPreview: b('tabPreview'),
    mentionComma: b('mentionComma'),
    emoteMenu: b('emoteMenu'),
    emoteMenuOnly: b('emoteMenuOnly'),
    usercardMessages: b('usercardMessages'),
    usercardLogs: oneOf(c.usercardLogs, ['recent', 'twitch-logs', 'twitch', 'off'] as const, d.usercardLogs),
    usercardNames: b('usercardNames'),
    hide: flags(TWITCH_HIDE_KEYS, c.hide, d.hide),
    hideKick: flags(KICK_HIDE_KEYS, c.hideKick, d.hideKick),
    autoClaim: b('autoClaim'),
    richTooltips: b('richTooltips'),
    nicknames: b('nicknames'),
    usercardNotes: b('usercardNotes'),
    shortcuts: b('shortcuts'),
    pauseOnHover: b('pauseOnHover'),
    pauseStill: typeof c.pauseStill === 'number' && Number.isFinite(c.pauseStill) ? Math.min(MAX_PAUSE_STILL, Math.max(0, Math.round(c.pauseStill))) : d.pauseStill,
    pauseKey: oneOf(c.pauseKey, PAUSE_KEYS, d.pauseKey),
    scrollback: typeof c.scrollback === 'number' && Number.isFinite(c.scrollback) ? Math.min(SCROLLBACK_MAX, Math.max(SCROLLBACK_MIN, Math.round(c.scrollback))) : d.scrollback,
    emoteChanges: b('emoteChanges'),
    plainNames: b('plainNames'),
  };
}

export function mergeHistory(v: unknown): HistorySettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.history;
  const lines = typeof o.lines === 'number' && Number.isFinite(o.lines) ? Math.min(HISTORY_MAX, Math.max(HISTORY_MIN, Math.round(o.lines))) : d.lines;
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

export function mergePage(v: unknown): PageSettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.page;
  const b = (k: keyof PageSettings) => bool(o[k], d[k] as boolean);
  return {
    skipMature: b('skipMature'),
    stats: b('stats'),
    videoClick: oneOf(o.videoClick, VIDEO_CLICKS, d.videoClick),
    sidePreview: b('sidePreview'),
    sideExpand: b('sideExpand'),
    replay: b('replay'),
    whispers: oneOf(o.whispers, WHISPER_HIDES, d.whispers),
    claimDrops: b('claimDrops'),
    offlineScreens: oneOf(o.offlineScreens, OFFLINE_SCREENS, d.offlineScreens),
  };
}

export function mergeStreamer(v: unknown): StreamerSettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS.streamer;
  const b = (k: keyof StreamerSettings) => bool(o[k], d[k] as boolean);
  return {
    when: oneOf(o.when, STREAMER_WHEN, d.when),
    shortcut: b('shortcut'),
    links: b('links'),
    avatars: b('avatars'),
    modNotes: b('modNotes'),
    whispers: b('whispers'),
    sounds: b('sounds'),
    notifications: b('notifications'),
  };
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
    shareEmoteCounts: s.shareEmoteCounts === true,
    animateOnlyFocused: typeof s.animateOnlyFocused === 'boolean' ? s.animateOnlyFocused : DEFAULTS.animateOnlyFocused,
    disabledChannels: Array.isArray(s.disabledChannels) ? [...new Set(s.disabledChannels.filter((c): c is string => typeof c === 'string').map((c) => c.slice(0, 60)))].slice(0, MAX_CHANNELS) : [],
    tooltips: typeof s.tooltips === 'boolean' ? s.tooltips : DEFAULTS.tooltips,
    overrideOthers: typeof s.overrideOthers === 'boolean' ? s.overrideOthers : DEFAULTS.overrideOthers,
    theme: oneOf(s.theme, ['dark', 'light', 'system'] as const, DEFAULTS.theme),
    corners: oneOf(s.corners, ['rounded', 'sharp'] as const, DEFAULTS.corners),
    nameFonts: bool(s.nameFonts, DEFAULTS.nameFonts),
    sevenMirror: bool(s.sevenMirror, false),
    sevenPresence: bool(s.sevenPresence, false),
    twitchCorners: bool(s.twitchCorners, false),
    twitchAccent: bool(s.twitchAccent, false),
    twitchColor: color(s.twitchColor) || DEFAULTS.twitchColor,
    chat: mergeChat(s.chat),
    history: mergeHistory(s.history),
    links: mergeLinks(s.links),
    notify: mergeNotify(s.notify),
    translate: mergeTranslate(s.translate),
    mod: mergeMod(s.mod),
    // Chat parity (src/features/chat-settings.ts).
    names: mergeNames(s.names),
    lines: mergeLines(s.lines),
    similar: mergeSimilar(s.similar),
    highlight: mergeHighlight(s.highlight),
    composer: mergeComposer(s.composer),
    emoteFx: mergeEmoteFx(s.emoteFx),
    page: mergePage(s.page),
    streamer: mergeStreamer(s.streamer),
    // Deck tools (src/features/tools-settings.ts).
    card: mergeCard(s.card),
    badgeSets: mergeBadgeSets(s.badgeSets),
    modPlus: mergeModPlus(s.modPlus),
    box: mergeBox(s.box),
    alerts: mergeAlerts(s.alerts),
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
  // Checked first: a rule's unset extras (a switched-off "notify", empty conditions) aren't stored.
  return (diff(merge(settings), DEFAULTS) ?? {}) as Record<string, unknown>;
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

/** Settings we once had and dropped: not carried along. */
const RETIRED = new Set(['lines.copyButton']);

/** The parts of what is stored that only a newer version knows (another device, or before a rollback). */
function unknownIn(stored: unknown, base: unknown, path = ''): Obj {
  const out: Obj = {};
  if (!isObj(stored) || !isObj(base)) return out;
  for (const [k, v] of Object.entries(stored)) {
    if (k === '__proto__' || RETIRED.has(path + k)) continue;
    if (!Object.hasOwn(base, k)) out[k] = v;
    else {
      const inner = unknownIn(v, base[k], `${path}${k}.`);
      if (Object.keys(inner).length) out[k] = inner;
    }
  }
  return out;
}

const joined = (a: Obj, b: Obj): Obj => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(out[k]) && isObj(v) ? joined(out[k], v) : v;
  return out;
};

const bytesOf = (stored: Obj) => new TextEncoder().encode(KEY + JSON.stringify(stored)).length;

export async function save(area: ExtStorageArea, settings: Settings): Promise<void> {
  const own = compact(settings);
  const all = joined(own, unknownIn((await area.get(KEY))[KEY], DEFAULTS));
  // Your own settings come first when both don't fit.
  await area.set({ [KEY]: bytesOf(all) > SYNC_QUOTA_BYTES ? own : all });
}

/** What the settings take in synced storage, in bytes (the key plus the JSON of what is stored). */
export function syncBytes(settings: Settings): number {
  return bytesOf(compact(settings));
}

const kb = (bytes: number) => (Math.round(bytes / 102.4) / 10).toFixed(1).replace(/\.0$/, '').replace('.', ',');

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

export { KEY as STORAGE_KEY };
