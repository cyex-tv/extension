// A channel's own FFZ mod and VIP badges: FFZ draws them in place of Twitch's. Done with a style
// alone, by the badge picture's address, so the site's elements (which React owns) stay as they are.
import { API } from '../providers/ffz';
import { cdnUrl } from '../providers/cdn';
import { type FetchJson, https, isObject, isPlatformId, str } from '../providers/types';

export type RoomBadges = { moderator?: string; vip?: string };

/** Twitch's own pictures for the two, the same in every channel. */
const TWITCH_ART = { moderator: '3267646d-33f0-4b17-b3df-f923a41db1d0', vip: 'b817aba4-fad8-49e2-b88a-7cc744dfa6ec' } as const;
/** FFZ draws a mod badge (a white shape) on Twitch's mod green; a VIP badge brings its own ground. */
const MOD_GREEN = '#34ae0a';
const PICTURE = /^https:\/\/cdn\.frankerfacez\.com\/room-badge\/(?:mod|vip)\/[\w/.-]+$/;

function largest(urls: unknown): string | null {
  if (!isObject(urls)) return null;
  const raw = str(urls['4']) ?? str(urls['2']) ?? str(urls['1']);
  const url = raw && cdnUrl(https(raw));
  return url && PICTURE.test(url) ? url : null;
}

export async function ffzRoomBadges(fetch: FetchJson, channelId: string): Promise<RoomBadges> {
  if (!isPlatformId(channelId)) return {};
  const raw = await fetch(`${API}/room/id/${encodeURIComponent(channelId)}`);
  if (!isObject(raw) || !isObject(raw.room)) return {};
  const moderator = largest(raw.room.mod_urls);
  const vip = largest(raw.room.vip_badge);
  return { ...(moderator ? { moderator } : {}), ...(vip ? { vip } : {}) };
}

/** Shared chat lines from another channel keep Twitch's badges: these belong to this channel. */
export function roomBadgeCss(badges: RoomBadges, lines: string): string {
  return (['moderator', 'vip'] as const).flatMap((kind) => {
    const url = badges[kind];
    if (!url) return [];
    const img = `img[src*="/badges/v1/${TWITCH_ART[kind]}/"]`;
    const ground = kind === 'moderator' ? MOD_GREEN : 'transparent';
    return `:is(${lines}):not([data-cyextv-shared]) ${img}{object-position:-999px 0!important;background:${ground} url("${url}") center/contain no-repeat!important}`;
  }).join('\n');
}

/** The channel badge drawn over one of Twitch's, or null: for the badge card. */
export function roomBadgeOn(img: HTMLImageElement): { src: string; color: string } | null {
  const style = img.ownerDocument.defaultView?.getComputedStyle(img);
  const src = /url\("?([^")]+)"?\)/.exec(style?.backgroundImage ?? '')?.[1];
  return src && PICTURE.test(src) ? { src, color: style!.backgroundColor } : null;
}
