import { onLocalApi } from '../env';

// Each content script has an isolated instance. Provider sets are reloaded
// when the preference changes, including animated and static variants.
let mirror = false;
export function useSevenMirror(on: boolean) { mirror = on; }
export function sevenImage(url: string): string {
  return mirror ? url.replace(/^https:\/\/cdn\.7tv\.app\//, 'https://cdn.lilb.dev/') : url;
}

/** Where the providers serve emote pictures. A picture from anywhere else (a hand-made backup) is dropped. */
export const EMOTE_CDN_HOSTS = ['cdn.7tv.app', 'cdn.lilb.dev', 'cdn.betterttv.net', 'cdn.frankerfacez.com', 'cdn.cyex.tv'];

/** `url` as the browser reads it, when it is an https picture on a provider's CDN, else ''. Not the text as given: a space in it would start another picture in a `srcset`. */
export function cdnUrl(url: unknown): string {
  if (typeof url !== 'string' || url.length > 400) return '';
  try {
    const u = new URL(url);
    return onLocalApi(u) || (u.protocol === 'https:' && !u.username && !u.password && !u.port && EMOTE_CDN_HOSTS.includes(u.hostname)) ? u.href : '';
  } catch {
    return '';
  }
}

/** Where each badge list keeps its pictures: host and start of the path ("*." for any subdomain). */
const BADGE_PICTURES = {
  cyexdeck: ['*.cyex.app/'],
  bttv: ['cdn.betterttv.net/'],
  ffz: ['cdn.frankerfacez.com/'],
  chatsen: ['raw.githubusercontent.com/chatsen/'],
  dankchat: ['api.dank.chat/', 'flxrs.com/'],
  homies: ['cdn.chatterinohomies.com/', 'chatterinohomies.com/', 'itzalex.github.io/'],
  satorino: ['satorino.satos.cc/badges/'],
} as const;

/** `url` when it is a plain https picture where `list` keeps its own, else ''. */
export function badgePicture(list: keyof typeof BADGE_PICTURES, url: unknown): string {
  // Nothing that could break out of an attribute.
  if (typeof url !== 'string' || url.length > 2048 || /[\s"'<>\\`\u0000-\u001f\u007f]/.test(url)) return '';
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
    const at = u.hostname + u.pathname;
    return BADGE_PICTURES[list].some((p) => (p.startsWith('*.') ? `${u.hostname}/`.endsWith(p.slice(1)) : at.startsWith(p))) ? url : '';
  } catch {
    return '';
  }
}
