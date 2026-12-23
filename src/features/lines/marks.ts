// Scroll marks (cyex deck): small ticks on the chat's scrollbar edge where highlighted lines are
// (mentions, words, people, badges, first messages), in their highlight colour. A click (or Enter
// on a focused tick) scrolls that line into view, as long as the site still has it in its list.
// The ticks live in their own shadow root, placed next to the scroller inside the chat's own
// layout, so they move, hide and stack with the chat (and under the site's cards and menus).
// Positions are read at most once a frame, for the marked lines only, never per message, and only
// once that frame is laid out (see `afterLayout`), so a read never lays a long list out twice.
// Lines marked later (the site's notice rows, named a frame after they come in) are picked up from
// the attribute itself. Each tick belongs to one line, so a focused tick never moves to another.
// The ticks are one Tab stop (the last focused, else the newest); the arrows walk them.
// Off on Kick for now: its list is virtualised (rows out of view are unmounted), so only lines near
// the view could ever have a tick, which is no use on a scrollbar.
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

/**
 * Runs `fn` in the next frame, once that frame's own layout is done, so the positions it reads cost
 * nothing. Read from a frame callback instead, they could come before chat's own drawing in the same
 * frame (new lines, their emotes and badges): the browser then lays out the whole list once for the
 * read and again for the frame, which on a long list costs as much as the line itself. A new
 * ResizeObserver reports what it starts watching right after layout, before paint (the page's root
 * always has a size; should no report come, a timer runs `fn` anyway). Without one, a frame
 * callback as before.
 */
export function afterLayout(view: Window & typeof globalThis, fn: () => void) {
  const doc = view.document;
  if (typeof view.ResizeObserver === 'function' && doc.documentElement) {
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(timer);
      fn();
    };
    const observer = new view.ResizeObserver(once);
    const timer = setTimeout(once, AFTER_LAYOUT_MAX_MS);
    observer.observe(doc.documentElement);
    return;
  }
  view.requestAnimationFrame(() => fn());
}
/** How long `afterLayout` waits for the frame before running anyway (a tab hidden meanwhile). */
const AFTER_LAYOUT_MAX_MS = 500;

export function scrollMarks(): Feature {
  let ctx: FeatureContext | null = null;
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let box: HTMLElement | null = null;
  let list: Element | null = null;
  /** The scroller's parent, where the host goes. Its style is never touched: on Kick it also holds
   * the site's own jump button, and chatPause sets its position while its pill shows. */
  let frame: HTMLElement | null = null;
  let resize: ResizeObserver | null = null;
  let lines: MutationObserver | null = null;
  let queued = false;
  /** Oldest first, at most MARKS_MAX. */
  const marked: Element[] = [];
  /** One tick per line, so a tick keeps its line when the cap rolls. */
  const ticks = new Map<Element, HTMLButtonElement>();
  /** The line whose tick is the Tab stop, once one was focused. */
  let stop: Element | null = null;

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
    frame = null;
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
      host.setAttribute('role', 'group');
      host.setAttribute('aria-label', 'Highlights in chat');
      root = host.attachShadow({ mode: 'open' });
      const style = ctx.doc.createElement('style');
      style.textContent = CSS;
      root.append(style);
      // A wheel over a tick would scroll the page, not the chat: hand it to the scroller.
      host.addEventListener('wheel', wheel, { passive: false });
      root.addEventListener('keydown', walk as EventListener);
      root.addEventListener('focusin', focused);
    }
    host.dataset.theme = resolveTheme(ctx.settings.theme, ctx.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
    frame = parent;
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
    // Shown first: a hidden host has no offsetParent. Then all the reads, then all the writes.
    host.style.display = '';
    // The host's containing block, whatever the site made positioned (it may change, so read each time).
    // None (with the host shown) means chat is hidden above it: the host is unseen too, and every
    // box reads as zero, so it is left where it was. Unhiding resizes the scroller: that redraws.
    const cb = host.offsetParent;
    const doc = ctx.doc;
    const view = doc.defaultView;
    // offsetParent is the body when nothing above is positioned; then it's the page's own box.
    const page = cb === doc.body && ['', 'static'].includes(view?.getComputedStyle(cb).position ?? '');
    const fr = !cb || page ? { left: -(view?.scrollX ?? 0), top: -(view?.scrollY ?? 0) } : cb.getBoundingClientRect();
    const edgeLeft = cb instanceof HTMLElement && !page ? cb.clientLeft - cb.scrollLeft : 0;
    const edgeTop = cb instanceof HTMLElement && !page ? cb.clientTop - cb.scrollTop : 0;
    const rect = box.getBoundingClientRect();
    // Where the vertical scrollbar starts (the box's right edge when it has none, or overlays it).
    // Twitch hides the native bar and draws its own track (simplebar) beside the scroller: end there.
    const track = frame.querySelector(':scope > .simplebar-track.vertical, :scope > .simplebar-track.simplebar-vertical');
    const custom = track instanceof HTMLElement && track.offsetParent !== null ? track.getBoundingClientRect().left : null;
    const inner = custom ?? (box.clientWidth > 0 ? rect.left + box.clientLeft + box.clientWidth : rect.right);
    const left = inner - fr.left - edgeLeft - WIDTH;
    const top = rect.top - fr.top - edgeTop;
    const tall = box.clientHeight || rect.height;
    const height = box.scrollHeight;
    const contentTop = rect.top - box.scrollTop;
    // Top to bottom (a stable sort: ties keep the order they came in), for the arrows.
    const spots = marked.map((m) => ({ m, at: tickAt(m.getBoundingClientRect().top - contentTop, height) })).sort((a, b) => a.at - b.at);
    if (cb) {
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
      host.style.height = `${tall}px`;
    }
    const keep = new Set(marked);
    for (const [m, t] of ticks) {
      if (!keep.has(m)) {
        t.remove();
        ticks.delete(m);
      }
    }
    // One Tab stop, not up to MARKS_MAX between chat and the message box.
    if (stop && !keep.has(stop)) stop = null;
    const current = stop ?? marked[marked.length - 1];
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
      t.tabIndex = m === current ? 0 : -1;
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

  /** The tick that took focus becomes the Tab stop. */
  const focused = (e: Event) => {
    for (const [m, t] of ticks) {
      t.tabIndex = t === e.target ? 0 : -1;
      if (t === e.target) stop = m;
    }
  };
  /** Arrows walk the ticks top to bottom; Home and End go to the ends. Enter and Space are the button's. */
  const walk = (e: KeyboardEvent) => {
    if (!root || e.ctrlKey || e.metaKey || e.altKey) return;
    const all = [...root.querySelectorAll<HTMLButtonElement>('.tick')];
    const at = all.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    const k = e.key;
    const to = k === 'ArrowDown' || k === 'ArrowRight' ? at + 1 : k === 'ArrowUp' || k === 'ArrowLeft' ? at - 1 : k === 'Home' ? 0 : k === 'End' ? all.length - 1 : null;
    if (to === null) return;
    // Kept from the page too: the arrows would scroll it.
    e.preventDefault();
    e.stopPropagation();
    all[Math.max(0, Math.min(all.length - 1, to))]!.focus();
  };

  const wheel = (e: WheelEvent) => {
    // Ctrl + wheel (and a trackpad pinch) is the browser's zoom, not a scroll.
    if (!box?.isConnected || e.ctrlKey) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1;
    // For chatPause: it counts a wheel on the scroller as the user's own scrolling. (It doesn't
    // bubble, so the site never sees it.)
    box.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }));
    box.scrollTop += e.deltaY * unit;
  };

  const jump = (m: Element) => {
    if (!ctx || !m.isConnected) return queue();
    // Both chatPause (while chat is held) and the site (when it isn't) put the view back on the next
    // line unless the user scrolled. Tell chatPause the jump is that (a wheel on the scroller; it
    // doesn't bubble, so it is for chatPause only), land at once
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
      if (view?.requestAnimationFrame && !ctx?.doc.hidden) afterLayout(view, run);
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
      // Kick: inert (see the top). Without a ctx, message() and stop() do nothing.
      if (c.site.platform === 'kick') return;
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
      // Or the chat was remounted (a frame the observer no longer sees): a redraw re-attaches.
      if (marked.length || !lines || !list?.isConnected) queue();
    },
    stop() {
      ctx?.doc.defaultView?.removeEventListener('resize', onResize);
      release();
      host?.remove();
      host = null;
      root = null;
      ticks.clear();
      stop = null;
      box = null;
      list = null;
      marked.length = 0;
      ctx = null;
    },
  };
}
