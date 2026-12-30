// Look-alike letters (cyex deck's option): Cyrillic а, fullwidth Ｆ, 𝐟𝐚𝐧𝐜𝐲 maths letters and
// accented Latin count as the plain ASCII letter or digit they look like, so a rule for "paypal"
// also catches "раураl". ASCII itself never changes, so plain text costs nothing. Matching runs
// on the folded text; `foldMap` keeps where each folded character came from, so marks and swaps
// land on the original letters.
import type { Matcher } from './match';
import { PACKED } from './lookalike-table';

type Run = { start: number; len: number; first: number; step: number };

let runs: Run[] | null = null;
function table(): Run[] {
  if (runs) return runs;
  runs = PACKED.split(';').map((r) => {
    const [start, rest] = r.split(',') as [string, string];
    return { start: parseInt(start, 16), len: parseInt(rest.slice(0, -2), 16), first: rest.charCodeAt(rest.length - 2), step: Number(rest[rest.length - 1]) };
  });
  return runs;
}

/** The ASCII letter or digit `cp` looks like, as a code point, or `cp` itself. */
export function foldCode(cp: number): number {
  if (cp < 0x80) return cp;
  const t = table();
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid]!.start <= cp) lo = mid + 1;
    else hi = mid;
  }
  const r = t[lo - 1];
  if (!r || cp - r.start >= r.len) return cp;
  return r.first + r.step * (cp - r.start);
}

// eslint-disable-next-line no-control-regex
const ASCII = /^[\x00-\x7f]*$/;

/** `text` with look-alikes folded to ASCII. */
export function fold(text: string): string {
  if (ASCII.test(text)) return text;
  let out = '';
  for (const ch of text) out += String.fromCodePoint(foldCode(ch.codePointAt(0)!));
  return out;
}

/**
 * The folded text and, for each of its UTF-16 units (and one past the end), where it starts in
 * `text`: a maths letter (two units) folds to one ASCII letter.
 */
export function foldMap(text: string): { folded: string; map: number[] } {
  if (ASCII.test(text)) return { folded: text, map: Array.from({ length: text.length + 1 }, (_, i) => i) };
  let folded = '';
  const map: number[] = [];
  let at = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const f = foldCode(cp);
    const piece = String.fromCodePoint(f);
    for (let i = 0; i < piece.length; i++) map.push(at + (f === cp ? i : 0));
    folded += piece;
    at += ch.length;
  }
  map.push(at);
  return { folded, map };
}

/** A matcher that also finds look-alikes: it runs on the folded text and gives ranges in `text`. */
export function lookalikeMatcher(inner: Matcher): Matcher {
  return {
    has: (text, time) => inner.has(fold(text), time),
    ranges(text, time) {
      const { folded, map } = foldMap(text);
      return inner.ranges(folded, time).map(([a, b]) => [map[a]!, map[b]!] as [number, number]);
    },
  };
}
