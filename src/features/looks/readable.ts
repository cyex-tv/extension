// Name colours raised to WCAG 4.5:1 against the chat background (cyex deck's method: blend
// toward white on dark backgrounds, black on light ones, in 5 % steps).
import { firstOf } from '../../sites/index';
import type { Feature, FeatureContext } from '../types';

export type RGB = [number, number, number];

export function parseColor(input: string): RGB | null {
  const c = input.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((x) => x + x).join('') : hex[1]!;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function readable(color: RGB, bg: RGB, min = 4.5): RGB {
  const target = luminance(bg) <= 0.179 ? 255 : 0;
  for (let step = 0; step <= 100; step += 5) {
    const t = step / 100;
    const out = color.map((v) => Math.round(v + (target - v) * t)) as RGB;
    if (contrast(out, bg) >= min) return out;
  }
  return [target, target, target];
}

const rgbText = ([r, g, b]: RGB) => `rgb(${r}, ${g}, ${b})`;
const RECHECK_MS = 30_000;
/** A theme switch changes several attributes at once; one check after they settle. */
const THEME_MS = 100;
const FALLBACK: RGB = [0x18, 0x18, 0x1b];

/** The first opaque background from the chat list (or a replay's) up, or the dark fallback. */
function readBackground(ctx: FeatureContext, list = listOf(ctx)): RGB {
  const view = ctx.doc.defaultView;
  let el = list;
  while (el && view) {
    const bg = view.getComputedStyle(el).backgroundColor;
    const m = /^rgba?\(([^)]*)\)$/.exec(bg);
    const alpha = m ? (m[1]!.split(/[\s,/]+/).filter(Boolean)[3] ?? '1') : '0';
    if (m && Number(alpha) > 0.9) return parseColor(bg) ?? FALLBACK;
    el = el.parentElement;
  }
  return FALLBACK;
}

const listOf = (ctx: FeatureContext) => ctx.site.chatList(ctx.doc) ?? firstOf(ctx.doc, ctx.site.page?.replayList ?? []);

/** The background last read, and of which list: after a settings change the next start takes it over. */
let lastRead: { list: Element; bg: RGB } | null = null;

export function readableColors(): Feature {
  let ctx: FeatureContext | null = null;
  let bg = FALLBACK;
  let readAt = 0;
  let cache = new Map<string, string | null>();
  let observer: MutationObserver | null = null;
  let scheme: MediaQueryList | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** The colour to draw `own` in on the current background, or null to leave it. */
  const fix = (own: string): string | null => {
    let out = cache.get(own);
    if (out === undefined) {
      const rgb = parseColor(own);
      const fixed = rgb ? readable(rgb, bg) : null;
      out = fixed && fixed.join() !== rgb!.join() ? rgbText(fixed) : null;
      cache.set(own, out);
    }
    return out;
  };

  /** Re-reads the background; when it changed, colours the names on screen again from their own colours. */
  const recheck = () => {
    if (!ctx) return;
    readAt = ctx.now();
    const list = listOf(ctx);
    const next = readBackground(ctx, list);
    lastRead = list && { list, bg: next };
    if (next.join() === bg.join()) return;
    const old = cache;
    bg = next;
    cache = new Map();
    for (const line of ctx.site.messages(ctx.doc)) {
      const name = ctx.site.nameElement(line);
      if (!name || name.dataset.cyextvPaint) continue;
      const was = name.dataset.cyextvReadable;
      // The site may have recoloured the name since; its colour is then the name's own.
      const own = was !== undefined && name.style.color === old.get(was) ? was : name.style.color;
      if (!own) continue;
      const out = fix(own);
      if (out) name.dataset.cyextvReadable = own;
      else delete name.dataset.cyextvReadable;
      name.style.color = out ?? own;
    }
  };

  const themeChanged = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      recheck();
    }, THEME_MS);
  };

  const look = (message: Element) => {
    if (!ctx) return;
    const name = ctx.site.nameElement(message);
    if (!name || name.dataset.cyextvPaint) return;
    if (ctx.now() - readAt > RECHECK_MS) recheck();
    // Only an inline colour: reading the computed one per message would force layout.
    const own = name.style.color;
    if (!own) return;
    const out = fix(own);
    if (!out) return;
    name.dataset.cyextvReadable = own;
    name.style.color = out;
  };

  return {
    id: 'readableColors',
    providedBy: ['ffz', 'bttv'],
    enabled: (s) => s.chat.readableColors,
    start(c) {
      ctx = c;
      const list = listOf(c);
      // Reading it now, with every style on the page just changed, would hold the page up; a moment later it's free.
      if (list && lastRead?.list === list) {
        bg = lastRead.bg;
        themeChanged();
      } else bg = readBackground(c, list);
      lastRead = list && { list, bg };
      // No chat yet: the first line looks again.
      readAt = list ? c.now() : -Infinity;
      cache = new Map();
      const view = c.doc.defaultView;
      if (view) {
        observer = new view.MutationObserver(themeChanged);
        for (const el of [c.doc.documentElement, c.doc.body])
          if (el) observer.observe(el, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
      }
      scheme = view?.matchMedia?.('(prefers-color-scheme: light)');
      scheme?.addEventListener?.('change', themeChanged);
    },
    message: look,
    replay: look,
    stop() {
      observer?.disconnect();
      scheme?.removeEventListener?.('change', themeChanged);
      if (timer) clearTimeout(timer);
      observer = timer = null;
      scheme = undefined;
      ctx?.doc.querySelectorAll<HTMLElement>('[data-cyextv-readable]').forEach((e) => {
        // A paint took over the colour; leave it be.
        if (e.dataset.cyextvPaint) {
          delete e.dataset.cyextvReadable;
          return;
        }
        e.style.color = e.dataset.cyextvReadable ?? '';
        delete e.dataset.cyextvReadable;
      });
      ctx = null;
      cache = new Map();
    },
  };
}
