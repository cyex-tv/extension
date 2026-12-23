// Scroll marks (cyex deck): small ticks on the chat's scrollbar edge where highlighted lines are
// (mentions, words, people, badges, first messages), in their highlight colour. A click (or Enter
// on a focused tick) scrolls that line into view, as long as the site still has it in its list.
// The ticks live in their own shadow root, placed next to the scroller inside the chat's own
// layout, so they move, hide and stack with the chat (and under the site's cards and menus).
// Positions are read at most once a frame, for the marked lines only, never per message.
// Lines marked later (the site's notice rows, named a frame after they come in) are picked up from
// the attribute itself. Each tick belongs to one line, so a focused tick never moves to another.
import { resolveTheme } from '../../ui/theme';
import type { Feature, FeatureContext } from '../types';

export const MARKS_MAX = 60;
export const MARKS_GAP_MS = 250;
/** The host's width: each tick's hit area, ending where the scrollbar starts. */
const WIDTH = 10;
const HOST_ID = 'cyextv-scroll-marks';
const LABEL: Record<string, string> = {
  mention: 'Mention', word: 'Highlight', person: 'Highlight', badge: 'Highlight', first: 'First message', own: 'Your message',
  sub: 'Sub', announcement: 'Announcement', streak: 'Watch streak',
};
// z-index 2: above the list's rows, below the pause pill (3) and anything the site lays over chat.
const CSS = `
:host{all:initial;position:absolute;z-index:2;pointer-events:none;width:${WIDTH}px}
:host{--accent:#145aff}
.tick{position:absolute;right:0;width:${WIDTH}px;height:12px;margin-top:-6px;padding:0;border:0;background:none;pointer-events:auto;cursor:pointer}
.tick::after{content:'';position:absolute;right:0;top:4px;width:3px;height:4px;border-radius:1px;background:var(--c,var(--accent));opacity:.9}
.tick:hover::after{width:6px;opacity:1}
.tick:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.tick:focus-visible::after{width:6px;opacity:1}
@media (prefers-reduced-motion:no-preference){.tick::after{transition:width .12s ease}}
`;

/** Where a tick goes, as a fraction of the track: the line's top over the content's height. */
export function tickAt(lineTop: number, contentHeight: number): number {
  if (!(contentHeight > 0)) return 0;
  return Math.min(1, Math.max(0, lineTop / contentHeight));
}

/** The nearest element above `el` that scrolls up and down (one style read per element, on attach only). */
function scroller(el: Element | null): HTMLElement | null {
  for (let n = el; n && n !== n.ownerDocument.documentElement; n = n.parentElement) {
    const view = n.ownerDocument.defaultView;
    const oy = view?.getComputedStyle(n).overflowY ?? '';
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return n as HTMLElement;
  }
  return null;
}

export function scrollMarks(): Feature {
  let ctx: FeatureContext | null = null;
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let box: HTMLElement | null = null;
  let list: Element | null = null;
  /** The scroller's parent, made a containing block for the host only when it wasn't one. */
  let frame: HTMLElement | null = null;
  let framePosition: string | null = null;
  let resize: ResizeObserver | null = null;
  let lines: MutationObserver | null = null;
  let queued = false;
  /** Oldest first, at most MARKS_MAX. */
  const marked: Element[] = [];
  /** One tick per line, so a tick keeps its line when the cap rolls. */
  const ticks = new Map<Element, HTMLButtonElement>();

  const mark = (el: Element) => {
    if (marked.includes(el)) return;
    marked.push(el);
    if (marked.length > MARKS_MAX) marked.shift();
  };

  const release = () => {
    resize?.disconnect();
    resize = null;
    lines?.disconnect();
    lines = null;
    if (frame && framePosition !== null) frame.style.position = framePosition;
    frame = null;
    framePosition = null;
  };

  const attach = (): boolean => {
    if (!ctx) return false;
    const now = ctx.site.chatList(ctx.doc);
    if (now && now === list && box?.isConnected && host?.parentElement === frame) return true;
    release();
    list = now;
    box = list ? (ctx.site.chatScroller?.(ctx.doc) ?? scroller(list)) : null;
    const parent = box?.parentElement ?? null;
    if (!box || !list || !parent) return false;
    if (!host) {
      host = ctx.doc.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-cyextv', '');
      // Hidden until a draw has ticks for it (attach can run before any line is marked).
      host.style.display = 'none';
      root = host.attachShadow({ mode: 'open' });
      const style = ctx.doc.createElement('style');
      style.textContent = CSS;
      root.append(style);
      // A wheel over a tick would scroll the page, not the chat: hand it to the scroller.
      host.addEventListener('wheel', wheel, { passive: false });
    }
    host.dataset.theme = resolveTheme(ctx.settings.theme, ctx.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
    frame = parent;
    const pos = ctx.doc.defaultView?.getComputedStyle(parent).position ?? '';
    if (!pos || pos === 'static') {
      framePosition = parent.style.position;
      parent.style.position = 'relative';
    }
    box.after(host);
    const view = ctx.doc.defaultView;
    if (view?.ResizeObserver) {
      resize = new view.ResizeObserver(() => queue());
      resize.observe(box);
    }
    if (view?.MutationObserver) {
      // Watched from the frame, not the list: when the site swaps the list out (Twitch's popout),
      // the old one is detached silently, and only the frame sees it go. A redraw re-attaches.
      // Otherwise only removals and the mark itself count: lines cleared or un-highlighted, and
      // rows marked after they came in (notices never reach `message`).
      lines = new view.MutationObserver((records) => {
        let redraw = !list?.isConnected;
        for (const r of records) {
          if (r.type === 'attributes') {
            const t = r.target as Element;
            // Only rows that gain it: a restyle re-setting every line must not bring back old ones.
            if (r.oldValue === null && t.hasAttribute('data-cyextv-hl') && list?.contains(t)) mark(t);
            redraw ||= marked.length > 0;
          } else if (r.removedNodes.length && marked.length) redraw = true;
        }
        if (redraw) queue();
      });
      lines.observe(parent, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-cyextv-hl'] });
    }
    // Rows marked before we watched (notices named while starting, or a list we just moved to).
    for (const row of [...list.querySelectorAll('[data-cyextv-hl]')].slice(-MARKS_MAX)) mark(row);
    return true;
  };

  const draw = () => {
    queued = false;
    if (!ctx) return;
    // Lines the site removed or that lost their highlight go first, so the list never holds on to them.
    for (let i = marked.length - 1; i >= 0; i--) {
      const m = marked[i]!;
      if (!m.isConnected || !m.hasAttribute('data-cyextv-hl')) marked.splice(i, 1);
    }
    // Attached even with nothing marked, so rows marked later are seen.
    // (The host is made by `attach`, so it comes before any use of it.)
    const attached = attach();
    if (!marked.length || !attached || !box || !frame || !root || !host) {
      for (const t of ticks.values()) t.remove();
      ticks.clear();
      if (host) host.style.display = 'none';
      return;
    }
    // All the reads first, then all the writes.
    const fr = frame.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    // Where the vertical scrollbar starts (the box's right edge when it has none, or overlays it).
    // Twitch hides the native bar and draws its own track (simplebar) beside the scroller: end there.
    const track = frame.querySelector(':scope > .simplebar-track.vertical, :scope > .simplebar-track.simplebar-vertical');
    const custom = track instanceof HTMLElement && track.offsetParent !== null ? track.getBoundingClientRect().left : null;
    const inner = custom ?? (box.clientWidth > 0 ? rect.left + box.clientLeft + box.clientWidth : rect.right);
    const left = inner - fr.left - frame.clientLeft + frame.scrollLeft - WIDTH;
    const top = rect.top - fr.top - frame.clientTop + frame.scrollTop;
    const tall = box.clientHeight || rect.height;
    const height = box.scrollHeight;
    const contentTop = rect.top - box.scrollTop;
    // Top to bottom (a stable sort: ties keep the order they came in), for Tab order.
    const spots = marked.map((m) => ({ m, at: tickAt(m.getBoundingClientRect().top - contentTop, height) })).sort((a, b) => a.at - b.at);
    host.style.display = '';
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
    host.style.height = `${tall}px`;
    const keep = new Set(marked);
    for (const [m, t] of ticks) {
      if (!keep.has(m)) {
        t.remove();
        ticks.delete(m);
      }
    }
    // Moved only when out of place: moving a node drops its focus.
    let prev: Element = root.querySelector('style')!;
    for (const { m, at } of spots) {
      let t = ticks.get(m);
      if (!t) {
        t = ctx.doc.createElement('button');
        t.type = 'button';
        t.className = 'tick';
        t.addEventListener('click', () => jump(m));
        ticks.set(m, t);
      }
      if (prev.nextElementSibling !== t) prev.after(t);
      prev = t;
      t.style.top = `${(at * 100).toFixed(2)}%`;
      const color = (m as HTMLElement).style.getPropertyValue('--cyextv-hl');
      if (color) t.style.setProperty('--c', color);
      else t.style.removeProperty('--c');
      const kind = m.getAttribute('data-cyextv-hl') ?? '';
      const who = ctx.site.login(m);
      t.setAttribute('aria-label', `${LABEL[kind] ?? 'Highlight'}${who ? ` from ${who}` : ''}`);
      t.title = t.getAttribute('aria-label')!;
    }
  };

  const wheel = (e: WheelEvent) => {
    if (!box?.isConnected) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1;
    // Seen by chatPause (and the site) as the user's own scrolling, as it is.
    box.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }));
    box.scrollTop += e.deltaY * unit;
  };

  const jump = (m: Element) => {
    if (!ctx || !m.isConnected) return queue();
    // Both chatPause (while chat is held) and the site (when it isn't) put the view back on the next
    // line unless the user scrolled: say the jump is that (a wheel on the scroller), land at once
    // (a smooth scroll is still on its way when the next line snaps chat to the bottom, and
    // outlasts USER_SCROLL_MS), and report the scroll now, before that line comes in. Landing at
    // once also covers reduced motion.
    box?.dispatchEvent(new WheelEvent('wheel'));
    m.scrollIntoView({ block: 'center', behavior: 'auto' });
    box?.dispatchEvent(new Event('scroll'));
  };

  let last = 0;
  /** At most one redraw per MARKS_GAP_MS, on a frame: a busy chat doesn't read positions every frame. */
  const queue = () => {
    if (queued || !ctx) return;
    queued = true;
    const wait = Math.max(0, last + MARKS_GAP_MS - ctx.now());
    setTimeout(() => {
      const view = ctx?.doc.defaultView;
      const run = () => {
        last = ctx?.now() ?? 0;
        draw();
      };
      if (view?.requestAnimationFrame && !ctx?.doc.hidden) view.requestAnimationFrame(run);
      else run();
    }, wait);
  };
  // The host follows the chat by itself; this catches the scroller moving inside its parent.
  const onResize = () => {
    if (marked.length) queue();
  };

  return {
    id: 'scrollMarks',
    enabled: (s) => s.lines.scrollMarks,
    start(c) {
      ctx = c;
      marked.length = 0;
      c.doc.defaultView?.addEventListener('resize', onResize);
      // Attach now, so notice rows marked before any chat line are seen.
      queue();
    },
    // After the highlights (and badge highlights) have marked the line.
    message(message) {
      if (!ctx) return;
      // Any new line moves the others up the track; marked ones add a tick.
      if (message.hasAttribute('data-cyextv-hl')) mark(message);
      // Not attached yet (no chat when we started): a line means there is one now.
      if (marked.length || !lines) queue();
    },
    stop() {
      ctx?.doc.defaultView?.removeEventListener('resize', onResize);
      release();
      host?.remove();
      host = null;
      root = null;
      ticks.clear();
      box = null;
      list = null;
      marked.length = 0;
      ctx = null;
    },
  };
}
