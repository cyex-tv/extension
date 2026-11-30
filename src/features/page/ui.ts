// Shared bits of the page features (player, side bar, drops, streamer mode): finding the site's
// page parts, one shared slow tick instead of an observer per feature, and the floating surfaces
// (stats overlay, side bar preview, short notices) in their own shadow roots, in cyex tokens.
import type { Settings } from '../../settings';
import { firstOf, type PagePart, type Site } from '../../sites/index';
import { resolveTheme } from '../../ui/theme';

/** The first element of a page part, or null (the site has no such part, or it isn't drawn). */
export function part(site: Site, doc: ParentNode, name: PagePart): Element | null {
  const list = site.page?.[name];
  return list ? firstOf(doc, list) : null;
}

/** One selector matching any of a page part's selectors (for `closest`), or null. */
export function partSelector(site: Site, name: PagePart): string | null {
  const list = site.page?.[name];
  return list?.length ? list.join(', ') : null;
}

/** `closest` that never throws on a selector the browser can't parse. */
export function closestOf(el: Element, selectors: readonly string[]): Element | null {
  for (const s of selectors) {
    try {
      const hit = el.closest(s);
      if (hit) return hit;
    } catch {
      /* not this browser's syntax */
    }
  }
  return null;
}

/**
 * A shared tick for the page features: one interval while anyone listens, none otherwise. A
 * querySelector a second is cheaper than watching every mutation of Twitch's page.
 */
export const TICK_MS = 1000;
const ticking = new Map<Document, { timer: ReturnType<typeof setInterval>; fns: Set<() => void> }>();

export function onTick(doc: Document, fn: () => void): () => void {
  let t = ticking.get(doc);
  if (!t) {
    const fns = new Set<() => void>();
    const timer = setInterval(() => {
      for (const f of [...fns]) {
        try {
          f();
        } catch (e) {
          console.warn('[cyex.tv] page', e);
        }
      }
    }, TICK_MS);
    t = { timer, fns };
    ticking.set(doc, t);
  }
  t.fns.add(fn);
  const mine = t;
  return () => {
    mine.fns.delete(fn);
    if (mine.fns.size === 0) {
      clearInterval(mine.timer);
      if (ticking.get(doc) === mine) ticking.delete(doc);
    }
  };
}

/** The cyex tokens for our floating surfaces (as the link preview card), dark and light. */
export const TOKENS = `
:host { all: initial; --surface:#26272c; --elevated:#2e2f35; --border:#43454d; --text:#e8e8ea; --muted:#c5c6cc; --dim:#9fa1a9; --live:#3fb27f; --warn:#f0b35a;
  --font:'IBM Plex Sans','Segoe UI Variable Text','Segoe UI',system-ui,sans-serif; --mono:'IBM Plex Mono',ui-monospace,'Cascadia Mono',monospace; }
:host([data-theme='light']) { --surface:#fff; --elevated:#f4f4f6; --border:#c4c6cc; --text:#1b1c20; --muted:#3b3d44; --dim:#6b6d76; --live:#1d7a52; --warn:#8a5a00; }
* { box-sizing: border-box; }
`;

/** A host element with an open shadow root, in the extension's theme, styled with `css`. */
export function shadowHost(doc: Document, id: string, settings: Settings, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement('div');
  host.id = id;
  host.setAttribute('data-cyextv', '');
  host.dataset.theme = resolveTheme(settings.theme, doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = TOKENS + css;
  root.append(style);
  return { host, root };
}

export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

const NOTICE_ID = 'cyextv-notice';
const NOTICE_MS = 2200;
const NOTICE_CSS = `
:host { position: fixed; top: 64px; left: 50%; translate: -50% 0; z-index: 2147483000; pointer-events: none; }
.note { padding: 6px 12px; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 3px;
  box-shadow: 0 8px 24px rgba(0,0,0,.35); font: 600 13px/1.3 var(--font); animation: in .12s ease; }
@keyframes in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .note { animation: none; } }
`;
const noticeTimers = new WeakMap<Document, ReturnType<typeof setTimeout>>();

/** A short note at the top of the page (a keyboard shortcut's result), read out by screen readers. */
export function notice(doc: Document, settings: Settings, text: string): void {
  doc.getElementById(NOTICE_ID)?.remove();
  const { host, root } = shadowHost(doc, NOTICE_ID, settings, NOTICE_CSS);
  const note = el(doc, 'div', 'note', text);
  note.setAttribute('role', 'status');
  root.append(note);
  (doc.body ?? doc.documentElement).append(host);
  const before = noticeTimers.get(doc);
  if (before) clearTimeout(before);
  noticeTimers.set(
    doc,
    setTimeout(() => host.remove(), NOTICE_MS),
  );
}

/** A stylesheet of our own, by id, replaced when it is there already. */
export function styleSheet(doc: Document, id: string, css: string): HTMLStyleElement {
  const old = doc.getElementById(id);
  if (old instanceof HTMLStyleElement) {
    old.textContent = css;
    return old;
  }
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = css;
  (doc.head ?? doc.documentElement).append(style);
  return style;
}

/** One rule per selector (one a browser can't parse drops alone), each under `scope`. */
export function rules(scope: string, selectors: readonly string[], body: string): string {
  return selectors.map((s) => `${scope} ${s} { ${body} }`).join('\n');
}
