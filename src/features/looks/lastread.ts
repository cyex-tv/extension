// Marks the last message seen when you leave the tab, so you can find your place on return.
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';

const ATTR = 'data-cyextv-lastread';
/** The marked line. */
const handover = new Handover<Element | null>();
// Neutral, so it doesn't read as a mention or a warning; four times as strong as alternating lines.
const CSS = `[${ATTR}]{background:color-mix(in srgb,currentColor 16%,transparent)}@media (forced-colors:active){[${ATTR}]{outline:1px solid Highlight;outline-offset:-1px}}`;

export function lastRead(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let marked: Element | null = null;
  const clear = () => {
    marked?.removeAttribute(ATTR);
    marked = null;
  };
  const last = () => (ctx ? (ctx.site.messages(ctx.doc).at(-1) ?? null) : null);
  const leave = () => {
    const m = last();
    clear();
    if (m) {
      m.setAttribute(ATTR, '');
      marked = m;
    }
  };
  // Nothing new arrived while away: no mark.
  const back = () => {
    if (marked && marked === last()) clear();
  };
  const onVisibility = () => (ctx?.doc.hidden ? leave() : back());
  return {
    id: 'lastRead',
    enabled: (s) => s.chat.lastRead,
    start(c) {
      ctx = c;
      marked = handover.take();
      marked?.setAttribute(ATTR, '');
      style = c.doc.createElement('style');
      style.id = 'cyextv-lastRead';
      style.textContent = CSS;
      c.doc.head.append(style);
      c.doc.addEventListener('visibilitychange', onVisibility);
      c.doc.defaultView?.addEventListener('blur', leave);
      c.doc.defaultView?.addEventListener('focus', back);
    },
    stop() {
      if (!ctx) return;
      handover.leave(marked);
      ctx?.doc.removeEventListener('visibilitychange', onVisibility);
      ctx?.doc.defaultView?.removeEventListener('blur', leave);
      ctx?.doc.defaultView?.removeEventListener('focus', back);
      clear();
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((e) => e.removeAttribute(ATTR));
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
