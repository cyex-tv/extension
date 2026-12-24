// Marks the last message seen when you leave the tab, so you can find your place on return.
import { idOf } from '../by-id';
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';

const ATTR = 'data-cyextv-lastread';
/** The marked line, and its message's ID (Kick makes its rows anew). */
const handover = new Handover<{ marked: Element | null; id: string | null }>();
// Neutral, so it doesn't read as a mention or a warning; four times as strong as alternating lines.
const CSS = `[${ATTR}]{background:color-mix(in srgb,currentColor 16%,transparent)}@media (forced-colors:active){[${ATTR}]{outline:1px solid Highlight;outline-offset:-1px}}`;

export function lastRead(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let marked: Element | null = null;
  let id: string | null = null;
  const clear = () => {
    marked?.removeAttribute(ATTR);
    marked = id = null;
  };
  const last = () => (ctx ? (ctx.site.messages(ctx.doc).at(-1) ?? null) : null);
  const leave = () => {
    const m = last();
    clear();
    if (m) {
      m.setAttribute(ATTR, '');
      marked = m;
      id = idOf(ctx!.site, m);
    }
  };
  // Nothing new arrived while away: no mark.
  const back = () => {
    const m = last();
    if (marked && m && (marked === m || (id && id === idOf(ctx!.site, m)))) clear();
  };
  const onVisibility = () => (ctx?.doc.hidden ? leave() : back());
  return {
    id: 'lastRead',
    enabled: (s) => s.chat.lastRead,
    start(c) {
      ctx = c;
      ({ marked, id } = handover.take() ?? { marked: null, id: null });
      marked?.setAttribute(ATTR, '');
      style = c.doc.createElement('style');
      style.id = 'cyextv-lastRead';
      style.textContent = CSS;
      c.doc.head.append(style);
      c.doc.addEventListener('visibilitychange', onVisibility);
      c.doc.defaultView?.addEventListener('blur', leave);
      c.doc.defaultView?.addEventListener('focus', back);
    },
    message(message) {
      if (!ctx || !id || message === marked || idOf(ctx.site, message) !== id) return;
      marked?.removeAttribute(ATTR);
      marked = message;
      message.setAttribute(ATTR, '');
    },
    stop() {
      if (!ctx) return;
      handover.leave({ marked, id });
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
