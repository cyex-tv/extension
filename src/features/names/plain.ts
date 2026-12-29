// Names typed without @ (cyex deck's "Clickable names without @"): a word that is the name of
// someone who chatted here opens their user card. The site's text is never split or wrapped:
// the names are marked with the browser's highlight ranges (CSS Custom Highlight API, a dotted
// underline) where it has them, and a click is matched to the word under the pointer. The card
// is the site's own, opened by a click on that person's latest name in chat.
import { textNodes } from '../../chat/render';
import type { Feature, FeatureContext } from '../types';
import { openCard } from './clicks';

const HIGHLIGHT = 'cyextv-plain-names';
const STYLE_ID = 'cyextv-plain-names';
const CSS = `:is([data-a-target="chat-line-message"],[data-index]) ::highlight(${HIGHLIGHT}){text-decoration:underline dotted;text-underline-offset:2px;cursor:pointer}`;
/** People remembered, at most (the oldest go). */
export const PEOPLE_MAX = 2000;
/** Ranges kept for the underline, at most (the oldest go). */
const RANGES_MAX = 600;
/** The browser keeps every range up to date on each change of the page: those of lines gone go this often (ms). */
const SWEEP_MS = 1000;
/** Twitch logins are 4 to 25 characters; shorter words are never names here. */
const WORD = /[A-Za-z0-9_]{3,25}/g;

/** Where each known name sits in `text` (not after @, which the site links itself), as [start, end, login]. */
export function plainNames(text: string, known: ReadonlyMap<string, unknown>, sender: string | null): [number, number, string][] {
  const out: [number, number, string][] = [];
  for (const m of text.matchAll(WORD)) {
    const login = m[0].toLowerCase();
    const at = m.index;
    const before = text[at - 1] ?? '';
    const after = text[at + m[0].length] ?? '';
    // A whole word only: not inside a longer one, an @mention or a link.
    if (before === '@' || /[\p{L}\p{N}_./]/u.test(before) || /[\p{L}\p{N}_]/u.test(after)) continue;
    if (login === sender || !known.has(login)) continue;
    out.push([at, at + m[0].length, login]);
  }
  return out;
}

type Point = { node: Node; offset: number } | null;

/** The text node and offset under a point, in the browsers' two spellings. */
function pointAt(doc: Document, x: number, y: number): Point {
  const d = doc as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const p = d.caretPositionFromPoint?.(x, y);
  if (p) return { node: p.offsetNode, offset: p.offset };
  const r = d.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

type HighlightCtor = new (...ranges: Range[]) => { add(r: Range): void; delete(r: Range): void; clear(): void };
type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };

export function plainNameLinks(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  /** Login (and lower-case display name) → that person's login and latest line. */
  const people = new Map<string, { login: string; line: WeakRef<Element> | Element }>();
  /** Where names sit in each text node we looked at. */
  let found = new WeakMap<Node, [number, number, string][]>();
  let ranges: Range[] = [];
  let swept = 0;
  let highlight: InstanceType<HighlightCtor> | null = null;

  const deref = (r: WeakRef<Element> | Element | undefined) => (r && 'deref' in r ? r.deref() : r);
  const remember = (key: string, login: string, line: Element) => {
    people.delete(key);
    people.set(key, { login, line: typeof WeakRef === 'function' ? new WeakRef(line) : line });
    if (people.size > PEOPLE_MAX) people.delete(people.keys().next().value as string);
  };

  /** Opens the site's card for the person known as `key` from their latest line still on screen; false when there is none. */
  const open = (key: string): boolean => {
    if (!ctx) return false;
    const person = people.get(key);
    const line = deref(person?.line);
    // The site can use a line again for someone else's message.
    const name = line?.isConnected && ctx.site.login(line)?.toLowerCase() === person?.login ? ctx.site.nameElement(line) : null;
    if (!name) {
      people.delete(key);
      return false;
    }
    opening = true;
    try {
      openCard(name);
    } finally {
      opening = false;
    }
    return true;
  };

  /** Our own click on the name is on its way: it's the site's to handle. */
  let opening = false;

  const onClick = (e: MouseEvent) => {
    if (!ctx || opening || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target?.closest(ctx.site.messageSelector)) return;
    const p = pointAt(ctx.doc, e.clientX, e.clientY);
    const hits = p ? found.get(p.node) : undefined;
    const hit = hits?.find(([a, b]) => p!.offset >= a && p!.offset <= b);
    if (!hit || ctx.doc.getSelection()?.toString()) return;
    if (open(hit[2])) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    id: 'plainNames',
    enabled: (s) => s.chat.plainNames,
    start(c) {
      ctx = c;
      const win = c.doc.defaultView as (Window & { Highlight?: HighlightCtor; CSS?: { highlights?: HighlightRegistry } }) | null;
      const Ctor = win?.Highlight;
      const registry = win?.CSS?.highlights;
      if (Ctor && registry) {
        highlight = new Ctor();
        registry.set(HIGHLIGHT, highlight);
        style = c.doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (c.doc.head ?? c.doc.documentElement).append(style);
      }
      c.doc.addEventListener('click', onClick, true);
    },
    message(message, info) {
      if (!ctx) return;
      const login = info.login?.toLowerCase() ?? null;
      if (login) {
        remember(login, login, message);
        const display = ctx.site.nameElement(message)?.textContent?.trim().toLowerCase();
        if (display && display !== login && /^[a-z0-9_]{3,25}$/.test(display)) remember(display, login, message);
      }
      const body = ctx.site.body(message);
      if (!body || people.size < 2) return;
      for (const node of textNodes(body, ctx.site.skip)) {
        const hits = plainNames(node.nodeValue ?? '', people, login);
        if (!hits.length) continue;
        found.set(node, hits);
        if (!highlight) continue;
        for (const [a, b] of hits) {
          const r = ctx.doc.createRange();
          r.setStart(node, a);
          r.setEnd(node, b);
          highlight.add(r);
          ranges.push(r);
        }
      }
      if (highlight && ranges.length && ctx.now() - swept >= SWEEP_MS) {
        swept = ctx.now();
        ranges = ranges.filter((r) => {
          if (!r.collapsed && r.startContainer.isConnected) return true;
          highlight!.delete(r);
          return false;
        });
      }
      if (highlight && ranges.length > RANGES_MAX) for (const r of ranges.splice(0, ranges.length - RANGES_MAX)) highlight.delete(r);
    },
    stop() {
      ctx?.doc.removeEventListener('click', onClick, true);
      const win = ctx?.doc.defaultView as (Window & { CSS?: { highlights?: HighlightRegistry } }) | null | undefined;
      highlight?.clear();
      win?.CSS?.highlights?.delete(HIGHLIGHT);
      highlight = null;
      ranges = [];
      found = new WeakMap();
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
