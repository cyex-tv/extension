// The user card's outside facts, as cyex deck reads them: api.ivr.fi (public, no account) for the
// account (created, followers, Staff / Partner / Affiliate, verified bot, chat colour, badges, the
// last stream) and the sub status in a channel (months, tier, who gifted it, follow age); roles.tv
// for where someone is mod, VIP, founder or artist elsewhere; 7tv.io for their 7TV profile. Every
// call goes through the background's fetch (timeouts, caching, the optional host permissions);
// anything shaped oddly is dropped, and only digits and Twitch logins ever go into an address.
import { type FetchJson, arr, isObject, num, str } from '../../providers/types';

export const IVR = 'https://api.ivr.fi/v2/twitch';
export const ROLES = 'https://roles.tv/api';
const LOGIN = /^[a-z0-9_]{1,25}$/;
const DIGITS = /^\d{1,20}$/;
const HEX = /^#[0-9a-f]{6}$/i;

const text = (v: unknown, max = 200): string | null => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').trim() : '';
  return s ? s.slice(0, max) : null;
};
const time = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

export type IvrUser = {
  id: string | null;
  createdAt: number | null;
  followers: number | null;
  staff: boolean;
  partner: boolean;
  affiliate: boolean;
  verifiedBot: boolean;
  chatColor: string | null;
  /** Their global badges' titles. */
  badges: string[];
  lastLive: number | null;
  lastTitle: string | null;
  /** Live now (that stream is the last one). */
  live: boolean;
};

/** `/v2/twitch/user?login=` answers a list; an unknown login gives `[]` (null here). */
export function readIvrUser(raw: unknown): IvrUser | null {
  const u = arr(raw)[0];
  if (!isObject(u)) return null;
  const roles = isObject(u.roles) ? u.roles : {};
  const last = isObject(u.lastBroadcast) ? u.lastBroadcast : {};
  const lastLive = time(last.startedAt);
  const id = str(u.id);
  const color = str(u.chatColor);
  const followers = num(u.followers);
  return {
    id: id && DIGITS.test(id) ? id : null,
    createdAt: time(u.createdAt),
    followers: followers !== undefined && followers >= 0 ? Math.round(followers) : null,
    staff: roles.isStaff === true,
    partner: roles.isPartner === true,
    affiliate: roles.isAffiliate === true,
    verifiedBot: u.verifiedBot === true,
    chatColor: color && HEX.test(color) ? color.toLowerCase() : null,
    badges: arr(u.badges).flatMap((b) => (isObject(b) ? (text(b.title, 60) ?? []) : [])).slice(0, 20),
    lastLive,
    lastTitle: lastLive !== null ? text(last.title) : null,
    live: lastLive !== null && u.stream !== null && u.stream !== undefined,
  };
}

export type SubStatus = {
  /** They hide it; nothing else is known. */
  hidden: boolean;
  followedAt: number | null;
  months: number;
  active: boolean;
  /** `1`, `2`, `3` or `prime`, while active. */
  tier: string | null;
  gift: boolean;
  /** Who gifted it (display name, else login); null for an anonymous gift or none. */
  gifter: string | null;
};

export function readSubAge(raw: unknown): SubStatus | null {
  if (!isObject(raw)) return null;
  const meta = isObject(raw.meta) ? raw.meta : null;
  const gift = meta && isObject(meta.giftMeta) ? meta.giftMeta : null;
  const g = gift && isObject(gift.gifter) ? gift.gifter : null;
  const months = isObject(raw.cumulative) ? num(raw.cumulative.months) : undefined;
  const tier = meta ? (meta.type === 'prime' ? 'prime' : (str(meta.tier)?.match(/^[123]$/)?.[0] ?? '1')) : null;
  return {
    hidden: raw.statusHidden === true,
    followedAt: time(raw.followedAt),
    months: months !== undefined && months > 0 ? Math.round(months) : 0,
    active: !!meta,
    tier,
    gift: !!gift,
    gifter: g ? (text(g.displayName, 25) ?? text(g.login, 25)) : null,
  };
}

export async function ivrUser(fetch: FetchJson, login: string): Promise<IvrUser | null> {
  if (!LOGIN.test(login)) return null;
  return readIvrUser(await fetch(`${IVR}/user?login=${login}`));
}

export async function subAge(fetch: FetchJson, login: string, channel: string): Promise<SubStatus | null> {
  if (!LOGIN.test(login) || !LOGIN.test(channel)) return null;
  return readSubAge(await fetch(`${IVR}/subage/${login}/${channel}`));
}

// --- roles.tv -----------------------------------------------------------------------------------

export type OtherRole = 'mod' | 'vip' | 'founder' | 'artist';
export const OTHER_ROLES: readonly OtherRole[] = ['mod', 'vip', 'founder', 'artist'];
const ROLE_PATH: Record<OtherRole, string> = { mod: 'moderators', vip: 'vips', founder: 'founders', artist: 'artists' };
export type RoleCounts = Record<OtherRole, number>;
export type RoleChannel = { login: string; name: string; active: boolean };
export type RolePage = { channels: RoleChannel[]; total: number };

export function readRoleCounts(raw: unknown): RoleCounts {
  const data = isObject(raw) && isObject(raw.data) ? raw.data : {};
  const r = isObject(data.roles) ? data.roles : {};
  const n = (v: unknown) => Math.max(0, Math.round(num(v) ?? 0));
  return { mod: n(r.moderators), vip: n(r.vips), founder: n(r.founders), artist: n(r.artists) };
}

export function readRolePage(raw: unknown): RolePage {
  const o = isObject(raw) ? raw : {};
  const channels = arr(o.data).flatMap((c): RoleChannel[] => {
    if (!isObject(c)) return [];
    const login = str(c.login)?.toLowerCase();
    if (!login || !LOGIN.test(login)) return [];
    return [{ login, name: text(c.displayName, 25) ?? login, active: c.active !== false }];
  });
  return { channels, total: Math.max(channels.length, Math.round(num(o.total) ?? 0)) };
}

export async function roleCounts(fetch: FetchJson, id: string): Promise<RoleCounts | null> {
  if (!DIGITS.test(id)) return null;
  const raw = await fetch(`${ROLES}/user/id/${id}`);
  return raw === null ? null : readRoleCounts(raw);
}

export async function rolePage(fetch: FetchJson, id: string, role: OtherRole, perPage = 20): Promise<RolePage> {
  if (!DIGITS.test(id)) return { channels: [], total: 0 };
  return readRolePage(await fetch(`${ROLES}/stats/user/${ROLE_PATH[role]}/id/${id}?per_page=${perPage}`));
}

// --- 7TV profile ----------------------------------------------------------------------------------

const SEVENTV_ID = /^[0-9A-Za-z]{10,40}$/;

/** Their 7TV profile's address, when they have a 7TV account (by their Twitch or Kick id). */
export async function seventvProfile(fetch: FetchJson, userId: string, platform: 'twitch' | 'kick' = 'twitch'): Promise<string | null> {
  if (!DIGITS.test(userId)) return null;
  const raw = await fetch(`https://7tv.io/v3/users/${platform}/${userId}`);
  const id = isObject(raw) && isObject(raw.user) ? str(raw.user.id) : undefined;
  return id && SEVENTV_ID.test(id) ? `https://7tv.app/users/${id}` : null;
}

// --- Kick -------------------------------------------------------------------------------------------

/** What Kick's own card asks for: `GET /api/v2/channels/{channel}/users/{slug}` (same origin). */
export type KickUser = {
  id: string | null;
  slug: string | null;
  createdAt: number | null;
  followingSince: number | null;
  /** Months subscribed to this channel (0: not, or never). */
  subMonths: number;
  moderator: boolean;
  owner: boolean;
  staff: boolean;
  banned: boolean;
  /** Kick's role and sub badges: `moderator`, `vip`, `og`, `sub_gifter`, `subscriber`, … */
  badges: { type: string; text: string; count: number | null }[];
  /** Badge art Kick names (`badges_v2`), https only. */
  art: { name: string; src: string }[];
};

const KICK_SLUG = /^[a-z0-9_-]{1,40}$/i;
const KICK_TYPE = /^[a-z0-9_-]{1,40}$/;

export function readKickUser(raw: unknown): KickUser | null {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'number' && Number.isSafeInteger(raw.id) ? String(raw.id) : str(raw.id);
  const slug = str(raw.slug);
  const months = num(raw.subscribed_for);
  const badges = arr(raw.badges).flatMap((b) => {
    if (!isObject(b) || b.active === false) return [];
    const type = str(b.type)?.toLowerCase();
    if (!type || !KICK_TYPE.test(type)) return [];
    const n = num(b.count);
    return [{ type, text: text(b.text, 60) ?? type, count: n !== undefined && n >= 0 ? Math.round(n) : null }];
  }).slice(0, 20);
  const art = arr(raw.badges_v2).flatMap((b) => {
    if (!isObject(b)) return [];
    const src = str(b.image_url) ?? '';
    const name = text(b.name, 60);
    return name && /^https:\/\/[^\s"'<>\\`]{1,2000}$/.test(src) ? [{ name, src }] : [];
  }).slice(0, 20);
  return {
    id: id && DIGITS.test(id) ? id : null,
    slug: slug && KICK_SLUG.test(slug) ? slug.toLowerCase() : null,
    createdAt: time(raw.created_at),
    followingSince: time(raw.following_since),
    subMonths: months !== undefined && months > 0 ? Math.round(months) : 0,
    moderator: raw.is_moderator === true,
    owner: raw.is_channel_owner === true,
    staff: raw.is_staff === true,
    banned: isObject(raw.banned),
    badges,
    art,
  };
}

export type KickFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Asks Kick for the card's person in this channel, with the viewer's own cookies (same origin). */
export async function kickUser(fetch: KickFetch, channel: string, slug: string): Promise<KickUser | null> {
  if (!KICK_SLUG.test(channel) || !KICK_SLUG.test(slug)) return null;
  const init: RequestInit = { credentials: 'include', headers: { accept: 'application/json' } };
  if (typeof AbortSignal.timeout === 'function') init.signal = AbortSignal.timeout(5000);
  const res = await fetch(`/api/v2/channels/${encodeURIComponent(channel.toLowerCase())}/users/${encodeURIComponent(slug.toLowerCase())}`, init);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('kick ' + res.status);
  return readKickUser(await res.json());
}

// --- Formats ------------------------------------------------------------------------------------

/** 12345 → "12,345". */
export const count = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** How long ago, roughly: "3 years", "5 months", "12 days", "4 hours". */
export function ago(ms: number, now: number): string {
  const s = Math.max(0, (now - ms) / 1000);
  const units: [number, string][] = [
    [31_536_000, 'year'],
    [2_592_000, 'month'],
    [86_400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, unit] of units) {
    const n = Math.floor(s / size);
    if (n >= 1) return `${n} ${unit}${n === 1 ? '' : 's'}`;
  }
  return 'moments';
}

/** "Tier 1, 14 months, gift from x" or "Not subscribed, 38 months before". */
export function subText(s: SubStatus, withGifter: boolean): string {
  if (s.hidden) return 'Hidden by them';
  if (!s.active) return s.months ? `Not now, ${s.months} month${s.months === 1 ? '' : 's'} before` : 'Not subscribed';
  const tier = s.tier === 'prime' ? 'Prime' : `Tier ${s.tier ?? '1'}`;
  const months = s.months ? `, ${s.months} month${s.months === 1 ? '' : 's'}` : '';
  const gift = s.gift && withGifter ? `, gift from ${s.gifter ?? 'someone anonymous'}` : s.gift ? ', a gift' : '';
  return `${tier}${months}${gift}`;
}
