// Your own colour for someone's name (cyex deck's per-user colour), kept with your nicknames and
// notes on this device. It wins over the site's colour and readable colours, not over a paint.
import type { Feature, FeatureContext } from '../types';
import { type NotesStore, notes } from './notes';

const ATTR = 'data-cyextv-ucolor';
const STYLE_ID = 'cyextv-user-colors';
const CSS = `[${ATTR}]:not([data-cyextv-paint]){color:var(--cyextv-ucolor)!important}`;

/** Puts your colour on a name element, or takes it off (null). */
export function applyUserColor(name: HTMLElement, color: string | null): void {
  if (color) {
    name.setAttribute(ATTR, '');
    name.style.setProperty('--cyextv-ucolor', color);
  } else if (name.hasAttribute(ATTR)) {
    name.removeAttribute(ATTR);
    name.style.removeProperty('--cyextv-ucolor');
  }
}

export function userColors(store: NotesStore = notes): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let off: (() => void) | null = null;

  const apply = (message: Element) => {
    if (!ctx) return;
    const login = ctx.site.login(message);
    const name = ctx.site.nameElement(message);
    if (!login || !name) return;
    const color = store.get(ctx.site.platform, login)?.color || null;
    if (color || name.hasAttribute(ATTR)) applyUserColor(name, color);
  };

  return {
    id: 'userColors',
    // Cheap: one lookup per line, in the notes already loaded.
    enabled: () => true,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      // Notes load after the first lines are drawn, and change from the card or settings.
      off = store.subscribe(() => {
        if (ctx) for (const m of ctx.site.messages(ctx.doc)) apply(m);
      });
    },
    message(message) {
      apply(message);
    },
    stop() {
      off?.();
      off = null;
      ctx?.doc.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach((n) => applyUserColor(n, null));
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
