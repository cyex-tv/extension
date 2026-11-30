// Similar messages (cyex deck's R9K-style filter): a message very like one of the last few seen
// (`depth`) within `maxAge` seconds is dimmed, or hidden. Alike means: after the repeats
// feature's cleaning (case, invisible characters, accents, punctuation), the edit distance is at
// most (100 - threshold) percent of the longer text. "Same user only" compares a chatter with
// themself. Never your own lines, highlighted ones, deleted ones or the backlog at load. Only an
// attribute and CSS: the site's line stays in place.
import { compareText } from '../looks/repeats';
import { ownNames } from '../highlights/match';
import type { Feature, FeatureContext } from '../types';

const ATTR = 'data-cyextv-similar';
const STYLE_ID = 'cyextv-similar';
const CSS = `[${ATTR}="dim"]{opacity:.4}[${ATTR}="hide"]{display:none!important}`;
/** Longer texts are compared by their start: the cost stays small. */
export const SIMILAR_TEXT_MAX = 200;
/** Recent messages kept, at most (depth is at most 20). */
const KEEP = 40;

/** Levenshtein distance, giving up (returning `limit + 1`) once it can't stay within `limit`. */
export function distance(a: string, b: string, limit = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let cur = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (cur[j]! < best) best = cur[j]!;
    }
    if (best > limit) return limit + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]!;
}

/** How alike two cleaned texts are, in percent (100: the same). */
export function similarity(a: string, b: string): number {
  const x = a.slice(0, SIMILAR_TEXT_MAX);
  const y = b.slice(0, SIMILAR_TEXT_MAX);
  const longest = Math.max(x.length, y.length);
  if (!longest) return 100;
  return Math.round((1 - distance(x, y) / longest) * 100);
}

/** Whether two cleaned texts are at least `threshold` percent alike (cheaply: stops early). */
export function alike(a: string, b: string, threshold: number): boolean {
  const x = a.slice(0, SIMILAR_TEXT_MAX);
  const y = b.slice(0, SIMILAR_TEXT_MAX);
  const longest = Math.max(x.length, y.length);
  if (!longest) return false;
  const limit = Math.floor((longest * (100 - threshold)) / 100);
  return distance(x, y, limit) <= limit;
}

type Seen = { who: string; text: string; at: number };

export function similarMessages(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let mine = new Set<string>();
  let recent: Seen[] = [];

  return {
    id: 'similar',
    enabled: (s) => s.similar.mode !== 'off',
    start(c) {
      ctx = c;
      recent = [];
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    // After the highlights, so a highlighted line is known.
    message(message, info) {
      if (!ctx || info.at === 0) return;
      const who = info.login ?? info.sender;
      if (!who || (info.login && mine.has(info.login))) return;
      const text = compareText(info.text);
      if (text.length < 3) return;
      const s = ctx.settings.similar;
      const now = ctx.now();
      const since = now - s.maxAge * 1000;
      recent = recent.filter((r) => r.at >= since);
      const skip = message.hasAttribute('data-cyextv-hl') || message.hasAttribute('data-cyextv-hidden') || !!ctx.site.deletedNotice(message);
      if (!skip) {
        const pool = (s.sameUser ? recent.filter((r) => r.who === who) : recent).slice(-s.depth);
        if (pool.some((r) => alike(r.text, text, s.threshold))) message.setAttribute(ATTR, s.mode);
      }
      recent.push({ who, text, at: now });
      if (recent.length > KEEP) recent.shift();
    },
    stop() {
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((m) => m.removeAttribute(ATTR));
      style?.remove();
      style = null;
      recent = [];
      ctx = null;
    },
  };
}
