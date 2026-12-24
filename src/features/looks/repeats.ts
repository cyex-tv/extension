// Repeat counting: the same message (or a near copy) from different chatters within a short
// window folds into the first one, which gets a "×N" counter. "Count" hides the repeats; "Count
// and dim" keeps them, faded. Only CSS, attributes and our own counter node; the site's message
// nodes are never removed. Left alone: your own messages, anything highlighted (mentions, people,
// words, first messages), deleted messages, the backlog at load, and a chatter repeating
// themselves (that is not a crowd).
import { ById } from '../by-id';
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';
import { ownNames } from '../highlights/match';

/** A group lives this long after its last repeat. */
export const REPEAT_WINDOW_MS = 20_000;
/** How long after its first message left the page a group is looked at: the site may only have made the row anew. */
export const AWAY_MS = 1000;
/** Messages whose place in a group is remembered by ID. */
const BY_ID_MAX = 2000;
/** With many groups open, all of them are looked through this often at most. */
const PRUNE_MS = 1000;
const ATTR = 'data-cyextv-repeat';
const STYLE_ID = 'cyextv-repeats';
const COUNTER = 'cyextv-repeat-count';
const CSS = `[${ATTR}="hidden"]{display:none!important}[${ATTR}="dim"]{opacity:.4}.${COUNTER}{margin-left:6px;font-size:.85em;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;color:color-mix(in srgb,currentColor 65%,transparent)}`;

// Zero-width and tag characters, soft hyphen, BOM, word joiners: never part of what people read.
const INVISIBLE = /[\u200B-\u200D\u2060-\u2064\uFEFF\u00AD\u034F\u180E]|[\u{E0000}-\u{E007F}]/gu;
const ZALGO = /\p{Mn}{3,}/gu;
const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * What two messages must share to count as the same: case, spacing, invisible characters, stacked
 * accents and punctuation around words don't matter, and a message that is only emotes (or one
 * word said several times) counts by which words it uses, not how many. "" when nothing is left.
 */
export function repeatKey(text: string, isEmote: (word: string) => boolean = () => false): string {
  const cleaned = text.normalize('NFKC').replace(INVISIBLE, '').replace(ZALGO, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const emoteOnly = words.every((w) => isEmote(w));
  const norm = words.map((w) => (w.replace(EDGE_PUNCT, '') || w).toLowerCase());
  const distinct = [...new Set(norm)];
  if (emoteOnly || distinct.length === 1) return `e:${distinct.sort().join(' ')}`;
  return `t:${norm.join(' ')}`;
}

/**
 * A message as compared by "Similar messages": the same cleaning as repeats (case, invisible
 * characters, stacked accents, punctuation around words), words joined by one space.
 */
export function compareText(text: string): string {
  const cleaned = text.normalize('NFKC').replace(INVISIBLE, '').replace(ZALGO, '').trim();
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.replace(EDGE_PUNCT, '') || w).toLowerCase())
    .join(' ');
}

/**
 * Lines already judged by an earlier run. A settings change starts the app over and every line on
 * the page comes through again; counting them a second time would fold old lines into new groups.
 */
const judged = new WeakSet<Element>();

/** `id` and `sent`: the first message's, where the site has them (Kick, which makes its rows anew). `members`: the repeats, by ID or else by their line. Lines are held weakly: the groups of many messages are remembered, not the rows they had. */
type Group = { key: string; id?: string; sent?: number; anchor: WeakRef<Element>; count: number; last: number; chatters: Set<string>; members: Map<string | Element, WeakRef<Element>> };

/** When the oldest and the newest line on the page were sent. */
type Drawn = { first: number; last: number };

/** The groups on screen, and the names that were yours when they formed. */
const handover = new Handover<{ groups: Map<string, Group>; byAnchor: WeakMap<Element, Group>; byId: ById<Group>; mine: Set<string> }>();

const counterOf = (line: Element) => line.querySelector<HTMLElement>(`.${COUNTER}`);

const unfold = (doc: Document) => {
  doc.querySelectorAll(`[${ATTR}]`).forEach((e) => e.removeAttribute(ATTR));
  doc.querySelectorAll(`.${COUNTER}`).forEach((e) => e.remove());
};

export function repeats(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let mine = new Set<string>();
  let groups = new Map<string, Group>();
  let byAnchor = new WeakMap<Element, Group>();
  /** The group of a message, as its first or as a repeat. */
  let byId = new ById<Group>(BY_ID_MAX);
  /** Groups whose first message left the page, looked at a moment later. */
  const away = new Set<Group>();
  let awayTimer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let watched: Element | null = null;

  const look = (c: FeatureContext) => (c.settings.chat.repeats === 'dim' ? 'dim' : 'hidden');

  /**
   * The group stops growing (its time is up); its repeats stay folded and its counter stays. The
   * anchor keeps pointing at it (a WeakMap, gone with the line), so deleting or removing the line
   * later still lets its copies show again.
   */
  const forget = (g: Group) => {
    if (groups.get(g.key) === g) groups.delete(g.key);
  };

  /** The group is undone: its repeats show again and the counter goes. */
  const release = (g: Group) => {
    const anchor = g.anchor.deref();
    for (const [key, m] of g.members) {
      m.deref()?.removeAttribute(ATTR);
      if (typeof key === 'string') byId.delete(key);
    }
    if (anchor) counterOf(anchor)?.remove();
    g.members.clear();
    byId.delete(g.id);
    forget(g);
    if (anchor) byAnchor.delete(anchor);
  };

  // The first message of a group was deleted, or is ignored now: its repeats show again, nobody is left behind a hidden line.
  const lostAnchor = (message: Element) => {
    const g = byAnchor.get(message);
    if (g && (message.hasAttribute('data-cyextv-hidden') || ctx?.site.deletedNotice(message))) release(g);
  };

  const watch = () => {
    if (!ctx || watched?.isConnected) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list === watched) return;
    observer?.disconnect();
    watched = list;
    if (list) observer?.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-cyextv-hidden'] });
  };

  /** When the oldest and the newest line drawn were sent, or null. */
  const drawn = (): Drawn | null => {
    if (!ctx?.site.sent) return null;
    const rows = [...(watched?.querySelectorAll(ctx.site.messageSelector) ?? [])];
    let first: number | undefined;
    for (let i = 0; first === undefined && i < rows.length; i++) first = ctx.site.sent(rows[i]!)?.at;
    if (first === undefined) return null;
    let last: number | undefined;
    for (let i = rows.length - 1; last === undefined; i--) last = ctx.site.sent(rows[i]!)?.at;
    return { first, last };
  };

  /**
   * Whether the group's first message is no longer in chat. Out of the page isn't enough where the
   * site only draws the rows near the view: there an older and a newer one (or one of its repeats)
   * have to be drawn without it. Only older ones: you scrolled up, and it is further down.
   */
  const gone = (g: Group, now?: Drawn | null): boolean => {
    if (g.anchor.deref()?.isConnected) return false;
    if (g.sent === undefined) return true;
    if (now === undefined) now = drawn();
    return now !== null && now.first < g.sent && (now.last > g.sent || [...g.members.values()].some((m) => m.deref()?.isConnected));
  };

  const checkSoon = (g: Group) => {
    away.add(g);
    awayTimer ??= setTimeout(() => {
      awayTimer = null;
      const now = drawn();
      for (const a of away) if (gone(a, now)) release(a);
      away.clear();
    }, AWAY_MS);
  };

  let pruned = 0;
  const prune = (now: number) => {
    if (now - pruned < PRUNE_MS && now >= pruned) return;
    pruned = now;
    const seen = drawn();
    for (const g of [...groups.values()]) {
      if (gone(g, seen)) release(g);
      else if (now - g.last > REPEAT_WINDOW_MS) forget(g);
    }
  };

  const showCount = (g: Group) => {
    const anchor = g.anchor.deref();
    if (!ctx || !anchor) return;
    let counter = counterOf(anchor);
    if (!counter) {
      counter = ctx.doc.createElement('span');
      counter.className = COUNTER;
      const body = ctx.site.body(anchor);
      if (body) body.after(counter);
      else anchor.append(counter);
    }
    counter.textContent = `×${g.count}`;
    counter.title = `Sent ${g.count} times by different chatters`;
  };

  /** A line whose message has its place already: on a row made anew, that place is given back. */
  const again = (g: Group, message: Element, id: string) => {
    if (g.id !== id) {
      g.members.set(id, new WeakRef(message));
      // A new rule lights this one up: no longer folded away.
      if (message.hasAttribute('data-cyextv-hl')) message.removeAttribute(ATTR);
      else if (ctx) message.setAttribute(ATTR, look(ctx));
      if (!g.anchor.deref()?.isConnected) checkSoon(g);
      return;
    }
    const before = g.anchor.deref();
    if (before === message) return;
    if (before) byAnchor.delete(before);
    g.anchor = new WeakRef(message);
    byAnchor.set(message, g);
    if (g.count < 2) return;
    showCount(g);
    lostAnchor(message);
  };

  return {
    id: 'repeats',
    enabled: (s) => s.chat.repeats !== 'off',
    start(c) {
      ctx = c;
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      const left = handover.take();
      // Folds from before your name was known could hide your own lines: those start over.
      if (left && left.mine.size === mine.size && [...mine].every((n) => left.mine.has(n))) {
        ({ groups, byAnchor, byId } = left);
        c.doc.querySelectorAll(`[${ATTR}]`).forEach((e) => e.setAttribute(ATTR, look(c)));
      } else {
        groups = new Map();
        byAnchor = new WeakMap();
        byId = new ById(BY_ID_MAX);
        if (left) unfold(c.doc);
      }
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      c.doc.head.append(style);
      const sel = c.site.messageSelector;
      observer = new MutationObserver((records) => {
        watch();
        for (const r of records) {
          // A line the site took out of the list: nothing stays hidden behind it.
          r.removedNodes.forEach((n) => {
            if (!(n instanceof Element)) return;
            // Itself first: off the page, a selector that names the list (Kick's) no longer finds it.
            for (const m of byAnchor.has(n) ? [n] : n.querySelectorAll(sel)) {
              const g = byAnchor.get(m);
              if (!g || m.isConnected) continue;
              if (g.sent === undefined) release(g);
              else if (g.members.size) checkSoon(g);
            }
          });
          const t = r.target instanceof Element ? r.target : r.target.parentElement;
          const m = t?.closest(sel);
          if (m) lostAnchor(m);
        }
      });
      watch();
    },
    // After highlights, so a highlighted message is known; and only live messages (`at` 0 is the backlog).
    message(message, info) {
      if (!ctx) return;
      const placed = byId.get(info.id);
      if (placed) return again(placed, message, info.id!);
      if (info.at === 0) return;
      if (judged.has(message)) {
        // A new rule lights this one up: no longer folded away.
        if (message.hasAttribute('data-cyextv-hl')) message.removeAttribute(ATTR);
        return;
      }
      judged.add(message);
      const who = info.login ?? info.sender;
      if (!who || (info.login && mine.has(info.login.toLowerCase()))) return;
      if (message.hasAttribute('data-cyextv-hl') || message.hasAttribute('data-cyextv-hidden') || ctx.site.deletedNotice(message)) return;
      if (!watched?.isConnected) watch();
      const index = ctx.index;
      const key = repeatKey(info.text, (w) => !!index?.find(w, info.sender ?? undefined));
      if (!key) return;
      const now = ctx.now();
      if (groups.size > 200) prune(now);
      let g = groups.get(key);
      const anchor = g?.anchor.deref();
      if (g && ((anchor && ctx.site.deletedNotice(anchor)) || gone(g))) {
        release(g);
        g = undefined;
      } else if (g && now - g.last > REPEAT_WINDOW_MS) {
        forget(g);
        g = undefined;
      }
      if (!g) {
        const fresh: Group = { key, anchor: new WeakRef(message), count: 1, last: now, chatters: new Set([who]), members: new Map(), ...(info.id && info.sent ? { id: info.id, sent: info.sent } : {}) };
        groups.set(key, fresh);
        byAnchor.set(message, fresh);
        byId.set(fresh.id, fresh);
        return;
      }
      // The same chatter again is not a crowd: shown as it is, and the group isn't extended.
      if (g.chatters.has(who)) return;
      g.chatters.add(who);
      g.count++;
      g.last = now;
      g.members.set(info.id ?? message, new WeakRef(message));
      byId.set(info.id, g);
      message.setAttribute(ATTR, look(ctx));
      showCount(g);
    },
    stop() {
      if (!ctx) return;
      const { doc } = ctx;
      handover.leave({ groups, byAnchor, byId, mine }, () => unfold(doc));
      observer?.disconnect();
      observer = null;
      watched = null;
      if (awayTimer) clearTimeout(awayTimer);
      awayTimer = null;
      away.clear();
      style?.remove();
      style = null;
      groups = new Map();
      byAnchor = new WeakMap();
      byId = new ById(BY_ID_MAX);
      ctx = null;
    },
  };
}
