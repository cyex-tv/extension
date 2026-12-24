// Similar messages (cyex deck's R9K-style filter): a message very like one of the last few seen
// (`depth`) within `maxAge` seconds is dimmed, or hidden. Alike means: after the repeats
// feature's cleaning (case, invisible characters, accents, punctuation), the edit distance is at
// most (100 - threshold) percent of the longer text. "Same user only" compares a chatter with
// themself. Never highlighted lines, deleted ones or the backlog at load; your own only with "Check
// your own messages". Only an attribute and CSS: the site's line stays in place.
//
// Ctrl+H (the shortcuts feature) flips it for the tab: hidden ones show, or with it off, near
// copies hide. So it also runs while off when shortcuts are on, marking lines without a look.
import { compareText } from '../looks/repeats';
import { ById } from '../by-id';
import { Handover } from '../handover';
import { ownNames } from '../highlights/match';
import type { Feature, FeatureContext } from '../types';

const ATTR = 'data-cyextv-similar';
const STYLE_ID = 'cyextv-similar';
/** On <html> while Ctrl+H flipped the setting for this tab. */
export const SIMILAR_FLIP = 'data-cyextv-similar-flip';
/** The rules for a mode: as set, unless flipped (off shows near copies hidden only while flipped). */
export function similarCss(mode: 'off' | 'dim' | 'hide'): string {
  const look = `[${ATTR}="dim"]{opacity:.4}[${ATTR}="hide"]{display:none!important}`;
  return mode === 'off' ? `html[${SIMILAR_FLIP}] ${look.replace('}[', `}html[${SIMILAR_FLIP}] [`)}` : `html:not([${SIMILAR_FLIP}]) ${look.replace('}[', `}html:not([${SIMILAR_FLIP}]) [`)}`;
}
/** Flips near-duplicate hiding for this tab (Ctrl+H); true when it is now flipped. */
export function flipSimilar(doc: Document): boolean {
  const html = doc.documentElement;
  html.toggleAttribute(SIMILAR_FLIP);
  return html.hasAttribute(SIMILAR_FLIP);
}
/** Longer texts are compared by their start: the cost stays small. */
export const SIMILAR_TEXT_MAX = 200;
/** Recent messages kept, at most (depth is at most 20, and "same chatter only" picks from these). */
const KEEP = 200;

/** The two rows of the table, used again each time. */
const rows: [number[], number[]] = [[], []];

/** Levenshtein distance, giving up (returning `limit + 1`) once it can't stay within `limit`. */
export function distance(a: string, b: string, limit = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let [prev, cur] = rows;
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    // Only what can still end within `limit`: further from the diagonal is already past it.
    const from = Math.max(1, i - limit);
    const to = Math.min(b.length, i + limit);
    cur[from - 1] = from === 1 ? i : limit + 1;
    let best = cur[from - 1]!;
    for (let j = from; j <= to; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (cur[j]! < best) best = cur[j]!;
    }
    if (best > limit) return limit + 1;
    if (to < b.length) cur[to + 1] = limit + 1;
    [prev, cur] = [cur, prev];
  }
  return Math.min(prev[b.length]!, limit + 1);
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

type Seen = { who: string; text: string; at: number; id?: string };

/** What was judged by message ID, and by which settings: a row made anew (Kick) comes with no time to judge it by. */
const handover = new Handover<{ by: string; verdicts: ById<boolean>; recent: Seen[] }>();
const VERDICTS_MAX = 2000;

export function similarMessages(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let mine = new Set<string>();
  let recent: Seen[] = [];
  let verdicts = new ById<boolean>(VERDICTS_MAX);
  let by = '';

  return {
    id: 'similar',
    enabled: (s) => s.similar.mode !== 'off' || s.chat.shortcuts,
    start(c) {
      ctx = c;
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      const { mode: _, ...rules } = c.settings.similar;
      by = JSON.stringify([rules, [...mine]]);
      const left = handover.take();
      const same = left?.by === by ? left : null;
      verdicts = same?.verdicts ?? new ById(VERDICTS_MAX);
      recent = same?.recent ?? [];
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = similarCss(c.settings.similar.mode);
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    // After the highlights, so a highlighted line is known.
    message(message, info) {
      if (!ctx) return;
      const s = ctx.settings.similar;
      const mark = () => message.setAttribute(ATTR, s.mode === 'off' ? 'hide' : s.mode);
      const known = verdicts.get(info.id);
      if (known !== undefined) {
        if (known && !message.hasAttribute('data-cyextv-hl')) mark();
        return;
      }
      if (info.at === 0) return;
      const who = info.login ?? info.sender;
      if (!who || (info.login && mine.has(info.login) && !ctx.settings.similar.own)) return;
      const text = compareText(info.text);
      if (text.length < 3) return;
      // When the line came, not now: a settings change brings every line through again at once.
      const since = info.at - s.maxAge * 1000;
      recent = recent.filter((r) => r.at >= since);
      const skip = message.hasAttribute('data-cyextv-hl') || message.hasAttribute('data-cyextv-hidden') || !!ctx.site.deletedNotice(message);
      // Judged again (its highlight went): by what came before it, not by itself or its copies.
      const own = info.id ? recent.findIndex((r) => r.id === info.id) : -1;
      if (!skip) {
        const before = own < 0 ? recent : recent.slice(0, own);
        const pool = (s.sameUser ? before.filter((r) => r.who === who) : before).slice(-s.depth);
        // While off, a near copy is marked to hide only once Ctrl+H flips it on.
        const copy = pool.some((r) => alike(r.text, text, s.threshold));
        if (copy) mark();
        verdicts.set(info.id, copy);
      }
      if (own < 0) recent.push({ who, text, at: info.at, ...(info.id ? { id: info.id } : {}) });
      if (recent.length > KEEP) recent.shift();
    },
    stop() {
      // Lines without an ID all come through again, and would be copies of themselves.
      if (ctx) handover.leave({ by, verdicts, recent: recent.filter((r) => r.id) });
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((m) => m.removeAttribute(ATTR));
      style?.remove();
      style = null;
      recent = [];
      ctx = null;
    },
  };
}
