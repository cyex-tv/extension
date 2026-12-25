// Shared bits of the page features (player, side bar, drops, streamer mode): finding the site's
// page parts, one shared slow tick instead of an observer per feature, and the floating surfaces
// (stats overlay, side bar preview) in their own shadow roots, and the short notices.
import type { Settings } from '../../settings';
import { firstOf, type PagePart, type Site } from '../../sites/index';
import { siteLook } from '../../ui/site-tokens';
import { siteToast } from '../../ui/site-toast';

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

/** The shared site properties under the names our floating surfaces use. */
export const TOKENS = `
:host { all: initial; --surface:var(--cx-surface); --elevated:var(--cx-raised); --border:var(--cx-border); --text:var(--cx-text); --muted:var(--cx-muted); --dim:var(--cx-dim); --live:var(--cx-live); --warn:var(--cx-warn);
  --font:Inter,system-ui,sans-serif; --mono:'IBM Plex Mono',ui-monospace,'Cascadia Mono',monospace; }
* { box-sizing: border-box; }
`;

/** A host element with a closed shadow root, in the extension's theme, styled with `css`. */
export function shadowHost(doc: Document, id: string, settings: Settings, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement('div');
  host.id = id;
  host.setAttribute('data-cyextv', '');
  siteLook(doc, settings.theme);
  const root = host.attachShadow({ mode: 'closed' });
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

/** A short note (a keyboard shortcut's result), read out by screen readers. */
export function notice(doc: Document, settings: Settings, text: string): void {
  siteLook(doc, settings.theme);
  siteToast(doc, NOTICE_ID, text, { ms: NOTICE_MS });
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
