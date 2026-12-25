// A styled card instead of the native title tooltip on our emotes. The title text is moved to
// data-cyextv-tip on hover so the native one never shows; the card is built from the data
// attributes `emoteElement` sets (name, owner, provider, biggest image).
import { EMOTE_CLASS } from '../../chat/render';
import type { Feature } from '../types';

const PROVIDER_NAME: Record<string, string> = { twitch: 'Twitch', kick: 'Kick', cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };
const GAP = 8;
/** An emote that moved further than this (px) is no longer under the pointer. */
const MOVED = 12;

export const CSS = `
.cyextv-tip { position: fixed; z-index: 2147483000; pointer-events: none; box-sizing: border-box; overflow:hidden; width:max-content; max-width: min(260px, 100vw - 8px); padding: 8px;
  background: var(--cx-surface); color: var(--cx-text); border: 1px solid var(--cx-border); border-radius: var(--cx-r-s); box-shadow: var(--cx-lift);
  font: 12px/1.4 Inter,system-ui,sans-serif; opacity: 0; transition: opacity 120ms linear; }
.cyextv-tip[data-shown] { opacity: 1; }
.cyextv-tip img { display: block; max-height: 112px; max-width: 100%; width: auto; height: auto; margin: 0 0 6px; }
.cyextv-tip-name { font-weight: 600; overflow-wrap: anywhere; }
.cyextv-tip-by { color: var(--cx-dim); overflow-wrap: anywhere; }
.cyextv-tip-part + .cyextv-tip-part { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--cx-border); }
@media (prefers-reduced-motion: reduce) { .cyextv-tip { transition: none; } }
`;

type Part = { name: string; provider: string; owner: string; event: string; big: string };

/** What to show: the emote, then each zero-width overlay. */
export function partsOf(emote: HTMLElement): Part[] {
  const read = (el: HTMLElement): Part => ({ name: el.dataset.name ?? '', provider: el.dataset.provider ?? '', owner: el.dataset.owner ?? '', event: el.dataset.event ?? '', big: el.dataset.big ?? '' });
  const parts = [read(emote)];
  for (const o of emote.querySelectorAll<HTMLElement>('img.cyextv-over')) parts.push(read(o));
  return parts.filter((p) => p.name);
}

/** Where the card goes: centred above the emote, flipped below when it doesn't fit, kept in view. */
export function place(anchor: DOMRect, card: { width: number; height: number }, view: { width: number; height: number }, gap = GAP): { left: number; top: number } {
  let top = anchor.top - card.height - gap;
  if (top < 4) top = anchor.bottom + gap;
  if (top + card.height > view.height - 4) top = Math.max(4, view.height - card.height - 4);
  let left = anchor.left + anchor.width / 2 - card.width / 2;
  left = Math.min(Math.max(4, left), Math.max(4, view.width - card.width - 4));
  return { left, top };
}

export function preview(doc: Document, target: HTMLElement, el: HTMLElement) {
  const parts = partsOf(target);
  for (const p of parts) {
    const part = doc.createElement('div');
    part.className = 'cyextv-tip-part';
    if (p.big) {
      const img = doc.createElement('img');
      img.referrerPolicy = 'no-referrer';
      img.src = p.big;
      img.alt = '';
      part.append(img);
    }
    const name = doc.createElement('div');
    name.className = 'cyextv-tip-name';
    name.textContent = p.name;
    const by = doc.createElement('div');
    by.className = 'cyextv-tip-by';
    by.textContent = (p.event ? `Event: ${p.event}` : (PROVIDER_NAME[p.provider] ?? p.provider)) + (p.owner ? ` · by ${p.owner}` : '');
    part.append(name, by);
    el.append(part);
  }
  const mods = target.dataset.modNames;
  if (mods) {
    const line = doc.createElement('div');
    line.className = 'cyextv-tip-by';
    line.textContent = mods;
    el.append(line);
  }
}

/** The preview, close to its emote: centred above it, below when there is no room. Placed again when its pictures arrive. */
export function above(el: HTMLElement, target: HTMLElement) {
  const { innerWidth: width, innerHeight: height } = el.ownerDocument.defaultView!;
  const at = place(target.getBoundingClientRect(), el.getBoundingClientRect(), { width, height });
  el.style.left = at.left + 'px';
  el.style.top = at.top + 'px';
}

/** The card, right next to its emote and never over it: on its right, else its left, else above or below. */
export function beside(el: HTMLElement, target: HTMLElement) {
  const { innerWidth: width, innerHeight: height } = el.ownerDocument.defaultView!;
  const anchor = target.getBoundingClientRect();
  el.style.maxHeight = Math.max(0, height - 8) + 'px';
  const box = el.getBoundingClientRect();
  const left = anchor.left - GAP - box.width;
  const right = anchor.right + GAP;
  const fitsRight = right + box.width <= width - 4;
  if (fitsRight || left >= 4) {
    el.style.left = (fitsRight ? right : left) + 'px';
    el.style.top = Math.max(4, Math.min(height - 4 - box.height, anchor.top + (anchor.height - box.height) / 2)) + 'px';
    return;
  }
  const over = anchor.top - GAP - 4;
  const under = height - anchor.bottom - GAP - 4;
  const h = Math.max(0, Math.min(box.height, Math.max(over, under)));
  el.style.maxHeight = h + 'px';
  el.style.left = place(anchor, box, { width, height }).left + 'px';
  el.style.top = (over >= h ? anchor.top - GAP - h : anchor.bottom + GAP) + 'px';
}

export function richTooltips(): Feature {
  let style: HTMLStyleElement | null = null;
  let card: HTMLElement | null = null;
  let shown: { target: HTMLElement; top: number; left: number; x: number; y: number } | null = null;
  let remove: (() => void) | null = null;
  let docRef: Document | null = null;
  return {
    id: 'richTooltips',
    enabled: (s) => s.chat.richTooltips && s.tooltips,
    start(ctx) {
      const doc = ctx.doc;
      docRef = doc;
      style = doc.createElement('style');
      style.id = 'cyextv-richTooltips';
      style.textContent = CSS;
      (doc.head ?? doc.documentElement).append(style);

      const hide = () => {
        card?.remove();
        card = null;
        shown = null;
      };
      const position = () => {
        if (!card || !shown) return;
        above(card, shown.target);
        const { top, left } = shown.target.getBoundingClientRect();
        Object.assign(shown, { top, left });
      };
      const quiet = (target: HTMLElement) => {
        if (!target.title) return;
        target.dataset.cyextvTip = target.title;
        target.removeAttribute('title');
      };
      /** The same emote on a row the site made anew (Kick) under the resting pointer: the card stays. */
      const same = (target: HTMLElement | null | undefined): boolean => {
        if (!card || !shown || shown.target.isConnected || !target) return false;
        const [a, b] = [shown.target.dataset, target.dataset];
        if (a.id !== b.id || a.provider !== b.provider || a.name !== b.name) return false;
        quiet(target);
        shown.target = target;
        position();
        return true;
      };
      // New lines scroll chat too, and a held chat is put back at once: only an emote that left goes.
      const scrolled = () => {
        if (!card || !shown) return;
        if (!shown.target.isConnected) {
          if (!same(doc.elementFromPoint?.(shown.x, shown.y)?.closest<HTMLElement>(`.${EMOTE_CLASS}`))) hide();
          return;
        }
        const now = shown.target.getBoundingClientRect();
        if (Math.abs(now.top - shown.top) > MOVED || Math.abs(now.left - shown.left) > MOVED) hide();
      };
      const over = (e: Event) => {
        const target = e.target instanceof Element ? e.target.closest<HTMLElement>(`.${EMOTE_CLASS}`) : null;
        if (!target || doc.querySelector('.cyextv-emote-card')) return;
        if (same(target)) return;
        quiet(target);
        if (!target.dataset.name) return;
        hide();
        const el = doc.createElement('div');
        el.className = 'cyextv-tip';
        el.setAttribute('role', 'tooltip');
        preview(doc, target, el);
        doc.body.append(el);
        card = el;
        const { clientX: x = 0, clientY: y = 0 } = e as MouseEvent;
        shown = { target, top: 0, left: 0, x, y };
        el.addEventListener('load', position, true);
        position();
        el.dataset.shown = '';
      };
      const out = (e: Event) => {
        if (e.target instanceof Element && e.target.closest(`.${EMOTE_CLASS}`)) hide();
      };
      doc.defaultView?.addEventListener('resize', hide);
      doc.addEventListener('mouseover', over);
      doc.addEventListener('mouseout', out);
      doc.addEventListener('scroll', scrolled, true);
      remove = () => {
        doc.defaultView?.removeEventListener('resize', hide);
        doc.removeEventListener('mouseover', over);
        doc.removeEventListener('mouseout', out);
        doc.removeEventListener('scroll', scrolled, true);
        hide();
      };
    },
    stop() {
      // Titles moved aside on hover go back.
      docRef?.querySelectorAll<HTMLElement>('[data-cyextv-tip]').forEach((el) => {
        if (!el.title) el.title = el.dataset.cyextvTip ?? '';
        delete el.dataset.cyextvTip;
      });
      docRef = null;
      remove?.();
      remove = null;
      style?.remove();
      style = null;
    },
  };
}
