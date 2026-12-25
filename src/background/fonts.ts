// Name font files for content scripts. The sites' CSP and CORS don't reach the background, so the
// file is read here (cdn.cyex.tv answers any origin; no host permission needed) and handed over as
// base64, since Chrome's messages carry JSON only. The browser's own cache keeps it for good.
import { fontUrl } from '../cosmetics/cyextv';
import { readCapped, toBase64 } from './preview';

export const FONT_MAX_BYTES = 200 * 1024;
const TIMEOUT_MS = 10_000;

/** The WOFF2 file at `raw` as base64, or null when it isn't one of cyex.tv's fonts or didn't come. */
export async function fetchFont(raw: unknown, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const url = fontUrl(raw);
  if (!url) return null;
  try {
    const res = await fetchImpl(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > FONT_MAX_BYTES) return null;
    const { bytes, cut } = await readCapped(res, FONT_MAX_BYTES);
    const woff2 = bytes.length > 4 && String.fromCharCode(...bytes.subarray(0, 4)) === 'wOF2';
    return cut || !woff2 ? null : toBase64(bytes);
  } catch {
    return null;
  }
}
