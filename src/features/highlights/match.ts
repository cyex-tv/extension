// The matching behind highlights and ignores, kept free of the page so it can be tested alone.
// Rules are compiled once (`compileRules`, `compileIgnores`); a bad regex never matches and never
// throws, so one typo in the settings can't stop chat. Regex rules run on RE2 (linear time).
import { RE2JS } from 're2js';
import type { ChatSettings, IgnoreRule } from '../../settings';
import { BUILTIN_COLORS, type HighlightSettings } from '../chat-settings';
import { fold, lookalikeMatcher } from './lookalike';
import { type When, type WhenEnv, holds } from './when';

export type Kind = 'mention' | 'reply' | 'person' | 'word' | 'redeemed' | 'first' | 'own';

export type Verdict = {
  kind: Kind;
  /** `#rrggbb` for the line (or the marked words). */
  color: string;
  sound: boolean;
  /** Colour only the matched words; the line stays plain. */
  wordsOnly: boolean;
  /** The winning word rule's matcher, for marking words inside separate text nodes. */
  matcher: Matcher | null;
  /** Also keep it in the mentions list (your name always is, while the list is on). */
  show: boolean;
  /** A desktop notification too. */
  notify: boolean;
};

export type Who = {
  login: string | null;
  text: string;
  /** The text without the site's own emotes, asked for when it has your name in it: their names are no mention. */
  said?: () => string;
  /** What the line's regex rules have left of `LINE_MS`; highlights and ignores use up the same. */
  time?: LineTime;
  /** The login the line replies to (built-in "Replies to you"). */
  replyTo?: string | null;
  /** Highlighted with channel points (built-in "Highlighted with points"). */
  redeemed?: boolean;
};

export const COLORS: Record<Kind, string> = {
  mention: '#3d7bff',
  reply: BUILTIN_COLORS.replies,
  word: '#ff6b6b',
  person: '#a970ff',
  redeemed: BUILTIN_COLORS.redeemed,
  first: '#33d68f',
  own: '#2a6aff',
};

/** Where a rule is judged when no page is around (tests, the settings page): conditions with a channel or role don't hold. */
const NO_ENV: WhenEnv = { channel: null, role: null, live: null, first: false };

/** A regex rule sees this many characters of a text: any whole message, and even a large pattern stays cheap. */
export const REGEX_TEXT_MAX = 2000;

/**
 * How long a line's regex rules may take, all of them together (ms); then the rest are skipped for it.
 * One search is linear in the line, but a pattern that can match nothing (`(?:.*Z)?`) is searched again
 * from every position.
 */
export const LINE_MS = 50;
export type LineTime = { left: number };
const lineTime = (): LineTime => ({ left: LINE_MS });

/** A compiled rule. `time`: the line's; a regex finds nothing more once it is used up. */
export type Matcher = {
  /** Every non-empty match in a text, as [start, end) in UTF-16 units. */
  ranges(text: string, time?: LineTime): [number, number][];
  /** Whether there is one: stops at the first, which a big pattern on a line full of matches needs. */
  has(text: string, time?: LineTime): boolean;
};

/**
 * RE2's own words for what it refuses, turned into a sentence for the settings page. Regex rules
 * run on RE2 (re2js), which matches in time linear in the line, so no pattern can freeze chat;
 * the price is that backreferences and lookarounds don't exist there.
 */
function explain(message: string): string {
  const m = message.replace(/^error parsing regexp:\s*/, '');
  if (/invalid escape sequence: `\\(?:[1-9]|k)/.test(m)) return 'Backreferences (like \\1) aren’t supported in regex rules.';
  if (/`\(\?<?[=!]/.test(m) || /invalid named capture: `\(\?<[=!]/.test(m)) return 'Lookarounds like (?=…), (?!…), (?<=…) and (?<!…) aren’t supported in regex rules.';
  if (/invalid nested repetition operator/.test(m)) return 'A repeat right after a repeat (like a++ or a*{2}) isn’t supported. Put the inner one in a group: (?:a+)+.';
  if (/invalid repeat count/.test(m)) return 'Counted repeats go up to {1000}, and a counted repeat inside another one may not multiply past 1000.';
  if (/expression too large/.test(m)) return 'This pattern is too large. Use fewer or smaller counted repeats.';
  return `Not a pattern regex rules understand (${m.replace(/`/g, '')}).`;
}

/**
 * Why a regex pattern is refused, or null when it's fine. Anything RE2 accepts is fine: its
 * matching never backtracks, so (a+)+ or .*.*.*Z cost the same as a plain word.
 */
export function regexProblem(pattern: string): string | null {
  const r = compileRe2(pattern, 0);
  return typeof r === 'string' ? r : null;
}

/**
 * RE2's cost per character grows with the compiled program, so very large patterns (thousands of
 * steps, from big counted repeats) are refused: under this, every 200 characters take a few ms.
 */
export const REGEX_PROGRAM_MAX = 1000;

function compileRe2(pattern: string, flags: number): RE2JS | string {
  let re: RE2JS;
  try {
    re = RE2JS.compile(pattern, flags);
  } catch (e) {
    return explain(e instanceof Error ? e.message : String(e));
  }
  if (re.programSize() > REGEX_PROGRAM_MAX) return 'This pattern is too large. Use fewer or smaller counted repeats.';
  return re;
}

function re2Matcher(pattern: string, matchCase: boolean): Matcher | null {
  const re = compileRe2(pattern, matchCase ? 0 : RE2JS.CASE_INSENSITIVE);
  if (typeof re === 'string') return null;
  /** Hands over the non-empty matches until `done` says so, or the time is used up. */
  const search = (text: string, time: LineTime, done: (from: number, to: number) => boolean) => {
    if (time.left <= 0) return;
    const start = performance.now();
    const m = re.matcher(text.length > REGEX_TEXT_MAX ? text.slice(0, REGEX_TEXT_MAX) : text);
    while (m.find()) {
      if (m.end() > m.start() && done(m.start(), m.end())) break;
      if (performance.now() - start >= time.left) break;
    }
    time.left -= performance.now() - start;
  };
  return {
    has(text, time = lineTime()) {
      let found = false;
      search(text, time, () => (found = true));
      return found;
    },
    ranges(text, time = lineTime()) {
      const out: [number, number][] = [];
      search(text, time, (a, b) => {
        out.push([a, b]);
        return false;
      });
      return out;
    },
  };
}

/** `re`: an escaped literal, so never an empty match. */
function nativeMatcher(re: RegExp): Matcher {
  return {
    has: (text) => {
      re.lastIndex = 0;
      const found = re.test(text);
      re.lastIndex = 0;
      return found;
    },
    ranges(text) {
      const out: [number, number][] = [];
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        if (m[0].length === 0) re.lastIndex++;
        else out.push([m.index, m.index + m[0].length]);
      }
      re.lastIndex = 0;
      return out;
    },
  };
}

const NOT_WORD = '[\\p{L}\\p{N}_]';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A rule's pattern as a matcher, or null when it can't be compiled. Plain text matches whole words
 * (an escaped literal on the browser's engine, which can't backtrack badly); a regex runs on RE2.
 */
export function compilePattern(pattern: string, opts: { regex: boolean; wholeWord: boolean; matchCase: boolean; lookalikes?: boolean }): Matcher | null {
  if (!pattern) return null;
  if (opts.lookalikes) {
    // The text is folded before matching, so a plain pattern is folded too ("café" finds "cafe").
    const inner = compilePattern(opts.regex ? pattern : fold(pattern), { ...opts, lookalikes: false });
    return inner ? lookalikeMatcher(inner) : null;
  }
  if (opts.regex) return re2Matcher(pattern, opts.matchCase);
  const body = escape(pattern);
  try {
    return nativeMatcher(new RegExp(opts.wholeWord ? `(?<!${NOT_WORD})${body}(?!${NOT_WORD})` : body, 'gu' + (opts.matchCase ? '' : 'i')));
  } catch {
    return null;
  }
}

/** Every non-empty match of `m` in `text`, as [start, end). */
export function ranges(m: Matcher, text: string, time?: LineTime): [number, number][] {
  return m.ranges(text, time);
}

/** Logins that count as the viewer: their own and the extra names. */
export function ownNames(self: string | null, myNames: readonly string[]): Set<string> {
  return new Set([...(self ? [self] : []), ...myNames].map((n) => n.trim().replace(/^@/, '').toLowerCase()).filter(Boolean));
}

export type Rules = {
  /** What lights a message up (one colour, the first match), or null. `env`: where it is, for rule conditions. */
  classify(who: Who, isFirst: boolean, env?: WhenEnv): Verdict | null;
};

type PersonEntry = { color: string; sound: boolean; show?: boolean; notify?: boolean; when?: When };

export function compileRules(chat: ChatSettings, self: string | null, highlight?: Pick<HighlightSettings, 'builtins'>): Rules {
  const mine = ownNames(self, chat.myNames);
  const never = new Set(chat.neverHighlight.map((n) => n.toLowerCase()));
  const mention = chat.mentions && mine.size ? new RegExp(`(?<!${NOT_WORD})@?(?:${[...mine].map(escape).join('|')})(?!${NOT_WORD})`, 'iu') : null;
  // Plain people rules by login (several may differ by condition); regex ones in order.
  const people = new Map<string, PersonEntry[]>();
  const peopleRe: { re: Matcher; rule: PersonEntry }[] = [];
  for (const p of chat.people) {
    if (p.regex) {
      const re = re2Matcher(p.name, false);
      if (re) peopleRe.push({ re, rule: p });
      continue;
    }
    const key = p.name.toLowerCase();
    people.set(key, [...(people.get(key) ?? []), p]);
  }
  const words = chat.highlights.flatMap((rule) => {
    const re = compilePattern(rule.pattern, rule);
    return re ? [{ rule, re }] : [];
  });
  const b = highlight?.builtins;
  const verdict = (kind: Kind, color: string, sound: boolean, extra: Partial<Verdict> = {}): Verdict => ({
    kind,
    color: color || COLORS[kind],
    sound,
    wordsOnly: false,
    matcher: null,
    show: false,
    notify: false,
    ...extra,
  });
  const alert = (r: { show?: boolean; notify?: boolean }) => ({ show: r.show === true, notify: r.notify === true });

  return {
    classify(who, isFirst, env = NO_ENV) {
      const login = who.login?.toLowerCase() ?? null;
      if (login && never.has(login)) return null;
      const isOwn = !!login && mine.has(login);
      const here = { ...env, first: isFirst };
      const time = (who.time ??= lineTime());
      if (mention && !isOwn && mention.test(who.text) && (!who.said || mention.test(who.said()))) return verdict('mention', '', chat.mentionSound, { show: true });
      // Replies to one of your messages (deck: always in the mentions list while on).
      const reply = b?.replies;
      if (reply?.on && !isOwn && who.replyTo && mine.has(who.replyTo.toLowerCase())) return verdict('reply', reply.color, reply.sound, { show: true, notify: reply.notify });
      const person = login ? (people.get(login) ?? []).find((p) => holds(p.when, here)) : undefined;
      if (person) return verdict('person', person.color, person.sound, alert(person));
      if (login) {
        const hit = peopleRe.find(({ re, rule }) => re.has(login, time) && holds(rule.when, here));
        if (hit) return verdict('person', hit.rule.color, hit.rule.sound, alert(hit.rule));
      }
      for (const { rule, re } of words) {
        if (!holds(rule.when, here)) continue;
        if (re.has(who.text, time)) return verdict('word', rule.color, rule.sound, { wordsOnly: rule.wordsOnly, matcher: re, ...alert(rule) });
      }
      const points = b?.redeemed;
      if (points?.on && who.redeemed) return verdict('redeemed', points.color, points.sound, { show: points.show, notify: points.notify });
      if (chat.firstMessages && isFirst) return verdict('first', '', false);
      if (chat.ownMessages && isOwn) return verdict('own', '', false);
      return null;
    },
  };
}

export type IgnoreRules = {
  /** Whether the whole message should be hidden (a hidden person, or a "hide" word rule). `env`: where it is. */
  hides(who: Who, env?: WhenEnv): boolean;
  /** `text` with the "swap" rules' matches replaced; the same string when nothing matched. `time`: its line's. */
  swap(text: string, env?: WhenEnv, time?: LineTime): string;
  /** Whether any swap rule exists. */
  swaps: boolean;
  /** Whether this login is you (never ignored). */
  isOwn(login: string | null): boolean;
};

export function compileIgnores(chat: ChatSettings, self: string | null, opts: { lookalikes?: boolean } = {}): IgnoreRules {
  const mine = ownNames(self, chat.myNames);
  const hidden = new Set(chat.hiddenPeople.map((n) => n.toLowerCase()));
  // People hidden in one chat only: `channel login`.
  const hiddenIn = new Set((chat.hiddenIn ?? []).map((h) => `${h.channel} ${h.name}`));
  const compiled = chat.ignores.flatMap((rule: IgnoreRule) => {
    const re = compilePattern(rule.pattern, { regex: rule.regex, wholeWord: true, matchCase: rule.matchCase, lookalikes: opts.lookalikes === true });
    return re ? [{ rule, re }] : [];
  });
  const hide = compiled.filter((c) => c.rule.hide);
  const swap = compiled.filter((c) => !c.rule.hide);
  const isOwn = (login: string | null) => !!login && mine.has(login.toLowerCase());
  return {
    swaps: swap.length > 0,
    isOwn,
    hides(who, env = NO_ENV) {
      if (isOwn(who.login)) return false;
      const login = who.login?.toLowerCase();
      if (login && hidden.has(login)) return true;
      if (login && env.channel && hiddenIn.has(`${env.channel} ${login}`)) return true;
      const time = (who.time ??= lineTime());
      return hide.some(({ rule, re }) => holds(rule.when, env) && re.has(who.text, time));
    },
    swap(text, env = NO_ENV, time = lineTime()) {
      let out = text;
      for (const { rule, re } of swap) {
        if (!holds(rule.when, env)) continue;
        const found = ranges(re, out, time);
        if (!found.length) continue;
        let next = '';
        let at = 0;
        for (const [a, b] of found) {
          next += out.slice(at, a) + rule.swap;
          at = b;
        }
        out = next + out.slice(at);
      }
      return out;
    },
  };
}
