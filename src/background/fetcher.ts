// The background's fetch for content scripts. Content scripts can't call other origins
// themselves (they share the page's CORS), so they ask here. Only the providers' API hosts are
// allowed, only over https. Answers are kept for a while and revalidated with `If-None-Match`,
// so a busy chat doesn't hit the APIs again for every channel switch.
import { API_HOSTS } from '../providers';
import { API_ORIGIN, onLocalApi } from '../env';
import { HISTORY_ORIGIN, LOGS_ORIGIN, TRANSLATE_ORIGIN } from '../permissions';
import { readCapped } from './preview';
import { SATORINO_ORIGIN, CHATSEN_ORIGIN, DANKCHAT_ORIGIN, FFZAP_ORIGIN, HOMIES_ORIGIN, HOMIES_TEAM_ORIGIN, IVR_ORIGIN, ROLES_ORIGIN } from '../permissions';

/**
 * `fresh`: ask the API again now (revalidating with the ETag) instead of using a fresh-enough answer.
 * `stale`: ask nothing now, but what is kept for the address is out of date from here on.
 */
export type Request = { url: string; method?: 'GET' | 'POST'; body?: unknown; fresh?: boolean; stale?: boolean };
export type Answer = { ok: true; data: unknown } | { ok: false; status: number; error: string };

type Cached = { at: number; etag: string | null; data: unknown };

/** How long an answer is used without asking again. */
export const FRESH_MS = 5 * 60_000;
const MAX_ENTRIES = 500;
const MISSING_CHANNEL_MS = 30_000;
/** A provider that hasn't answered (headers and body) by then counts as down, so chat never waits on it. */
export const FETCH_TIMEOUT_MS = 5000;

/** The most one answer may hold, unpacked. The largest lists in use are a few MB (a full 7TV set, the Homies badges). */
export const ANSWER_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Hosts reached only once the user switched their feature on (optional host permissions), each
 * on the paths the features use: chat history, logs.cyex.app (history gap fill and the user
 * card's earlier messages under /channel/, earlier names under /namehistory/), translation.
 */
const OPTIONAL: { host: string; path: string; origin: string }[] = [
  { host: 'recent-messages.zneix.eu', path: '/api/v2/recent-messages/', origin: HISTORY_ORIGIN },
  { host: 'logs.cyex.app', path: '/channel/', origin: LOGS_ORIGIN },
  { host: 'logs.cyex.app', path: '/namehistory/', origin: LOGS_ORIGIN },
  { host: 'translate.googleapis.com', path: '/translate_a/single', origin: TRANSLATE_ORIGIN },
  // Deck tools: the user card's lookups (api.ivr.fi user and sub age, roles.tv) and the extra
  // badge sets' lists, each on exactly the paths cyex deck reads.
  { host: 'api.ivr.fi', path: '/v2/twitch/user', origin: IVR_ORIGIN },
  { host: 'api.ivr.fi', path: '/v2/twitch/subage/', origin: IVR_ORIGIN },
  { host: 'roles.tv', path: '/api/user/id/', origin: ROLES_ORIGIN },
  { host: 'roles.tv', path: '/api/stats/user/', origin: ROLES_ORIGIN },
  { host: 'api.ffzap.com', path: '/v1/supporters', origin: FFZAP_ORIGIN },
  { host: 'raw.githubusercontent.com', path: '/chatsen/resources/master/assets/data.json', origin: CHATSEN_ORIGIN },
  { host: 'satorino.satos.cc', path: '/api/badges/v2', origin: SATORINO_ORIGIN },
  { host: 'flxrs.com', path: '/api/badges', origin: DANKCHAT_ORIGIN },
  { host: 'chatterinohomies.com', path: '/api/badges/list', origin: HOMIES_ORIGIN },
  { host: 'itzalex.github.io', path: '/badges', origin: HOMIES_TEAM_ORIGIN },
];

/** The optional permission an address needs, or null when it needs none (or isn't allowed at all). */
export function optionalOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return OPTIONAL.find((o) => o.host === url.hostname && url.pathname.startsWith(o.path))?.origin ?? null;
  } catch {
    return null;
  }
}

export function allowed(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (onLocalApi(url)) return true;
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    // cyex.app: its public badge API, and (switched on by the user) chat history from logs.cyex.app.
    if (url.hostname === 'api.cyex.app') return url.pathname.startsWith('/badges/v1/');
    if (optionalOrigin(raw)) return true;
    return API_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** Whether an answer that was redirected still comes from the host asked, or from one that is always allowed. */
function stayed(asked: string, final: string): boolean {
  if (!final || new URL(final).origin === new URL(asked).origin) return true;
  return allowed(final) && !optionalOrigin(final);
}

/**
 * `granted`: whether the user granted an optional host (see src/permissions.ts); without it those
 * hosts are refused (`no_permission`) before anything is sent.
 */
export function createFetcher(fetchImpl: typeof fetch = fetch, now: () => number = Date.now, timeoutMs = FETCH_TIMEOUT_MS, granted?: (origin: string) => Promise<boolean>) {
  const cache = new Map<string, Cached>();
  const pending = new Map<string, Promise<Answer>>();
  function remember(key: string, data: unknown, etag: string | null) {
    cache.delete(key);
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: now(), etag, data });
  }

  return async function handle(req: Request): Promise<Answer> {
    if (!allowed(req.url)) return { ok: false, status: 0, error: 'not_allowed' };
    const optional = optionalOrigin(req.url);
    if (optional && !(granted && (await granted(optional).catch(() => false)))) return { ok: false, status: 0, error: 'no_permission' };
    if (req.method === 'POST') return read(req, undefined, () => false);
    const key = req.url;
    if (req.stale) {
      // The answer is kept (it stands in if the next read fails), and one under way is older news.
      const kept = cache.get(key);
      if (kept) kept.at = -Infinity;
      pending.delete(key);
      return { ok: true, data: null };
    }
    // A live event can invalidate a read that hasn't finished yet. Let that refresh
    // supersede it, and only let the most recent request update the shared cache.
    const active = pending.get(key);
    if (active && !req.fresh) return active;
    const hit = cache.get(key);
    if (hit && !req.fresh && now() - hit.at < (hit.data === null ? MISSING_CHANNEL_MS : FRESH_MS)) return { ok: true, data: hit.data };
    const current = (): boolean => pending.get(key) === request;
    const request = read(req, hit?.data === null ? undefined : hit, current);
    pending.set(key, request);
    try {
      return await request;
    } finally {
      if (current()) pending.delete(key);
    }
  };

  /** What stands in for an answer that didn't come: the one we have, unless something newer was asked for (then the caller has to know, and ask again). */
  function instead(req: Request, hit: Cached | undefined, status: number, error: string): Answer {
    if (hit && !req.fresh) return { ok: true, data: hit.data };
    // Whoever asks next asks the API, not the cache.
    if (hit) hit.at = -Infinity;
    return { ok: false, status, error };
  }

  async function read(req: Request, hit: Cached | undefined, current: () => boolean): Promise<Answer> {
    const method = req.method ?? 'GET';
    const key = req.url;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (hit?.etag) headers['if-none-match'] = hit.etag;
    if (method === 'POST') headers['content-type'] = 'application/json';
    // One deadline for the answer and its body: a server that sends headers and then stalls is cut too.
    const signal = AbortSignal.timeout(timeoutMs);
    const late = () => signal.aborted;
    let res: Response;
    try {
      res = await fetchImpl(req.url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(req.body ?? null) : undefined,
        credentials: 'omit',
        // A read that is to be new isn't answered by the browser's own cache either.
        ...(req.fresh && !hit?.etag ? { cache: 'no-cache' as const } : {}),
        signal,
      });
    } catch {
      return instead(req, hit, 0, late() ? 'timeout' : 'offline');
    }
    const drop = () => void res.body?.cancel().catch(() => {});
    if (!stayed(req.url, res.url)) {
      drop();
      return instead(req, hit, 0, 'not_allowed');
    }
    if (res.status === 304 && hit) {
      if (current()) hit.at = now();
      return { ok: true, data: hit.data };
    }
    if (res.status === 404) {
      if (current()) {
        // One channel read feeds the active set, personal permission and modifiers.
        // An offline channel without a screen isn't asked about again right away.
        if (key.startsWith(`${API_ORIGIN}/v1/channels/`) || key.startsWith(`${API_ORIGIN}/v1/offline-screens/`)) remember(key, null, null);
        else cache.delete(key);
      }
      return { ok: true, data: null };
    }
    if (!res.ok) return instead(req, hit, res.status, 'http');
    if (res.status === 204) return { ok: true, data: null };
    if (Number(res.headers.get('content-length') ?? 0) > ANSWER_MAX_BYTES) {
      drop();
      return instead(req, hit, res.status, 'too_large');
    }
    let data: unknown;
    try {
      const { bytes, cut } = await readCapped(res, ANSWER_MAX_BYTES);
      if (cut) return instead(req, hit, res.status, 'too_large');
      data = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return instead(req, hit, res.status, late() ? 'timeout' : 'bad_json');
    }
    if (current()) remember(key, data, res.headers.get('etag'));
    return { ok: true, data };
  }
}
