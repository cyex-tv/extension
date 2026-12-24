// /nuke: act on everyone who said something in the last seconds of chat seen here.
//
//   /nuke <words or /regex/flags> [delete | timeout [length] | ban] [lookback[+ahead]]
//   /nuke undo
//
// Options count only after the action word, so a phrase may itself contain "ban". Lengths are
// "30", "30s", "10m", "1h"; "60s+30s" looks back a minute and keeps going for 30 seconds after
// confirming. Words match anywhere in a message, any case; a /regex/ runs on RE2 (case-sensitive
// unless it ends in /i), like regex highlight rules.
import { compilePattern, type Matcher, regexProblem } from '../highlights/match';
import { MAX_NUKE_WINDOW, MAX_TIMEOUT, type ModSettings, type NukeAction, parseDuration } from '../../settings';

export type NukeOptions = { action: NukeAction; seconds: number; lookback: number; ahead: number };

export type NukeCommand =
  | { kind: 'undo' }
  | ({ kind: 'nuke'; pattern: string; regex: boolean; matchCase: boolean } & NukeOptions)
  | { kind: 'error'; message: string };

export const USAGE = 'Use /nuke <words or /regex/> [delete | timeout 10m | ban] [30s], or /nuke undo.';

const ACTIONS: readonly NukeAction[] = ['delete', 'timeout', 'ban'];
const TIME = /^(?:\d{1,9}|(?:\d{1,7}[smhdw]){1,5})$/i;
const WINDOW = /^((?:\d{1,9}|(?:\d{1,7}[smhdw]){1,5}))(?:\+((?:\d{1,9}|(?:\d{1,7}[smhdw]){1,5})))?$/i;

const clampWindow = (n: number) => Math.min(MAX_NUKE_WINDOW, Math.max(1, n));

/** Reads a typed /nuke line; null when it isn't one. */
export function parseNuke(line: string, d: Pick<ModSettings, 'nukeAction' | 'nukeDuration' | 'nukeLookback' | 'nukeForward'>): NukeCommand | null {
  const m = /^\/nuke(?:\s+([\s\S]*))?$/i.exec(line.trim());
  if (!m) return null;
  const rest = (m[1] ?? '').trim();
  if (!rest) return { kind: 'error', message: USAGE };
  if (/^undo$/i.test(rest)) return { kind: 'undo' };

  let pattern: string;
  let regex = false;
  let matchCase = false;
  let tokens: string[];
  const re = /^\/(.+)\/([a-z]*)(?:\s+|$)/is.exec(rest);
  if (re) {
    pattern = re[1]!;
    regex = true;
    if (/[^i]/.test(re[2]!)) return { kind: 'error', message: 'Only the i flag works after a /regex/.' };
    matchCase = !re[2]!.includes('i');
    tokens = rest.slice(re[0].length).split(/\s+/).filter(Boolean);
  } else {
    tokens = rest.split(/\s+/);
    pattern = '';
  }

  // The last action word whose followers are all times (at most two after timeout, one otherwise).
  let at = -1;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const word = tokens[i]!.toLowerCase();
    if (!ACTIONS.includes(word as NukeAction)) continue;
    const after = tokens.slice(i + 1);
    const fits = after.length <= (word === 'timeout' ? 2 : 1) && after.every((t, j) => (j === after.length - 1 ? WINDOW.test(t) : TIME.test(t)));
    if (fits) {
      at = i;
      break;
    }
  }
  const opts: NukeOptions = { action: d.nukeAction, seconds: d.nukeDuration, lookback: d.nukeLookback, ahead: d.nukeForward };
  if (at >= 0) {
    const action = tokens[at]!.toLowerCase() as NukeAction;
    const after = tokens.slice(at + 1);
    opts.action = action;
    let windowToken: string | undefined;
    if (action === 'timeout' && after.length >= 1) {
      const len = parseDuration(after[0]);
      if (len === null) return { kind: 'error', message: USAGE };
      opts.seconds = Math.min(MAX_TIMEOUT, len);
      windowToken = after[1];
    } else windowToken = after[0];
    if (windowToken) {
      const w = WINDOW.exec(windowToken)!;
      const back = parseDuration(w[1]);
      const ahead = w[2] ? parseDuration(w[2]) : 0;
      if (back === null || ahead === null) return { kind: 'error', message: USAGE };
      opts.lookback = clampWindow(back);
      opts.ahead = ahead ? clampWindow(ahead) : 0;
    }
    tokens = tokens.slice(0, at);
  }
  if (!regex) pattern = tokens.join(' ');
  else if (tokens.length) return { kind: 'error', message: USAGE };
  pattern = pattern.trim();
  if (!pattern) return { kind: 'error', message: USAGE };
  if (!regex && pattern.length < 2) return { kind: 'error', message: 'Nuke needs at least two characters to match.' };
  if (regex) {
    const problem = regexProblem(pattern);
    if (problem) return { kind: 'error', message: problem };
  }
  return { kind: 'nuke', pattern, regex, matchCase, ...opts };
}

export function nukeMatcher(c: Extract<NukeCommand, { kind: 'nuke' }>): Matcher | null {
  return compilePattern(c.pattern, { regex: c.regex, wholeWord: false, matchCase: c.matchCase });
}

/** A message seen in this chat, kept for /nuke and the user card. */
export type Seen = { login: string; text: string; at: number; id: string | null; badges: readonly string[]; backlog?: boolean };

export const SEEN_MAX = 3000;
export const SEEN_MS = MAX_NUKE_WINDOW * 1000;

/** The latest messages, oldest first, at most 5 minutes and 3000 of them. */
export class SeenLog {
  private list: Seen[] = [];
  /** The IDs had so far, longer than their messages: Kick makes old rows anew again and again. */
  private known = new Set<string>();
  /** False when this message is known already. */
  add(s: Seen): boolean {
    if (s.id) {
      if (this.known.has(s.id)) return false;
      this.known.add(s.id);
      if (this.known.size > 2 * SEEN_MAX) this.known.delete(this.known.values().next().value!);
    }
    this.list.push(s);
    const cut = s.at - SEEN_MS;
    let drop = 0;
    while (drop < this.list.length && (this.list[drop]!.at < cut || this.list.length - drop > SEEN_MAX)) drop++;
    if (drop) this.list.splice(0, drop);
    return true;
  }
  since(at: number): Seen[] {
    return this.list.filter((s) => s.at >= at);
  }
  /** That person's newest message with an id. */
  lastOf(login: string): Seen | null {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.login === login && this.list[i]!.id) return this.list[i]!;
    return null;
  }
  /** The IDs of that person's messages. */
  idsOf(login: string): string[] {
    return this.list.flatMap((s) => (s.login === login && s.id ? [s.id] : []));
  }
  /** The newest badges seen on that person's lines. */
  badgesOf(login: string): readonly string[] | null {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.login === login) return this.list[i]!.badges;
    return null;
  }
  clear(): void {
    this.list = [];
    this.known.clear();
  }
  get size(): number {
    return this.list.length;
  }
}

export type Target = { login: string; ids: string[] };

/** Who a nuke would hit among `seen`: matching messages from anyone not protected. */
export function nukeTargets(seen: readonly Seen[], match: Matcher, skip: (s: Seen) => boolean): Target[] {
  const out = new Map<string, Target>();
  for (const s of seen) {
    if (skip(s) || match.ranges(s.text).length === 0) continue;
    const t = out.get(s.login) ?? { login: s.login, ids: [] };
    if (s.id) t.ids.push(s.id);
    out.set(s.login, t);
  }
  return [...out.values()];
}
