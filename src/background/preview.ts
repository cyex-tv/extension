// Link previews, asked of a link resolver in the background, as cyex deck does it. The link's own
// site is never fetched by the extension: with "Link previews from" on cyex, links on the trusted
// list ask embed.cyex.app first and every other link (or a trusted one cyex has no card for) asks
// Chatterino's public resolver; on Chatterino, Chatterino's alone. Pictures come only through the
// resolver's own picture proxy, and reach the page as a data: URL. 4 seconds, no cookies, no
// referrer, 256 KB per answer and 1 MB per picture; answers kept in memory for 10 minutes.
import { ANSWER_MAX, CHATTERINO_RESOLVER, CYEX_RESOLVER, type Card, type Piece, isResolverPicture, parseChatterino, parseCyexCard } from '../features/links/parse';
import { type LinkKind, linkKind, safeUrl, shownHost, trusted } from '../features/links/url';
import type { Resolver } from '../settings';

export type Preview = {
  ok: true;
  /** Where the link ends up, as the resolver says (else the link itself). */
  url: string;
  host: string;
  /** The host the link was written with, when it differs from `host` (a shortener, a redirect). */
  via: string;
  kind: LinkKind;
  site: string;
  title: string;
  lines: Piece[][];
  /** A `data:image/...` URL, or empty. */
  image: string;
  nsfw: boolean;
  /** Which resolver answered. */
  from: Resolver;
};
export type PreviewAnswer = Preview | { ok: false; error: string };

export const PREVIEW_TIMEOUT_MS = 4000;
export const IMAGE_MAX = 1024 * 1024;
export const PREVIEW_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;
const IMAGE_TYPES = /^image\/(?:png|jpeg|gif|webp|avif)$/;

type Deps = {
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /** Whether the user granted the hosts this resolver needs. */
  granted?: (resolver: Resolver) => Promise<boolean>;
};

/** Reads at most `max` bytes of the body; `cut` says whether there was more. */
export async function readCapped(res: Response, max: number): Promise<{ bytes: Uint8Array; cut: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer());
    return { bytes: all.slice(0, max), cut: all.length > max };
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  let cut = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    if (size + value.length > max) {
      cut = true;
      void reader.cancel().catch(() => {});
      break;
    }
    parts.push(value);
    size += value.length;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { bytes, cut };
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const mime = (res: Response) => (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();

/** The resolver address asked for a link. */
export function resolverUrl(resolver: 'cyex' | 'chatterino', link: string): string {
  return resolver === 'cyex' ? `${CYEX_RESOLVER}/v1/card?url=${encodeURIComponent(link)}` : `${CHATTERINO_RESOLVER}/${encodeURIComponent(link)}`;
}

/** Which resolvers a link asks, in order. */
export function resolversFor(choice: Resolver, url: URL): ('cyex' | 'chatterino')[] {
  return choice === 'cyex' && trusted(url) ? ['cyex', 'chatterino'] : ['chatterino'];
}

export function createPreviewer(deps: Deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? PREVIEW_TIMEOUT_MS;
  const cache = new Map<string, { at: number; answer: PreviewAnswer }>();

  const get = (href: string, accept: string, signal: AbortSignal) => fetchImpl(href, { headers: { accept }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal });

  /** JSON from a resolver; `missing` for its "nothing to show" (404), null when it failed. */
  async function ask(href: string, signal: AbortSignal): Promise<unknown | 'missing' | null> {
    try {
      const res = await get(href, 'application/json', signal);
      if (res.status === 404) return 'missing';
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > ANSWER_MAX) return null;
      const { bytes, cut } = await readCapped(res, ANSWER_MAX);
      return cut ? null : JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  /** The resolver's picture as a data: URL, or empty. */
  async function picture(href: string, signal: AbortSignal): Promise<string> {
    if (!isResolverPicture(href)) return '';
    try {
      const res = await get(href, 'image/avif,image/webp,image/png,image/jpeg,image/gif', signal);
      const type = mime(res);
      if (!res.ok || !IMAGE_TYPES.test(type) || Number(res.headers.get('content-length') ?? 0) > IMAGE_MAX) return '';
      const { bytes, cut } = await readCapped(res, IMAGE_MAX);
      return cut || !bytes.length ? '' : `data:${type};base64,${toBase64(bytes)}`;
    } catch {
      return '';
    }
  }

  async function load(link: URL, choice: Resolver): Promise<PreviewAnswer> {
    const signal = AbortSignal.timeout(timeoutMs);
    let card: Card | null = null;
    let from: 'cyex' | 'chatterino' = 'chatterino';
    for (const r of resolversFor(choice, link)) {
      const data = await ask(resolverUrl(r, link.href), signal);
      // cyex's "nothing to show" is final; anything else it can't answer goes to Chatterino's.
      if (data === 'missing') {
        if (r === 'cyex') return { ok: false, error: 'empty' };
        continue;
      }
      card = data === null ? null : r === 'cyex' ? parseCyexCard(data) : parseChatterino(data);
      if (card) {
        from = r;
        break;
      }
    }
    if (!card) return { ok: false, error: signal.aborted ? 'timeout' : 'empty' };
    const landed = (card.finalUrl && safeUrl(card.finalUrl)) || link;
    const host = shownHost(landed);
    const written = shownHost(link);
    const image = card.picture ? await picture(card.picture, signal) : '';
    return { ok: true, url: landed.href, host, via: written !== host ? written : '', kind: linkKind(landed), site: card.site, title: card.title, lines: card.lines, image, nsfw: card.nsfw, from };
  }

  return async function preview(raw: unknown, choice: Resolver): Promise<PreviewAnswer> {
    if (typeof raw !== 'string') return { ok: false, error: 'not_allowed' };
    const url = safeUrl(raw);
    if (!url) return { ok: false, error: 'not_allowed' };
    url.hash = '';
    const key = `${choice} ${url.href}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < PREVIEW_TTL_MS) return hit.answer;
    if (deps.granted && !(await deps.granted(choice))) return { ok: false, error: 'no_permission' };
    const answer = await load(url, choice);
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: now(), answer });
    return answer;
  };
}
