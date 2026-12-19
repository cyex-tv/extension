// Extra badge sets other chat clients hand out, read as cyex deck reads them (each off until
// switched on, each behind its own optional host permission, all keyed by Twitch user ID):
// - FFZ:AP (FrankerFaceZ Add-On Pack, by Lordmau5): supporters, a picture per person.
// - Chatsen (a mobile Twitch client): its badge catalogue and who wears what, one JSON on GitHub;
//   a person shows their most important one.
// - DankChat (an Android Twitch client, by flex3r): badge types, each with its wearers.
// - Chatterino Homies (by itzAlex): the team's two lists and the badges people made for themselves.
// A list that fails keeps what the set had (the app's loader); for Homies one failing list of the
// three is skipped.
import type { Badge, BadgeMap } from './badges';
import { type FetchJson, arr, isObject, str } from '../providers/types';

export const FFZAP_URL = 'https://api.ffzap.com/v1/supporters';
const FFZAP_PICTURES = 'https://api.ffzap.com/v1/user/badge';
export const CHATSEN_URL = 'https://raw.githubusercontent.com/chatsen/resources/master/assets/data.json';
export const DANKCHAT_URL = 'https://flxrs.com/api/badges';
export const SATORINO_URL = 'https://satorino.satos.cc/api/badges/v2';

export async function satorinoBadges(fetch: FetchJson): Promise<BadgeMap> {
  const data = await fetch(SATORINO_URL);
  if (!isObject(data) || data.version !== 2 || !isObject(data.badges) || !isObject(data.users)) {
    throw new Error('Unexpected Satorino badge feed');
  }
  const catalog = new Map<string, Badge>();
  for (const [id, art] of Object.entries(data.badges)) {
    if (!isObject(art)) continue;
    const name = title(str(art.name) ?? '');
    const urls: [string, string, string] = [str(art.image1x) ?? '', str(art.image2x) ?? '', str(art.image3x) ?? ''];
    if (!name || !urls.every(url => picture(url) && /^https:\/\/satorino\.satos\.cc\/badges\/[\w.-]+\.webp$/.test(url))) continue;
    catalog.set(id, { provider: 'satorino', id, title: name, urls });
  }
  const out: BadgeMap = new Map();
  for (const [user, ids] of Object.entries(data.users)) {
    for (const id of arr(ids)) {
      const badge = typeof id === 'string' && catalog.get(id);
      if (badge) give(out, user, badge);
    }
  }
  return out;
}
export const HOMIES_MADE_URL = 'https://chatterinohomies.com/api/badges/list';
export const HOMIES_TEAM_URL = 'https://itzalex.github.io/badges';
export const HOMIES_TEAM_MORE_URL = 'https://itzalex.github.io/badges2';

/** A picture we may draw: https, short, nothing that could break out of an attribute. */
export const picture = (url: string) => url.length <= 2048 && url.startsWith('https://') && !/[\s"'<>\\`\u0000-\u001f\u007f]/.test(url);
const userId = (id: string) => /^\d{1,20}$/.test(id);
const title = (t: string) => t.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function give(map: BadgeMap, user: string, badge: Badge) {
  if (!userId(user)) return;
  const list = map.get(user);
  if (!list) map.set(user, [badge]);
  else if (!list.some((b) => b.id === badge.id)) list.push(badge);
}

/** The people behind FFZ:AP, as the project names them. */
const FFZAP_STAFF: Record<string, string> = {
  '26964566': 'FFZ:AP Developer',
  '11819690': 'FFZ:AP Helper',
  '36442149': 'FFZ:AP Helper',
  '29519423': 'FFZ:AP Helper',
  '22025290': 'FFZ:AP Helper',
  '4867723': 'FFZ:AP Helper',
};

export function readFfzap(raw: unknown): BadgeMap {
  const out: BadgeMap = new Map();
  for (const s of arr(raw)) {
    if (!isObject(s)) continue;
    const id = typeof s.id === 'number' ? String(s.id) : str(s.id);
    if (!id || !userId(id)) continue;
    const base = `${FFZAP_PICTURES}/${id}`;
    const colored = s.badge_is_colored === true || (typeof s.badge_is_colored === 'number' && s.badge_is_colored !== 0);
    const color = str(s.badge_color);
    give(out, id, {
      provider: 'ffzap',
      id,
      title: FFZAP_STAFF[id] ?? 'FFZ:AP Supporter',
      urls: [`${base}/1`, `${base}/2`, `${base}/3`],
      ...(colored && color && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}),
    });
  }
  return out;
}

/** Chatsen's badges, most important first; anything else ranks after these. */
const CHATSEN_ORDER = ['developer', 'early_supporter', 'performance_artist', 'early_bird', 'relaxo', 'patreon_tier4', 'patreon_tier3s', 'patreon_tier3', 'patreon_tier2s', 'patreon_tier2', 'patreon_tier1s', 'patreon_tier1'];

export function readChatsen(raw: unknown): BadgeMap {
  const out: BadgeMap = new Map();
  if (!isObject(raw)) return out;
  const known = new Map<string, Badge>();
  for (const b of arr(raw.badges)) {
    if (!isObject(b)) continue;
    const name = str(b.name) ?? '';
    const image = str(b.image) ?? '';
    const id = slug(name);
    if (!id || !picture(image)) continue;
    known.set(name, { provider: 'chatsen', id, title: title(str(b.title)?.trim() || name), urls: [image, image, image] });
  }
  const rank = (n: string) => {
    const i = CHATSEN_ORDER.indexOf(n);
    return i < 0 ? CHATSEN_ORDER.length : i;
  };
  for (const u of arr(raw.users)) {
    if (!isObject(u)) continue;
    const id = str(u.id) ?? '';
    const worn = arr(u.badges).flatMap((w) => (isObject(w) && known.has(str(w.badgeName) ?? '') ? [str(w.badgeName)!] : []));
    const best = worn.sort((a, b) => rank(a) - rank(b))[0];
    if (best) give(out, id, known.get(best)!);
  }
  return out;
}

export function readDankchat(raw: unknown): BadgeMap {
  const out: BadgeMap = new Map();
  const taken = new Set<string>();
  for (const k of arr(raw)) {
    if (!isObject(k)) continue;
    const kind = str(k.type) ?? '';
    const url = str(k.url) ?? '';
    const t = title(kind);
    // The official app hides this one too.
    if (!t || kind === 'DankChat Top Supporter' || !picture(url)) continue;
    let id = slug(kind) || 'badge';
    if (taken.has(id)) id = `${id}-${taken.size}`;
    taken.add(id);
    const badge: Badge = { provider: 'dankchat', id, title: t, urls: [url, url, url] };
    for (const u of arr(k.users)) if (typeof u === 'string') give(out, u, badge);
  }
  return out;
}

function homiesUrls(b: Record<string, unknown>): [string, string, string] | null {
  const one = str(b.image1) ?? '';
  if (!picture(one)) return null;
  const two = picture(str(b.image2) ?? '') ? str(b.image2)! : one;
  const three = picture(str(b.image3) ?? '') ? str(b.image3)! : two;
  return [one, two, three];
}

/** The team's badges first (two lists), then the ones people made for themselves. */
export function readHomies(made: unknown, team: unknown, more: unknown): BadgeMap {
  const out: BadgeMap = new Map();
  for (const [tag, list] of [
    ['a', team],
    ['b', more],
  ] as const) {
    arr(isObject(list) ? list.badges : null).forEach((b, i) => {
      if (!isObject(b)) return;
      const t = title(str(b.tooltip) ?? '');
      const urls = homiesUrls(b);
      if (!t || !urls) return;
      const badge: Badge = { provider: 'homies', id: `${tag}${i}`, title: t, urls };
      // The second list ships with an empty id as a placeholder.
      for (const u of arr(b.users)) if (typeof u === 'string') give(out, u, badge);
    });
  }
  for (const b of arr(isObject(made) ? made.badges : null)) {
    if (!isObject(b)) continue;
    const user = str(b.userId) ?? '';
    const t = title(str(b.tooltip) ?? '');
    const urls = homiesUrls(b);
    if (!userId(user) || !t || !urls) continue;
    give(out, user, { provider: 'homies', id: `u${user}`, title: t, urls });
  }
  return out;
}

export const ffzapBadges = async (fetch: FetchJson) => readFfzap(await fetch(FFZAP_URL));
export const chatsenBadges = async (fetch: FetchJson) => readChatsen(await fetch(CHATSEN_URL));
export const dankchatBadges = async (fetch: FetchJson) => readDankchat(await fetch(DANKCHAT_URL));

export async function homiesBadges(fetch: FetchJson): Promise<BadgeMap> {
  const [made, team, more] = await Promise.allSettled([fetch(HOMIES_MADE_URL), fetch(HOMIES_TEAM_URL), fetch(HOMIES_TEAM_MORE_URL)]);
  if (made.status === 'rejected' && team.status === 'rejected' && more.status === 'rejected') throw made.reason;
  const v = (r: PromiseSettledResult<unknown>) => (r.status === 'fulfilled' ? r.value : null);
  return readHomies(v(made), v(team), v(more));
}
