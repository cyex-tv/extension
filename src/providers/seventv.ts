// 7TV's public v3 REST API: the global set and a channel's set, for Twitch and Kick.
// An active emote's `flags & 1` marks it zero-width in that set.
import {
  type Emote,
  type EmoteImage,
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
import { cdnUrl, sevenImage } from './cdn';

export const API = 'https://7tv.io/v3';
const ZERO_WIDTH = 1;
const USER_ID = /^[0-9A-Za-z]{20,30}$/;

function images(host: Record<string, unknown>, still: boolean): EmoteImage[] {
  const base = str(host.url);
  if (!base) return [];
  const out: EmoteImage[] = [];
  for (const f of arr(host.files)) {
    if (!isObject(f) || str(f.format)?.toUpperCase() !== 'WEBP') continue;
    const name = str(f.name);
    const m = name?.match(/^(\d)x(_static)?\.webp$/);
    const width = num(f.width);
    const height = num(f.height);
    if (!name || !m || !width || !height || Boolean(m[2]) !== still) continue;
    const scale = Number(m[1]);
    if (![1, 2, 3, 4].includes(scale)) continue;
    const url = sevenImage(cdnUrl(`${https(base)}/${name}`));
    if (url) out.push({ scale: scale as EmoteImage['scale'], url, width, height });
  }
  return out.sort((a, b) => a.scale - b.scale);
}

/** One active emote of a set. */
export function active(raw: unknown): Emote | null {
  if (!isObject(raw) || !isObject(raw.data) || !isObject(raw.data.host)) return null;
  const id = str(raw.id);
  const name = emoteName(raw.name);
  if (!id || !name) return null;
  const moving = images(raw.data.host, false);
  if (moving.length === 0) return null;
  const animated = raw.data.animated === true;
  const emote: Emote = {
    provider: '7tv',
    id,
    name,
    zeroWidth: ((num(raw.flags) ?? 0) & ZERO_WIDTH) !== 0,
    animated,
    images: moving,
  };
  if (animated) {
    const stills = images(raw.data.host, true);
    if (stills.length) emote.stills = stills;
  }
  if (raw.data.listed === false) emote.unlisted = true;
  const owner = isObject(raw.data.owner) ? str(raw.data.owner.display_name) : undefined;
  if (owner) emote.owner = owner;
  const added = num(raw.timestamp);
  if (added && added > 1e12 && added < 1e13) emote.addedAt = added;
  const actor = isObject(raw.actor) ? str(raw.actor.display_name) : undefined;
  const adder = str(raw.actor_id);
  if (actor) emote.addedBy = actor;
  else if (adder && USER_ID.test(adder) && !/^0+$/.test(adder)) emote.adder = adder;
  const original = str(raw.data.name);
  if (original && original !== name) emote.original = original;
  return emote;
}

export function set(raw: unknown, scope: EmoteSet['scope']): EmoteSet {
  if (!isObject(raw)) throw new ShapeError('7tv', 'emote set');
  return { provider: '7tv', scope, emotes: arr(raw.emotes).flatMap((e) => active(e) ?? []) };
}

const adders = new Map<string, Promise<string | null>>();
/** The name of who added an emote (`Emote.adder`), asked once per page; null when 7TV doesn't say. */
export function adderName(fetch: FetchJson, id: string): Promise<string | null> {
  let name = adders.get(id);
  if (!name) {
    name = fetch(`${API}/users/${id}`).then(
      (u) => (isObject(u) && (str(u.display_name) || str(u.username))) || null,
      () => {
        adders.delete(id);
        return null;
      },
    );
    adders.set(id, name);
  }
  return name;
}

export const seventv: EmoteProvider = {
  id: '7tv',
  platforms: ['twitch', 'kick'],
  async global(fetch: FetchJson) {
    return set(await fetch(`${API}/emote-sets/global`), 'global');
  },
  async channel(fetch: FetchJson, platform: Platform, channelId: string, fresh = false) {
    if (!isPlatformId(channelId)) return { provider: '7tv', scope: 'channel', emotes: [] };
    const user = await fetch(`${API}/users/${platform}/${encodeURIComponent(channelId)}`, { fresh });
    if (!isObject(user) || !isObject(user.emote_set)) return { provider: '7tv', scope: 'channel', emotes: [] };
    const out = set(user.emote_set, 'channel');
    const id = str(user.emote_set.id);
    return id ? { ...out, setId: id } : out;
  },
};
