// Scroll marks (cyex deck): small ticks on the chat's scrollbar edge where highlighted lines are
// (mentions, words, people, badges, first messages), in their highlight colour. A click (or Enter
// on a focused tick) scrolls that line into view, as long as the site still has it in its list.
// The ticks live in their own shadow root, fixed over the chat's right edge. Positions are read
// at most once a frame, for the marked lines only, never per message.
import { resolveTheme } from '../../ui/theme';
import type { Feature, FeatureContext } from '../types';

export const MARKS_MAX = 60;
export const MARKS_GAP_MS = 250;
const HOST_ID = 'cyextv-scroll-marks';
const LABEL: Record<string, string> = { mention: 'Mention', word: 'Highlight', person: 'Highlight', badge: 'Highlight', first: 'First message', own: 'Your message' };
const CSS = `
:host{all:initial;position:fixed;z-index:2147482000;pointer-events:none;width:6px}
:host{--accent:#145aff}
.tick{position:absolute;right:0;width:6px;height:4px;margin-top:-2px;padding:0;border:0;border-radius:1px;background:var(--c,var(--accent));opacity:.9;pointer-events:auto;cursor:pointer}
.tick:hover{width:10px;opacity:1}
.tick:focus-visible{outline:2px solid var(--accent);outline-offset:1px;width:10px;opacity:1}
@media (prefers-reduced-motion:no-preference){.tick{transition:width .12s ease}}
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
  let resize: ResizeObserver | null = null;
  let queued = false;
  const marked: Element[] = [];

  const attach = (): boolean => {
    if (!ctx) return false;
    const now = ctx.site.chatList(ctx.doc);
    if (now && now === list && box?.isConnected) return true;
    list = now;
    box = scroller(list);
    resize?.disconnect();
    if (!box) return false;
    if (!host) {
      host = ctx.doc.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-cyextv', '');
      root = host.attachShadow({ mode: 'open' });
      const style = ctx.doc.createElement('style');
      style.textContent = CSS;
      root.append(style);
    }
    host.dataset.theme = resolveTheme(ctx.settings.theme, ctx.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
    if (!host.isConnected) (ctx.doc.body ?? ctx.doc.documentElement).append(host);
    const RO = ctx.doc.defaultView?.ResizeObserver;
    if (RO) {
      resize = new RO(() => queue());
      resize.observe(box);
    }
    return true;
  };

  const draw = () => {
    queued = false;
    if (!ctx) return;
    // Lines the site removed go first, so the list never holds on to them.
    for (let i = marked.length - 1; i >= 0; i--) if (!marked[i]!.isConnected) marked.splice(i, 1);
    // (The host is made by `attach`, so it comes before any use of it.)
    if (!marked.length || !attach() || !box || !root || !host) {
      root?.querySelectorAll('.tick').forEach((t) => t.remove());
      if (host) host.style.display = 'none';
      return;
    }
    // All the reads first, then all the writes.
    const rect = box.getBoundingClientRect();
    const height = box.scrollHeight;
    const top = rect.top - box.scrollTop;
    const spots = marked.map((m) => ({ m, at: tickAt(m.getBoundingClientRect().top - top, height) }));
    host.style.display = '';
    host.style.left = `${rect.right - 6}px`;
    host.style.top = `${rect.top}px`;
    host.style.height = `${rect.height}px`;
    const ticks = [...root.querySelectorAll<HTMLButtonElement>('.tick')];
    spots.forEach(({ m, at }, i) => {
      let t = ticks[i];
      if (!t) {
        t = ctx!.doc.createElement('button');
        t.type = 'button';
        t.className = 'tick';
        t.addEventListener('click', () => jump(t!));
        root!.append(t);
      }
      t.style.top = `${(at * 100).toFixed(2)}%`;
      const color = (m as HTMLElement).style.getPropertyValue('--cyextv-hl');
      if (color) t.style.setProperty('--c', color);
      const kind = m.getAttribute('data-cyextv-hl') ?? '';
      const who = ctx!.site.login(m);
      t.setAttribute('aria-label', `${LABEL[kind] ?? 'Highlight'}${who ? ` from ${who}` : ''}`);
      t.title = t.getAttribute('aria-label')!;
      targets.set(t, m);
    });
    for (const t of ticks.slice(spots.length)) t.remove();
  };

  const targets = new WeakMap<HTMLButtonElement, Element>();

  const jump = (tick: HTMLButtonElement) => {
    const m = targets.get(tick);
    if (!ctx || !m?.isConnected) return queue();
    const reduce = ctx.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    m.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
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

  return {
    id: 'scrollMarks',
    enabled: (s) => s.lines.scrollMarks,
    start(c) {
      ctx = c;
      marked.length = 0;
    },
    // After the highlights (and badge highlights) have marked the line.
    message(message) {
      if (!ctx) return;
      // Any new line moves the others up the track; marked ones add a tick.
      if (message.hasAttribute('data-cyextv-hl')) {
        marked.push(message);
        if (marked.length > MARKS_MAX) marked.shift();
      }
      if (marked.length) queue();
    },
    stop() {
      resize?.disconnect();
      resize = null;
      host?.remove();
      host = null;
      root = null;
      box = null;
      list = null;
      marked.length = 0;
      ctx = null;
    },
  };
}
