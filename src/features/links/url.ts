// Which links a preview may fetch. Only http(s) on the public web: no other schemes (javascript:,
// data:, file:, blob:), no names or passwords in the address, no local or private addresses (the
// preview runs in the background with the extension's rights, so it must not become a way to
// reach the user's router or a service on their machine), and only the usual ports.

/** Hosts that only forward to another address; the card says where the link really goes. */
export const SHORTENERS = [
  'bit.ly',
  'bitly.com',
  't.co',
  'tinyurl.com',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  't.ly',
  'tiny.cc',
  'rb.gy',
  'lnkd.in',
  'trib.al',
  'dlvr.it',
  's.id',
  'v.gd',
  'amzn.to',
] as const;

const PORTS = new Set(['', '80', '443', '8080', '8443']);
/** Names that only mean something inside a network. */
const LOCAL_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa|test|invalid|example|onion)$/i;

/** Four numbers from a dotted IPv4 address, or null. `URL` has already turned 0x7f.1 and 2130706433 into dotted form. */
function ipv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** Private, loopback, link-local, carrier-grade NAT, multicast and reserved IPv4 ranges. */
export function privateIpv4(p: readonly number[]): boolean {
  const [a = 0, b = 0] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Any IPv6 address literal is refused: public sites are reached by name, and v6 has too many local forms. */
const ipv6 = (host: string) => host.startsWith('[');

/** Why a link may not be fetched, or null when it may. */
export function refusal(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'not a link';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'not http(s)';
  if (url.username || url.password) return 'has a name or password';
  if (!PORTS.has(url.port)) return 'unusual port';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || ipv6(host)) return 'local address';
  const v4 = ipv4(host);
  if (v4) return privateIpv4(v4) ? 'local address' : null;
  if (!host.includes('.') || LOCAL_NAME.test(host)) return 'local address';
  if (raw.length > 2048) return 'too long';
  return null;
}

/** The link as a URL when a preview may fetch it. */
export function safeUrl(raw: string): URL | null {
  return refusal(raw) === null ? new URL(raw) : null;
}

/** The host to show: as the browser reads it (IDN look-alikes stay in their xn-- form), without "www.". */
export function shownHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, '');
}

export const isShortener = (host: string) => (SHORTENERS as readonly string[]).includes(host.toLowerCase().replace(/^www\./, ''));

export type LinkKind = 'page' | 'image' | 'youtube' | 'clip' | 'vod' | 'channel';

const TWITCH_RESERVED = new Set(['directory', 'search', 'settings', 'subscriptions', 'inventory', 'wallet', 'drops', 'videos', 'browse', 'p', 'downloads', 'jobs', 'turbo', 'prime', 'store']);

/** What a link points at, read from its address alone. */
export function linkKind(url: URL): LinkKind {
  const host = shownHost(url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || ((host === 'youtube.com' || host === 'm.youtube.com') && (url.pathname === '/watch' || parts[0] === 'shorts' || parts[0] === 'live'))) return 'youtube';
  if (host === 'clips.twitch.tv' && parts.length === 1) return 'clip';
  if (host === 'twitch.tv' || host === 'm.twitch.tv') {
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] ?? '')) return 'vod';
    if (parts[1] === 'clip' && parts[2]) return 'clip';
    if (parts.length === 1 && /^[a-z0-9_]{2,25}$/i.test(parts[0]!) && !TWITCH_RESERVED.has(parts[0]!.toLowerCase())) return 'channel';
  }
  if (/\.(?:png|jpe?g|gif|webp|avif)$/i.test(url.pathname)) return 'image';
  return 'page';
}

/**
 * Sites cyex's own resolver answers for (cyex deck's list): with "Link previews from" on cyex,
 * links here ask embed.cyex.app first; every other link, and these when it has no card, ask
 * Chatterino's. Each covers its subdomains, whole labels only.
 */
export const TRUSTED_HOSTS = [
  '7tv.app',
  'cdn.betterttv.net',
  'cdn.discordapp.com',
  'cdn.frankerfacez.com',
  'femboy.beauty',
  'files.catbox.moe',
  'gachi.gay',
  'giphy.com',
  'gyazo.com',
  'i.cyex.app',
  'i.nuuls.com',
  'i.supa.codes',
  'imgur.com',
  'instagram.com',
  'kappa.lol',
  'kick.com',
  'litter.catbox.moe',
  'media.discordapp.net',
  'medal.tv',
  'open.spotify.com',
  'outplayed.tv',
  'redd.it',
  'reddit.com',
  'soundcloud.com',
  'streamable.com',
  'tenor.com',
  'twitch.tv',
  'twitter.com',
  'uguu.se',
  'x.com',
  'youtu.be',
  'youtube.com',
] as const;

/** `host` is a listed domain or a subdomain of one (`x.com.evil.io` and `evil-x.com` are not `x.com`). */
export function trustedHost(host: string): boolean {
  const h = host.toLowerCase();
  return TRUSTED_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
}

/** An https link on a trusted host, with no sign-in part or port. */
export function trusted(url: URL): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && trustedHost(url.hostname);
}
