// Offline screens, the parts without a page: reading the lookup's answer and picking a file.
import { API_ORIGIN, MEDIA_ORIGIN, onLocalApi } from '../../env';

export type ScreenFile = { height: number; url: string };
export type OfflineScreen = { id: string; animated: boolean; width: number; height: number; flashing: boolean; poster: string | null; files: ScreenFile[] };

export const screenUrl = (channelId: string) => `${API_ORIGIN}/v1/offline-screens/twitch/${channelId}`;

/** A file on our media host (or the local API of a local beta build), else null. */
function mediaUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    if (onLocalApi(u)) return u.href;
    return u.origin === MEDIA_ORIGIN && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

const size = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10_000;

/** The answer of `/v1/offline-screens/...`; null for no screen and for anything that isn't one. */
export function parseScreen(raw: unknown): OfflineScreen | null {
  const s = (raw as { screen?: Record<string, unknown> | null } | null)?.screen;
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !size(s.width) || !size(s.height)) return null;
  const files = (Array.isArray(s.files) ? (s.files as Record<string, unknown>[]) : []).flatMap((f) => {
    const url = mediaUrl(f?.url);
    return url && size(f.height) ? [{ height: f.height, url }] : [];
  });
  const poster = mediaUrl(s.poster_url);
  if (!poster && !files.length) return null;
  // Anything but a clear "no" counts as flashing.
  return { id: s.id, animated: s.animated === true && files.length > 0, width: s.width, height: s.height, flashing: s.flashing !== false, poster, files: files.sort((a, b) => a.height - b.height) };
}

/** 4K is only worth it on a player wider than this, in real pixels. */
export const WIDE_PLAYER = 2200;

/** The size of a file: the picture fitted inside its tier, never enlarged (ADR 0093). */
export function fileSize(screen: OfflineScreen, tier: number): { width: number; height: number } {
  const scale = Math.min(1, (tier * 16) / 9 / screen.width, tier / screen.height);
  return { width: Math.round(screen.width * scale), height: Math.round(screen.height * scale) };
}

/**
 * The smallest file that covers the picture as drawn, 1080 at most; the larger one only when the
 * player is wider than WIDE_PLAYER, 1080 doesn't cover it, and `smooth` says it plays well.
 */
export async function pickFile(screen: OfflineScreen, box: { width: number; height: number }, dpr: number, smooth: (f: ScreenFile) => Promise<boolean>): Promise<ScreenFile | null> {
  const drawn = Math.min(box.width, (box.height * screen.width) / screen.height) * dpr;
  const usual = screen.files.filter((f) => f.height <= 1080);
  const covers = usual.find((f) => fileSize(screen, f.height).width >= drawn - 2);
  if (covers) return covers;
  const large = box.width * dpr > WIDE_PLAYER ? screen.files.find((f) => f.height > 1080) : undefined;
  if (large && (await smooth(large))) return large;
  return usual[usual.length - 1] ?? null;
}

/** Whether the browser says it plays this file smoothly; false when it can't tell. */
export async function playsSmoothly(nav: Navigator | undefined, screen: OfflineScreen, file: ScreenFile): Promise<boolean> {
  try {
    const { width, height } = fileSize(screen, file.height);
    const info = await nav?.mediaCapabilities?.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="avc1.640033"', width, height, bitrate: 16_000_000, framerate: 30 } });
    return !!info && info.supported && info.smooth;
  } catch {
    return false;
  }
}
