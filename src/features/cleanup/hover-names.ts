// The name of a badge we drew, in a small label like the site's own badge label, and the name of
// a chatter's paint, drawn in that paint. Just the name: no provider, no description.
import type { Feature } from '../types';
import { place } from './rich-tooltips';

const BADGE = '.cyextv-badges > img';
const PAINTED = '[data-cyextv-paint]';
const GAP = 6;
/** What pointed at moved further than this (px) is no longer under the pointer. */
const MOVED = 12;
/** What makes up a paint on a name (app.ts, `applyPaint`). */
const PAINT = ['background-image', 'background-size', 'background-repeat', '-webkit-background-clip', 'background-clip', '-webkit-text-fill-color', 'filter'];

export const CSS = `
.cyextv-hover-name{position:fixed;z-index:2147483000;pointer-events:none;box-sizing:border-box;width:max-content;max-width:min(300px,100vw - 8px);padding:4px 8px;border-radius:min(var(--cx-r-c),4px);
font:600 13px/1.3 Inter,system-ui,sans-serif;overflow-wrap:anywhere;text-align:center}
.cyextv-hover-name[data-of="badge"]{background:#fff;color:#0e0e10}
html[data-cyextv-theme="light"] .cyextv-hover-name[data-of="badge"]{background:#1e1f23;color:#fff}
.cyextv-hover-name[data-of="badge"]::after{content:"";position:absolute;left:calc(var(--cyextv-at) - 4px);top:100%;margin-top:-4px;width:8px;height:8px;background:inherit;transform:rotate(45deg)}
.cyextv-hover-name[data-of="badge"][data-below]::after{top:0}
.cyextv-hover-name[data-of="paint"]{background:var(--cx-raised);border:1px solid var(--cx-border);box-shadow:var(--cx-lift)}
@media (forced-colors:active){.cyextv-hover-name{border:1px solid CanvasText}}
`;

/** Kick's own badge label is a little larger than Twitch's. */
export const KICK_CSS = `
.cyextv-hover-name[data-of="badge"]{padding:8px;border-radius:min(var(--cx-r-s),8px);font:500 14px/20px Inter,"Inter Fallback",system-ui,sans-serif;box-shadow:0 4px 32px rgb(9 11 15/.3)}
`;

export function hoverNames(): Feature {
  let stop: (() => void) | null = null;
  return {
    id: 'hoverNames',
    enabled: (s) => s.tooltips,
    start(ctx) {
      const { doc } = ctx;
      const view = doc.defaultView!;
      const style = doc.createElement('style');
      style.id = 'cyextv-hoverNames';
      style.textContent = CSS + (ctx.site.platform === 'kick' ? KICK_CSS : '');
      (doc.head ?? doc.documentElement).append(style);
      let tip: HTMLElement | null = null;
      let shown: { target: HTMLElement; top: number; left: number } | null = null;
      const hide = () => {
        tip?.remove();
        tip = shown = null;
      };
      const over = (e: Event) => {
        const target = e.target instanceof Element ? e.target.closest<HTMLElement>(`${BADGE}, ${PAINTED}`) : null;
        if (target && target === shown?.target) return;
        hide();
        if (!target) return;
        const badge = target instanceof view.HTMLImageElement;
        const name = badge ? target.alt : target.dataset.cyextvPaintName?.replace(/ \([^()]*\)$/, '');
        if (!name) return;
        tip = doc.createElement('div');
        tip.className = 'cyextv-hover-name';
        tip.dataset.of = badge ? 'badge' : 'paint';
        tip.setAttribute('role', 'tooltip');
        const label = doc.createElement('span');
        label.textContent = name;
        if (!badge) {
          for (const p of PAINT) label.style.setProperty(p, target.style.getPropertyValue(p));
          label.style.color = view.getComputedStyle(target).color;
        }
        tip.append(label);
        doc.body.append(tip);
        const rect = target.getBoundingClientRect();
        const size = tip.getBoundingClientRect();
        const window = { width: view.innerWidth, height: view.innerHeight };
        const at = place(rect, size, window, GAP);
        // A paint's name goes under the name, as in cyex deck. On Kick the site's own title comes up there.
        if (!badge && ctx.site.platform !== 'kick' && rect.bottom + GAP + size.height <= window.height - 4) at.top = rect.bottom + GAP;
        tip.style.left = at.left + 'px';
        tip.style.top = at.top + 'px';
        tip.style.setProperty('--cyextv-at', rect.left + rect.width / 2 - at.left + 'px');
        if (at.top > rect.top) tip.dataset.below = '';
        shown = { target, top: rect.top, left: rect.left };
      };
      const out = (e: Event) => {
        if (!shown || (e as MouseEvent).relatedTarget instanceof Node && shown.target.contains((e as MouseEvent).relatedTarget as Node)) return;
        hide();
      };
      // New lines scroll chat too, and a held chat is put back at once: only what really left goes.
      const scrolled = () => {
        if (!shown) return;
        const now = shown.target.getBoundingClientRect();
        if (!shown.target.isConnected || Math.abs(now.top - shown.top) > MOVED || Math.abs(now.left - shown.left) > MOVED) hide();
      };
      doc.addEventListener('mouseover', over);
      doc.addEventListener('mouseout', out);
      doc.addEventListener('scroll', scrolled, true);
      doc.addEventListener('mousedown', hide, true);
      view.addEventListener('resize', hide);
      stop = () => {
        doc.removeEventListener('mouseover', over);
        doc.removeEventListener('mouseout', out);
        doc.removeEventListener('scroll', scrolled, true);
        doc.removeEventListener('mousedown', hide, true);
        view.removeEventListener('resize', hide);
        hide();
        style.remove();
      };
    },
    stop() {
      stop?.();
      stop = null;
    },
  };
}
