// cyex.tv's public reads (api.cyex.tv/v1): the global set, a channel's active set, and
// personal sets for up to 100 chatters at once. Only emotes whose files exist are kept: a fresh
// upload has none until cyex.tv's worker has made them.
import {
  type EmoteImage,
  type Emote,
  type EmoteProvider,
  type EmoteSet,
  type FetchJson,
  type Platform,
  ShapeError,
  arr,
  emoteName,
  https,
  isObject,
  isPlatformId,
  num,
  str,
} from './types';
import { cdnUrl } from './cdn';
import { type ModifierMode, modeOf } from '../chat/modifiers';
import { API_ORIGIN, LOCAL_API } from '../env';

export const API = `${API_ORIGIN}/v1`;
/** Chatters per personal-set lookup (cyex.tv's limit). */
export const LOOKUP_MAX = 100;

function images(host: string, files: unknown[], still: boolean): EmoteImage[] {
  const out: EmoteImage[] = [];
  for (const f of files) {
    if (!isObject(f) || f.format !== 'WEBP' && f.format !== 'webp') continue;
    const name = str(f.name);
    const width = num(f.width);
    const height = num(f.height);
    const isStatic = f.is_static === true || f.isStatic === true;
    const scale = num(f.scale) ?? Number(name?.match(/^(\d)x/)?.[1]);
    if (!name || !width || !height || isStatic !== still || ![1, 2, 3, 4].includes(scale)) continue;
    const url = cdnUrl(`${LOCAL_API && host.startsWith(`${API_ORIGIN}/`) ? host : https(host)}/${name}`);
    if (url) out.push({ scale: scale as EmoteImage['scale'], url, width, height });
  }
  return out.sort((a, b) => a.scale - b.scale);
}

/** One member of a set: its name and zero-width flag here, the emote's files. */
export function member(raw: unknown): Emote | null {
  if (!isObject(raw) || !isObject(raw.emote)) return null;
  const e = raw.emote;
  const id = str(e.id);
  const name = emoteName(str(raw.name) ?? e.name);
  const host = str(e.host);
  if (!id || !name || !host) return null;
  const files = arr(e.files);
  const animated = e.animated === true;
  const moving = images(host, files, false);
  if (moving.length === 0) return null;
  const emote: Emote = {
    provider: 'cyextv',
    id,
    name,
    zeroWidth: raw.zero_width === true || raw.zeroWidth === true,
    animated,
    images: moving,
  };
  if (animated) {
    const stills = images(host, files, true);
    if (stills.length) emote.stills = stills;
  }
  const owner = isObject(e.owner) ? str(e.owner.display_name) ?? str(e.owner.displayName) : undefined;
  if (owner) emote.owner = owner;
  const original = str(e.name);
  if (original && original !== name) emote.original = original;
  const added = Date.parse(str(raw.added_at) ?? '');
  if (added) emote.addedAt = added;
  const adder = isObject(raw.added_by_user) ? str(raw.added_by_user.display_name) : undefined;
  if (adder) emote.addedBy = adder;
  return emote;
}

export function set(raw: unknown, scope: EmoteSet['scope']): EmoteSet {
  if (!isObject(raw)) throw new ShapeError('cyextv', 'set');
  return { provider: 'cyextv', scope, emotes: arr(raw.emotes).flatMap((m) => member(m) ?? []) };
}

export const cyextv: EmoteProvider = {
  id: 'cyextv',
  platforms: ['twitch', 'kick'],
  async global(fetch: FetchJson, fresh = false) {
    return set(await fetch(`${API}/sets/global`, { fresh }), 'global');
  },
  channel: cyexChannel,
};

/** Apply channel rules from the same response as the active set, even if that set fails to load. */
export async function cyexChannel(
  fetch: FetchJson, platform: Platform, channelId: string, fresh = false,
  rules?: (personal: boolean, modifiers: ModifierMode) => void,
): Promise<EmoteSet> {
  const empty: EmoteSet = { provider: 'cyextv', scope: 'channel', emotes: [] };
  if (!isPlatformId(channelId)) return empty;
  const ch = await fetch(`${API}/channels/${platform}/${encodeURIComponent(channelId)}`, { fresh });
  rules?.(!isObject(ch) || ch.allow_personal_emotes !== false, modeOf(isObject(ch) ? ch[MODIFIERS_FIELD] : undefined));
  if (!isObject(ch)) return empty;
  const active = str(ch.active_set_id);
  if (!active) return empty;
  const raw = await fetch(`${API}/sets/${encodeURIComponent(active)}`, { fresh });
  return raw ? { ...set(raw, 'channel'), setId: active } : empty;
}

/** Whether a channel shows other people's personal emotes (default yes). */
export async function allowsPersonal(fetch: FetchJson, platform: Platform, channelId: string): Promise<boolean> {
  if (!isPlatformId(channelId)) return true;
  const ch = await fetch(`${API}/channels/${platform}/${encodeURIComponent(channelId)}`);
  return !isObject(ch) || ch.allow_personal_emotes !== false;
}

/**
 * The channel's emote-modifier setting (`all`, `still` or `off`), from the same channel read.
 * The API's field name lives here only; a missing or unknown value means `all`.
 */
export const MODIFIERS_FIELD = 'modifiers';
export async function channelModifiers(fetch: FetchJson, platform: Platform, channelId: string): Promise<ModifierMode> {
  if (!isPlatformId(channelId)) return 'all';
  const ch = await fetch(`${API}/channels/${platform}/${encodeURIComponent(channelId)}`);
  return modeOf(isObject(ch) ? ch[MODIFIERS_FIELD] : undefined);
}

/** Event sets one lookup may bring, and one chatter may hold shown, at most (the API sends far fewer). */
export const EVENT_SETS_MAX = 100;
export const EVENT_PER_CHATTER_MAX = 20;
/** Sets per `POST /v1/sets/lookup` (cyex.tv's limit). */
export const SETS_LOOKUP_MAX = 25;
const EVENT_EMOTES_MAX = 200;
const SET_ID = /^[0-9A-Za-z_-]{1,40}$/;

/** An earned event set (ADR 0044): the same for every holder, kept by ID and `version`. */
export type EventSet = { id: string; name: string; version: number; set: EmoteSet };

/** One event set from the API, its emotes tagged with its name; null when it isn't a usable set. */
export function eventSet(raw: unknown): EventSet | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  if (!id || !SET_ID.test(id)) return null;
  const name = (str(raw.name) ?? '').replace(/\s+/g, ' ').trim().slice(0, 64) || 'Event';
  const version = num(raw.version);
  const emotes = arr(raw.emotes)
    .slice(0, EVENT_EMOTES_MAX)
    .flatMap((m) => member(m) ?? [])
    .map((e) => ({ ...e, event: name }));
  if (emotes.length === 0) return null;
  return { id, name, version: version !== undefined && version >= 0 ? Math.floor(version) : 0, set: { provider: 'cyextv', scope: 'personal', emotes, setId: id } };
}

/** Who holds which event sets: user ID to set IDs, newest earned first. Malformed entries are left out. */
function holders(raw: unknown, known: (id: string) => boolean): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const entry of arr(raw)) {
    if (!isObject(entry)) continue;
    const user = str(entry.platform_user_id);
    if (!user || !isPlatformId(user)) continue;
    const ids = [...new Set(arr(entry.set_ids).filter((i): i is string => typeof i === 'string' && SET_ID.test(i) && known(i)))].slice(0, EVENT_PER_CHATTER_MAX);
    if (ids.length) out.set(user, ids);
  }
  return out;
}

export type ChatterSets = {
  /** Each chatter's non-empty personal set. */
  personal: Map<string, EmoteSet>;
  /** Each chatter's event set IDs, newest earned first (only sets we got). */
  holders: Map<string, string[]>;
  /** The event sets named in `holders`, by ID. */
  events: Map<string, EventSet>;
};

/** Personal and event sets of these chatters (up to 100), by platform user ID. */
export async function chatterSets(fetch: FetchJson, platform: Platform, userIds: string[]): Promise<ChatterSets> {
  const out: ChatterSets = { personal: new Map(), holders: new Map(), events: new Map() };
  const ids = [...new Set(userIds.filter(isPlatformId))].slice(0, LOOKUP_MAX);
  if (ids.length === 0) return out;
  const found = await fetch(`${API}/personal-sets/lookup`, { method: 'POST', body: { platform, user_ids: ids } });
  if (!isObject(found)) return out;
  const asked = new Set(ids);
  for (const entry of arr(found.sets)) {
    if (!isObject(entry)) continue;
    const user = str(entry.platform_user_id);
    if (!user || !asked.has(user)) continue;
    const s = set(entry.set, 'personal');
    if (s.emotes.length) out.personal.set(user, s);
  }
  for (const raw of arr(found.event_sets).slice(0, EVENT_SETS_MAX)) {
    const e = eventSet(raw);
    if (e) out.events.set(e.id, e);
  }
  for (const [user, list] of holders(found.event_holders, (id) => out.events.has(id))) if (asked.has(user)) out.holders.set(user, list);
  return out;
}

/** Personal sets of these chatters, by platform user ID. Chatters without one are left out. */
export async function personal(fetch: FetchJson, platform: Platform, userIds: string[]): Promise<Map<string, EmoteSet>> {
  return (await chatterSets(fetch, platform, userIds)).personal;
}

/** Event sets by ID, fresh from the API (25 a request); unknown, hidden and empty ones are left out. Throws on a bad answer. */
export async function eventSetsById(fetch: FetchJson, ids: string[]): Promise<Map<string, EventSet>> {
  const out = new Map<string, EventSet>();
  // The caller's cache can contain several personal-set batches. Truncating this list
  // would make every omitted set look deleted to the caller.
  const want = [...new Set(ids.filter((i) => SET_ID.test(i)))];
  for (let i = 0; i < want.length; i += SETS_LOOKUP_MAX) {
    const batch = want.slice(i, i + SETS_LOOKUP_MAX);
    const found = await fetch(`${API}/sets/lookup`, { method: 'POST', body: { ids: batch }, fresh: true });
    // An answer that isn't a set list (an error, a 404) is not "these sets are gone".
    if (!isObject(found) || !Array.isArray(found.sets)) throw new ShapeError('cyextv', 'sets lookup');
    for (const raw of found.sets) {
      const e = eventSet(raw);
      if (e && batch.includes(e.id)) out.set(e.id, e);
    }
  }
  return out;
}
