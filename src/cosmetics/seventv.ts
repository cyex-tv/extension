// 7TV badges and name paints, from 7TV's EventAPI. Subscribed per channel with
// `{ ctx: "channel", platform, id }`, 7TV sends `cosmetic.create` (a badge or paint's
// definition) and `entitlement.create` / `entitlement.delete` (who wears which) for the chatters
// it knows are there. Users are matched by their Twitch or Kick connection ID.
import { trimChatters } from './trim';
import { arr, https, isObject, num, str } from '../providers/types';
import type { Platform } from '../providers/types';
import { sevenImage } from '../providers/cdn';
import type { Badge } from './badges';

export type Paint = {
  id: string;
  name: string;
  /** CSS for the name: a background clipped to the text, and drop shadows. */
  backgroundImage: string;
  filter: string;
  /** A plain colour paint (no gradient, no picture). */
  color?: string;
};

/** 7TV packs colours as signed 32-bit RGBA. */
export function rgba(c: number): string {
  const v = c >>> 0;
  const r = (v >>> 24) & 255;
  const g = (v >>> 16) & 255;
  const b = (v >>> 8) & 255;
  const a = Math.round(((v & 255) / 255) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function layer(d: Record<string, unknown>): string | null {
  const fn = str(d.function);
  const stops = arr(d.stops)
    .filter(isObject)
    .map((s) => `${rgba(num(s.color) ?? 0)} ${Math.round((num(s.at) ?? 0) * 1000) / 10}%`)
    .join(', ');
  const repeat = d.repeat === true ? 'repeating-' : '';
  if (fn === 'LINEAR_GRADIENT' && stops) return `${repeat}linear-gradient(${num(d.angle) ?? 0}deg, ${stops})`;
  if (fn === 'RADIAL_GRADIENT' && stops) return `${repeat}radial-gradient(${str(d.shape) === 'ellipse' ? 'ellipse' : 'circle'}, ${stops})`;
  if (fn === 'URL') {
    const url = str(d.image_url);
    // Only 7TV's own CDN, over https.
    const safe = url ? https(url) : '';
    if (/^https:\/\/cdn\.7tv\.app\/[A-Za-z0-9/_.-]+$/.test(safe)) return `url("${sevenImage(safe)}")`;
  }
  return null;
}

/** A paint's definition as CSS, or null when it has nothing we can draw. */
export function paint(id: string, d: Record<string, unknown>): Paint | null {
  const layers = arr(d.gradients).filter(isObject).map(layer).filter((l): l is string => !!l);
  const own = layer(d);
  if (own) layers.unshift(own);
  const shadows = arr(d.shadows)
    .filter(isObject)
    .map((s) => `drop-shadow(${num(s.x_offset) ?? 0}px ${num(s.y_offset) ?? 0}px ${num(s.radius) ?? 0}px ${rgba(num(s.color) ?? 0)})`)
    .join(' ');
  const color = typeof d.color === 'number' ? rgba(d.color) : undefined;
  if (layers.length === 0 && !color) return null;
  // The text colour lies under every 7TV paint: a see-through or missing picture leaves the name readable.
  if (layers.length) layers.push('linear-gradient(currentColor, currentColor)');
  return { id, name: str(d.name) ?? 'Paint', backgroundImage: layers.join(', '), filter: shadows, ...(color ? { color } : {}) };
}

export function badge(id: string, d: Record<string, unknown>): Badge | null {
  if (!isObject(d.host)) return null;
  const base = str(d.host.url);
  if (!base || !/^https:\/\/cdn\.7tv\.app\/[A-Za-z0-9/_.-]+$/.test(https(base))) return null;
  const files = arr(d.host.files).filter(isObject);
  const pick = (n: string) => (files.some((f) => f.name === n) ? sevenImage(`${https(base)}/${n}`) : null);
  const one = pick('1x.webp');
  if (!one) return null;
  const two = pick('2x.webp') ?? one;
  return { provider: '7tv', id, title: str(d.tooltip) ?? str(d.name) ?? '7TV badge', urls: [one, two, pick('4x.webp') ?? two] };
}

/** Wearers remembered for each kind, at most (those on screen aside). 7TV says it once, so there is room for many. */
export const WEARERS_MAX = 20_000;

/** The 7TV cosmetics seen in one channel. */
export class SeventvCosmetics {
  private badges = new Map<string, Badge>();
  private paints = new Map<string, Paint>();
  private wearsBadge = new Map<string, string>();
  private wearsPaint = new Map<string, string>();

  constructor(private platform: Platform) {}

  /** Takes one dispatch's `d`; returns the platform user IDs whose look changed. */
  handle(d: unknown): string[] {
    if (!isObject(d) || !isObject(d.body) || !isObject(d.body.object)) return [];
    const o = d.body.object;
    if (d.type === 'cosmetic.create') {
      const id = str(o.id);
      const data = isObject(o.data) ? o.data : null;
      if (!id || !data) return [];
      if (o.kind === 'BADGE') {
        const b = badge(id, data);
        if (b) this.badges.set(id, b);
      } else if (o.kind === 'PAINT') {
        const p = paint(id, data);
        if (p) this.paints.set(id, p);
      }
      // A definition can arrive after the entitlement that names it.
      return [...this.wearersOf(id)];
    }
    if (d.type === 'entitlement.create' || d.type === 'entitlement.delete') {
      const ref = str(o.ref_id);
      const kind = o.kind;
      if (!ref || (kind !== 'BADGE' && kind !== 'PAINT') || !isObject(o.user)) return [];
      const target = kind === 'BADGE' ? this.wearsBadge : this.wearsPaint;
      const ids = arr(o.user.connections)
        .filter(isObject)
        .filter((c) => str(c.platform)?.toLowerCase() === this.platform)
        .flatMap((c) => str(c.id) ?? []);
      for (const uid of ids) {
        if (d.type === 'entitlement.create') {
          // The latest goes last (see `trim`).
          target.delete(uid);
          target.set(uid, ref);
        }
        else if (target.get(uid) === ref) target.delete(uid);
      }
      return ids;
    }
    return [];
  }

  private *wearersOf(id: string) {
    for (const [uid, ref] of this.wearsBadge) if (ref === id) yield uid;
    for (const [uid, ref] of this.wearsPaint) if (ref === id) yield uid;
  }

  /** Forgets the wearers 7TV told of longest ago past WEARERS_MAX, never those in `keep`. */
  trim(keep: () => ReadonlySet<string>): string[] {
    return trimChatters([this.wearsBadge, this.wearsPaint], WEARERS_MAX, keep);
  }

  /** Fill gaps in a cold session without replacing an active live entitlement. */
  seed(uid: string, p: Paint | null, b: Badge | null) {
    let changed = false;
    if (p && !this.wearsPaint.has(uid)) {
      this.paints.set(p.id, p);
      this.wearsPaint.set(uid, p.id);
      changed = true;
    }
    if (b && !this.wearsBadge.has(uid)) {
      this.badges.set(b.id, b);
      this.wearsBadge.set(uid, b.id);
      changed = true;
    }
    return changed;
  }

  badgeOf(uid: string): Badge | undefined {
    const id = this.wearsBadge.get(uid);
    return id ? this.badges.get(id) : undefined;
  }

  paintOf(uid: string): Paint | undefined {
    const id = this.wearsPaint.get(uid);
    return id ? this.paints.get(id) : undefined;
  }
}
