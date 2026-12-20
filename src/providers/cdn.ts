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

/** `url` when it is an https picture on a provider's CDN, else ''. */
export function cdnUrl(url: unknown): string {
  if (typeof url !== 'string' || url.length > 400) return '';
  try {
    const u = new URL(url);
    if (onLocalApi(u)) return url;
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && EMOTE_CDN_HOSTS.includes(u.hostname) ? url : '';
  } catch {
    return '';
  }
}
