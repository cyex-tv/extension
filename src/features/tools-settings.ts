// Settings for the deck tools groups: what the site's user card shows (and the outside lookups
// behind it), extra badge sets, more mod tools, message box helpers and live alerts. Each group
// has its defaults and a `merge` that takes anything stored and falls back per field. Defaults
// follow cyex deck, except that sounds start off and anything that needs an optional permission
// (api.ivr.fi, roles.tv, the badge lists, the notifications permission) starts off.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const int = (v: unknown, min: number, max: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
// Control characters (newlines too) would be sent as separate lines or not at all.
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f\\u2028\\u2029]+', 'g');
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(CONTROL, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max).trim() : '');

/** Logins: trimmed, lower case, without @, unique, Twitch-shaped. */
function logins(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const s = typeof x === 'string' ? x.trim().replace(/^@/, '').toLowerCase() : '';
    if (/^[a-z0-9_]{2,25}$/.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

// --- User card ------------------------------------------------------------------------------------

/** What our part of the site's user card can show, in the order it shows them (deck's usercard items). */
export const CARD_ITEMS = [
  'chips',
  'verifiedBot',
  'paint',
  'badges',
  'userId',
  'chatColor',
  'seventvProfile',
  'avatars',
  'follow',
  'created',
  'followers',
  'lastLive',
  'sub',
  'gifter',
  'followAge',
] as const;
export type CardItem = (typeof CARD_ITEMS)[number];
/** The items only api.ivr.fi knows (shown once "Look people up on api.ivr.fi" is on). */
export const IVR_ITEMS: readonly CardItem[] = ['chips', 'verifiedBot', 'created', 'followers', 'lastLive', 'sub', 'gifter', 'followAge'];

/** A button of your own on the card: a label and the command it sends ({user}, {channel}). */
export type CardButton = { label: string; command: string };
export const CARD_BUTTONS_MAX = 8;
export const CARD_LABEL_MAX = 24;
export const CARD_COMMAND_MAX = 300;

export type CardSettings = {
  /** Each item on its own; an item that is off isn't looked up either. */
  show: Record<CardItem, boolean>;
  /** Ask api.ivr.fi (public, no account) for the account, stream and sub facts. Needs its permission. */
  ivr: boolean;
  /** Where they are mod, VIP, founder or artist elsewhere, from roles.tv. Needs its permission. */
  roles: boolean;
  buttons: CardButton[];
};
export const CARD_DEFAULTS: CardSettings = {
  show: Object.fromEntries(CARD_ITEMS.map((k) => [k, true])) as Record<CardItem, boolean>,
  ivr: false,
  roles: false,
  buttons: [],
};

export function cardButton(o: Obj): CardButton | null {
  const command = line(o.command, CARD_COMMAND_MAX);
  // A button added by its command alone is named after it until it gets a label.
  const label = line(o.label, CARD_LABEL_MAX) || command.slice(0, CARD_LABEL_MAX).trim();
  return label && command ? { label, command } : null;
}

export function mergeCard(v: unknown): CardSettings {
  const o = isObj(v) ? v : {};
  const show = isObj(o.show) ? o.show : {};
  const d = CARD_DEFAULTS;
  const buttons = Array.isArray(o.buttons) ? o.buttons.flatMap((b) => (isObj(b) ? (cardButton(b) ?? []) : [])).slice(0, CARD_BUTTONS_MAX) : [];
  return {
    show: Object.fromEntries(CARD_ITEMS.map((k) => [k, bool(show[k], d.show[k])])) as Record<CardItem, boolean>,
    ivr: bool(o.ivr, d.ivr),
    roles: bool(o.roles, d.roles),
    buttons,
  };
}

/** Whether the card asks api.ivr.fi for the user (`user`) and for the sub status here (`subage`). */
export function ivrNeeds(c: CardSettings): { user: boolean; subage: boolean } {
  if (!c.ivr) return { user: false, subage: false };
  const s = c.show;
  return { user: s.chips || s.verifiedBot || s.created || s.followers || s.lastLive, subage: s.sub || s.gifter || s.followAge };
}

// --- Extra badge sets -------------------------------------------------------------------------------

/** Badge sets other chat clients hand out (cyex deck's extra badge sets). */
export const BADGE_SETS = ['ffzap', 'chatsen', 'dankchat', 'homies', 'satorino'] as const;
export type BadgeSet = (typeof BADGE_SETS)[number];
export type BadgeSetSettings = Record<BadgeSet, boolean>;
export const BADGE_SET_DEFAULTS: BadgeSetSettings = { ffzap: false, chatsen: false, dankchat: false, homies: false, satorino: false };

export function mergeBadgeSets(v: unknown): BadgeSetSettings {
  const o = isObj(v) ? v : {};
  return Object.fromEntries(BADGE_SETS.map((k) => [k, bool(o[k], BADGE_SET_DEFAULTS[k])])) as BadgeSetSettings;
}

// --- More mod tools ---------------------------------------------------------------------------------

/** Ad break lengths Twitch takes for /commercial (seconds). */
export const AD_LENGTHS = [30, 60, 90, 120, 150, 180] as const;
export type ModPlusSettings = {
  /** Mod, unmod, VIP and un-VIP on the user card (broadcaster and lead mods only). */
  roleButtons: boolean;
  /** Ad break buttons in the chat mode menu (broadcaster only). */
  commercial: boolean;
  /** Ad break lengths in seconds, from AD_LENGTHS. */
  adPresets: number[];
  /** Channels (logins) where the mod tools stay hidden even though you moderate there. */
  offIn: string[];
};
export const MOD_PLUS_DEFAULTS: ModPlusSettings = { roleButtons: true, commercial: true, adPresets: [30, 60, 90, 120, 150], offIn: [] };

export function mergeModPlus(v: unknown): ModPlusSettings {
  const o = isObj(v) ? v : {};
  const d = MOD_PLUS_DEFAULTS;
  const ads: number[] = [];
  if (Array.isArray(o.adPresets)) {
    for (const x of o.adPresets) {
      const n = typeof x === 'string' && /^\s*\d{1,4}\s*s?\s*$/i.test(x) ? parseInt(x, 10) : x;
      if (typeof n === 'number' && (AD_LENGTHS as readonly number[]).includes(n) && !ads.includes(n)) ads.push(n);
    }
  }
  return {
    roleButtons: bool(o.roleButtons, d.roleButtons),
    commercial: bool(o.commercial, d.commercial),
    adPresets: ads.length ? ads.sort((a, b) => a - b) : [...d.adPresets],
    offIn: logins(o.offIn, 200),
  };
}

// --- Message box helpers ----------------------------------------------------------------------------

export const CHEER_MAX = 1_000_000;
export type BoxSettings = {
  /** Ask before sending a message that cheers more than this many Bits; 0 never asks. */
  cheerConfirm: number;
  /** A character count by the box near the limit (500, /me 491). */
  counter: boolean;
  /** How long until you can send again, when Twitch says slow mode or a timeout. */
  countdown: boolean;
  /** What you were writing is kept per channel (this tab) and put back when you come back. */
  drafts: boolean;
  /** `:flag_ch:` becomes the flag when sent. */
  flags: boolean;
};
export const BOX_DEFAULTS: BoxSettings = { cheerConfirm: 1000, counter: true, countdown: true, drafts: true, flags: true };

export function mergeBox(v: unknown): BoxSettings {
  const o = isObj(v) ? v : {};
  const d = BOX_DEFAULTS;
  const b = (k: keyof BoxSettings) => bool(o[k], d[k] as boolean);
  return { cheerConfirm: int(o.cheerConfirm, 0, CHEER_MAX, d.cheerConfirm), counter: b('counter'), countdown: b('countdown'), drafts: b('drafts'), flags: b('flags') };
}

// --- Live alerts and the bell -----------------------------------------------------------------------

export type LiveScope = 'all' | 'listed';
export type AlertSettings = {
  /** A short sound when a followed channel goes live (in the Twitch tab). */
  liveSound: boolean;
  /** Every followed channel, or only the listed ones. */
  liveScope: LiveScope;
  liveChannels: string[];
  /** New items under Twitch's notification bell as desktop notifications (the count only). */
  bell: boolean;
};
export const ALERT_DEFAULTS: AlertSettings = { liveSound: false, liveScope: 'all', liveChannels: [], bell: false };
export const LIVE_CHANNELS_MAX = 100;

export function mergeAlerts(v: unknown): AlertSettings {
  const o = isObj(v) ? v : {};
  const d = ALERT_DEFAULTS;
  return {
    liveSound: bool(o.liveSound, d.liveSound),
    liveScope: oneOf(o.liveScope, ['all', 'listed'] as const, d.liveScope),
    liveChannels: logins(o.liveChannels, LIVE_CHANNELS_MAX),
    bell: bool(o.bell, d.bell),
  };
}

/** Whether a channel that went live is one to tell about. */
export function wantsLive(a: AlertSettings, login: string): boolean {
  return a.liveScope === 'all' || a.liveChannels.includes(login.toLowerCase());
}
