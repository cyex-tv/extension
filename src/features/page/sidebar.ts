// Side bar tweaks (Twitch): a stream thumbnail when the pointer rests on (or Tab reaches) a live
// channel, and a collapsed side bar that opens while the pointer is on it. The thumbnail is
// Twitch's public preview picture, an <img> like the ones Twitch draws itself: no fetch, no new
// host permission. Opening and closing the side bar is a click on Twitch's own arrow.
import { firstOf, loginFromPath } from '../../sites/index';
import type { Feature, FeatureContext } from '../types';
import { closestOf, el, part, shadowHost } from './ui';

export const PREVIEW_W = 320;
export const PREVIEW_H = 180;
/** How long the pointer rests on a channel before its thumbnail shows. */
export const PREVIEW_WAIT_MS = 300;
/** Twitch redraws the preview every few minutes; the address changes as often, so a new one is fetched. */
export const PREVIEW_BUCKET_MS = 5 * 60_000;
const LOGIN = /^[a-z0-9_]{2,25}$/;

/** Twitch's public preview picture for a live channel. */
export function previewUrl(login: string, now: number, w = PREVIEW_W, h = PREVIEW_H): string | null {
  const l = login.toLowerCase();
  if (!LOGIN.test(l)) return null;
  return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${l}-${w}x${h}.jpg?t=${Math.floor(now / PREVIEW_BUCKET_MS)}`;
}

/** A side bar card's channel when it is live (it shows a viewer count, not "Offline"), else null. */
export function liveCardLogin(card: Element): string | null {
  const login = loginFromPath((card.getAttribute('href') ?? '').split(/[?#]/)[0] ?? '');
  if (!login || !LOGIN.test(login)) return null;
  if (card.querySelector('.side-nav-card__avatar--offline')) return null;
  const status = card.querySelector('[data-a-target="side-nav-live-status"]');
  if (status && !/\d/.test(status.textContent ?? '')) return null;
  return login;
}

export const PREVIEW_ID = 'cyextv-side-preview';
const PREVIEW_CSS = `
:host { position: fixed; z-index: 2147483000; pointer-events: none; }
.card { width: ${PREVIEW_W + 2}px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--cx-r-s); overflow: hidden;
  box-shadow: var(--cx-lift); font: 12px/1.4 var(--font); color: var(--text); animation: in .12s ease; }
@keyframes in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } }
img { display: block; width: ${PREVIEW_W}px; height: ${PREVIEW_H}px; object-fit: cover; background: var(--elevated); }
.none { display: grid; place-items: center; height: ${PREVIEW_H}px; background: var(--elevated); color: var(--dim); }
.name { display: flex; align-items: center; gap: 6px; padding: 5px 8px; font-weight: 600; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--live); flex: none; }
`;

export function sidePreview(): Feature {
  let ctx: FeatureContext | null = null;
  let host: HTMLElement | null = null;
  let current: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const hide = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    host?.remove();
    host = null;
    current = null;
  };
  const cardOf = (target: EventTarget | null): Element | null => {
    if (!ctx || !(target instanceof Element)) return null;
    const list = ctx.site.page?.sideCard;
    return list ? closestOf(target, list) : null;
  };
  const show = (card: Element) => {
    timer = null;
    const c = ctx;
    if (!c || !card.isConnected) return;
    const login = liveCardLogin(card);
    const src = login ? previewUrl(login, c.now()) : null;
    if (!login || !src) return;
    host?.remove();
    const made = shadowHost(c.doc, PREVIEW_ID, c.settings, PREVIEW_CSS);
    const box = el(c.doc, 'div', 'card');
    box.setAttribute('role', 'tooltip');
    const img = el(c.doc, 'img', '');
    img.alt = '';
    img.width = PREVIEW_W;
    img.height = PREVIEW_H;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = src;
    // No picture: its place stays, so the note doesn't shrink away from the card it belongs to.
    img.addEventListener('error', () => img.replaceWith(el(c.doc, 'div', 'none', 'No preview')));
    const name = el(c.doc, 'div', 'name');
    name.append(el(c.doc, 'span', 'dot'), el(c.doc, 'span', '', `${login}, live`));
    box.append(img, name);
    made.root.append(box);
    // To the right of the side bar, level with the card; inside the window.
    const view = c.doc.defaultView;
    const side = (c.site.hide.sidebar ? firstOf(c.doc, c.site.hide.sidebar) : null) ?? card;
    const r = card.getBoundingClientRect();
    const right = side.getBoundingClientRect().right;
    const vh = view?.innerHeight ?? 800;
    made.host.style.left = `${Math.round(right + 8)}px`;
    made.host.style.top = `${Math.round(Math.max(4, Math.min(r.top, vh - PREVIEW_H - 40)))}px`;
    (c.doc.body ?? c.doc.documentElement).append(made.host);
    host = made.host;
  };
  const enter = (e: Event) => {
    const card = cardOf(e.target);
    if (!card) return;
    if (card === current) return;
    hide();
    current = card;
    timer = setTimeout(() => show(card), PREVIEW_WAIT_MS);
  };
  const leave = (e: Event) => {
    const card = cardOf(e.target);
    if (!card || card !== current) return;
    const to = (e as MouseEvent | FocusEvent).relatedTarget;
    if (to instanceof Node && card.contains(to)) return;
    hide();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (host || timer)) hide();
  };

  return {
    id: 'sidePreview',
    providedBy: ['7tv'],
    enabled: (s) => s.page?.sidePreview === true,
    start(c) {
      if (!c.site.page) return;
      ctx = c;
      c.doc.addEventListener('mouseover', enter, { passive: true });
      c.doc.addEventListener('mouseout', leave, { passive: true });
      c.doc.addEventListener('focusin', enter);
      c.doc.addEventListener('focusout', leave);
      c.doc.addEventListener('keydown', key);
      c.doc.addEventListener('scroll', hide, { passive: true, capture: true });
    },
    stop() {
      hide();
      const d = ctx?.doc;
      d?.removeEventListener('mouseover', enter);
      d?.removeEventListener('mouseout', leave);
      d?.removeEventListener('focusin', enter);
      d?.removeEventListener('focusout', leave);
      d?.removeEventListener('keydown', key);
      d?.removeEventListener('scroll', hide, { capture: true });
      ctx = null;
    },
  };
}

/** How long the pointer rests on the collapsed side bar before it opens, and is away before it closes. */
export const EXPAND_WAIT_MS = 300;
export const COLLAPSE_WAIT_MS = 400;

/**
 * "Expand on hover": the pointer resting on the collapsed side bar clicks Twitch's own arrow to
 * open it; leaving it clicks the arrow again, but only when we were the ones who opened it.
 */
export function sideExpand(): Feature {
  let ctx: FeatureContext | null = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let opened = false;

  const clear = () => {
    if (openTimer) clearTimeout(openTimer);
    if (closeTimer) clearTimeout(closeTimer);
    openTimer = closeTimer = null;
  };
  const inSide = (target: EventTarget | null): boolean => {
    if (!ctx || !(target instanceof Element)) return false;
    return !!closestOf(target, ctx.site.hide.sidebar ?? []);
  };
  const toggle = () => (ctx ? (part(ctx.site, ctx.doc, 'sideToggle') as HTMLElement | null) : null);
  const collapsed = () => (ctx ? !!part(ctx.site, ctx.doc, 'sideCollapsed') : false);

  const over = (e: Event) => {
    if (!ctx) return;
    if (!inSide(e.target)) return;
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = null;
    if (opened || openTimer || !collapsed()) return;
    openTimer = setTimeout(() => {
      openTimer = null;
      const b = toggle();
      if (!b || !collapsed()) return;
      b.click();
      opened = true;
    }, EXPAND_WAIT_MS);
  };
  const out = (e: Event) => {
    if (!ctx || !inSide(e.target)) return;
    const to = (e as MouseEvent).relatedTarget;
    if (inSide(to)) return;
    if (openTimer) clearTimeout(openTimer);
    openTimer = null;
    if (!opened || closeTimer) return;
    closeTimer = setTimeout(close, COLLAPSE_WAIT_MS);
  };
  const close = () => {
    closeTimer = null;
    if (!opened) return;
    opened = false;
    if (!collapsed()) toggle()?.click();
  };

  return {
    id: 'sideExpand',
    providedBy: ['7tv'],
    enabled: (s) => s.page?.sideExpand === true,
    start(c) {
      if (!c.site.page) return;
      ctx = c;
      c.doc.addEventListener('mouseover', over, { passive: true });
      c.doc.addEventListener('mouseout', out, { passive: true });
    },
    stop() {
      clear();
      if (opened) close();
      ctx?.doc.removeEventListener('mouseover', over);
      ctx?.doc.removeEventListener('mouseout', out);
      ctx = null;
    },
  };
}
