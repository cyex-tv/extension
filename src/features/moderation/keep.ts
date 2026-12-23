// Keep messages on clear chat: when a mod clears chat, the site takes every line away. We keep
// copies of what was on screen, faded, above the (now empty) list, under a "Chat was cleared"
// label, so a mod (or anyone) can still see what was said. The copies are ours; the site's own
// list is never touched. Told apart from the site pruning old lines (one or two at a time from
// the top) by every line going at once, and from a channel change by the address staying the same.
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';

const KEPT = 'data-cyextv-cleared';
/** At least this many lines must vanish at once for it to count as a clear. */
export const CLEAR_MIN = 3;
export const KEEP_MAX = 150;
/** The block with the kept lines, and the address it belongs to. */
const handover = new Handover<{ box: Element | null; path: string }>();

const CSS = `[${KEPT}]{opacity:.55;border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent);padding-bottom:4px;margin-bottom:4px}
[${KEPT}] .cyextv-cleared-label{padding:4px 10px;font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.8}
[${KEPT}] [data-cyextv-mod],[${KEPT}] .cyextv-mod-slide{display:none!important}`;

export function keepOnClear(): Feature {
  let ctx: FeatureContext | null = null;
  let observer: MutationObserver | null = null;
  let watched: Element | null = null;
  let style: HTMLStyleElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let path = '';

  const here = () => ctx?.doc.defaultView?.location.pathname ?? '';

  function cleared(records: MutationRecord[]) {
    if (!ctx || !watched) return;
    if (here() !== path) {
      path = here();
      return;
    }
    const gone: Element[] = [];
    for (const r of records) for (const n of r.removedNodes) if (n instanceof Element && !n.hasAttribute(KEPT)) gone.push(...ctx.site.messages(n));
    if (gone.length < CLEAR_MIN || ctx.site.messages(watched).length > 0) return;
    const d = ctx.doc;
    let box = d.querySelector(`[${KEPT}]`);
    if (!box || !box.isConnected) {
      box = d.createElement('div');
      box.setAttribute(KEPT, '');
      box.setAttribute('data-cyextv', '');
      const label = d.createElement('div');
      label.className = 'cyextv-cleared-label';
      label.textContent = 'Chat was cleared. Kept here, only for you';
      box.append(label);
      watched.before(box);
    }
    for (const msg of gone) {
      const copy = msg.cloneNode(true) as Element;
      // A copy is only to read: no ids that could clash, no buttons.
      copy.removeAttribute('id');
      // Nor anything that makes it look like a live chat line to us or the site.
      for (const el of [copy, ...copy.querySelectorAll('[data-a-target="chat-line-message"], [data-index]')]) {
        el.removeAttribute('data-a-target');
        el.removeAttribute('data-index');
        el.removeAttribute('data-cyextv-uid');
      }
      copy.querySelectorAll('button, [data-cyextv-mod]').forEach((b) => b.remove());
      box.append(copy);
    }
    const lines = [...box.children].slice(1);
    for (const old of lines.slice(0, Math.max(0, lines.length - KEEP_MAX))) old.remove();
  }

  function watch() {
    if (!ctx) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list === watched) return;
    observer?.disconnect();
    watched = list;
    path = here();
    if (list) observer?.observe(list, { childList: true, subtree: true });
  }

  return {
    id: 'keepOnClear',
    enabled: (s) => s.mod.keepOnClear,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-keepOnClear';
      style.textContent = CSS;
      c.doc.head.append(style);
      observer = new MutationObserver((records) => cleared(records));
      watch();
      const left = handover.take();
      // Kept over a settings change, not into another channel.
      if (left?.box && left.path === path) watched?.before(left.box);
      timer = setInterval(watch, 2000);
    },
    message() {
      if (!watched?.isConnected) watch();
    },
    stop() {
      if (!ctx) return;
      // Off the page while the rest stops, so nothing is tidied out of the copies.
      handover.leave({ box: ctx.doc.querySelector(`[${KEPT}]`), path });
      ctx.doc.querySelectorAll(`[${KEPT}]`).forEach((n) => n.remove());
      observer?.disconnect();
      observer = null;
      watched = null;
      if (timer) clearInterval(timer);
      timer = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
