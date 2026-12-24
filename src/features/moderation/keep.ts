// Keep messages on clear chat: when a mod clears chat, the site takes every line away. We keep
// copies of what was on screen, faded, above the (now empty) list, under a "Chat was cleared"
// label, so a mod (or anyone) can still see what was said. The copies are ours; the site's own
// list is never touched. Told apart from the site pruning old lines (one or two at a time from
// the top) by every line going at once, and from a channel change by the lines being of the channel
// the address still names.
import { loginFromPath } from '../../sites/index';
import { slimScroll } from '../../ui/scrollbar';
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';

const KEPT = 'data-cyextv-cleared';
/** On what holds both the kept lines and a list that scrolls by itself (Kick's). */
const SHARED = 'data-cyextv-cleared-in';
/** At least this many lines must vanish at once for it to count as a clear. */
export const CLEAR_MIN = 3;
export const KEEP_MAX = 150;
/** Looks at the list (one every 2 s) after which lines still there in another channel are that channel's. */
const SETTLED = 5;
/** The block with the kept lines, and the channel it belongs to. */
const handover = new Handover<{ box: Element | null; channel: string }>();

const CSS = `[${KEPT}]{border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent);padding-bottom:4px;margin-bottom:4px}
[${KEPT}] .cyextv-cleared-label{padding:4px 10px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:color-mix(in srgb,currentColor 60%,transparent)}
[${KEPT}]>:not(.cyextv-cleared-label){opacity:.55}
[${KEPT}] [data-cyextv-mod],[${KEPT}] .cyextv-mod-slide{display:none!important}
[${SHARED}]{display:flex;flex-direction:column}
[${SHARED}]>[${KEPT}]{flex:none;box-sizing:border-box;max-height:40%;overflow-y:auto;overscroll-behavior:contain;padding-block:0 4px}
[${SHARED}]>[${KEPT}]+*{flex:1 1 0;height:auto;min-height:0}
[${KEPT}] .cyextv-cleared-label{display:flex;align-items:center;gap:8px}
[${SHARED}] .cyextv-cleared-label{position:sticky;top:0;z-index:1;padding-inline:12px;background:var(--cx-well)}
[${KEPT}] .cyextv-cleared-hide{all:unset;margin-inline-start:auto;padding:2px 6px;border-radius:var(--cx-r-c);cursor:pointer;text-decoration:underline}
[${KEPT}] .cyextv-cleared-hide:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
[${KEPT}] .cyextv-cleared-hide:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
[${KEPT}] .cyextv-cleared-hide:active{opacity:.6}
${slimScroll(`[${SHARED}]>[${KEPT}]`)}`;

export function keepOnClear(): Feature {
  let ctx: FeatureContext | null = null;
  let observer: MutationObserver | null = null;
  let watched: Element | null = null;
  let style: HTMLStyleElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  /** The channel the lines in the list are of: still the old one while an old list stands in a new channel. */
  let of = '';
  let elsewhere = 0;
  /** The channel the kept lines are of. */
  let channel = '';

  const here = () => ctx?.doc.defaultView?.location.pathname ?? '';
  const channelHere = () => loginFromPath(here()) ?? here();

  function drop() {
    ctx?.doc.querySelectorAll(`[${KEPT}]`).forEach((n) => n.remove());
    ctx?.doc.querySelectorAll(`[${SHARED}]`).forEach((n) => n.removeAttribute(SHARED));
  }

  /**
   * Puts the kept lines above the list. Twitch's list is in a scroller, so they scroll away with it.
   * Kick's list scrolls by itself and draws only the rows in view: lines above it would push it out
   * of the window, so there they share the room and can be put away.
   */
  function place(box: Element) {
    if (!ctx || !watched) return;
    watched.before(box);
    const shares = ctx.site.chatScroller?.(ctx.doc) === watched;
    watched.parentElement?.toggleAttribute(SHARED, shares);
    // One kept over a settings change still has the button of the run before, which does nothing any more.
    box.querySelector('.cyextv-cleared-hide')?.remove();
    if (!shares) return;
    const hide = ctx.doc.createElement('button');
    hide.type = 'button';
    hide.className = 'cyextv-cleared-hide';
    hide.textContent = 'Hide';
    hide.addEventListener('click', () => {
      drop();
      channel = '';
    });
    box.querySelector('.cyextv-cleared-label')?.append(hide);
  }

  /** The chat lines in something taken off the page. Kick's rows are known by the list around them, which is gone by then. */
  function linesOf(n: Element): Element[] {
    if (ctx!.site.platform !== 'kick') return ctx!.site.messages(n);
    return n.matches('[data-index]') ? [n] : [...n.querySelectorAll('[data-index]')];
  }

  function cleared(records: MutationRecord[]) {
    if (!ctx || !watched) return;
    const gone: Element[] = [];
    for (const r of records) for (const n of r.removedNodes) if (n instanceof Element && !n.hasAttribute(KEPT)) gone.push(...linesOf(n));
    const from = of;
    const left = from !== channelHere();
    if (gone.length < (left ? 1 : CLEAR_MIN) || ctx.site.messages(watched).length > 0) return;
    // Empty: the next line says whose list it is.
    of = '';
    if (left) return;
    const d = ctx.doc;
    let box = d.querySelector(`[${KEPT}]`);
    if (box && channel !== from) {
      box.remove();
      box = null;
    }
    if (!box) {
      box = d.createElement('div');
      box.setAttribute(KEPT, '');
      box.setAttribute('data-cyextv', '');
      const label = d.createElement('div');
      label.className = 'cyextv-cleared-label';
      label.textContent = 'Chat was cleared. Kept here, only for you';
      box.append(label);
      place(box);
      channel = from;
    }
    for (const msg of gone) {
      const copy = msg.cloneNode(true) as HTMLElement;
      // Kick's name is a button, and its rows are placed by hand: here they follow each other.
      const name = ctx.site.nameElement(copy);
      if (name?.matches('button')) {
        const plain = d.createElement('span');
        plain.className = name.className;
        plain.style.cssText = name.style.cssText;
        plain.textContent = name.textContent;
        name.replaceWith(plain);
      }
      if (copy.hasAttribute('data-index')) {
        copy.style.position = 'static';
        copy.style.transform = 'none';
      }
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
    // The latest are what was being read.
    const scroller = watched.parentElement?.hasAttribute(SHARED) ? box : ctx.site.chatScroller?.(d);
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  function watch() {
    if (!ctx) return;
    if (channel && channel !== channelHere()) {
      drop();
      channel = '';
    }
    const list = ctx.site.chatList(ctx.doc);
    if (list !== watched) {
      observer?.disconnect();
      watched = list;
      of = '';
      if (list) observer?.observe(list, { childList: true, subtree: true });
    }
    elsewhere = of && of !== channelHere() ? elsewhere + 1 : 0;
    if (list && (!of || elsewhere >= SETTLED) && ctx.site.messages(list).length) of = channelHere();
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
      if (left?.box && watched && left.channel === channelHere()) {
        place(left.box);
        channel = left.channel;
      }
      timer = setInterval(watch, 2000);
    },
    message() {
      if (!watched?.isConnected) watch();
      of ||= channelHere();
    },
    stop() {
      if (!ctx) return;
      // Off the page while the rest stops, so nothing is tidied out of the copies.
      handover.leave({ box: ctx.doc.querySelector(`[${KEPT}]`), channel });
      channel = '';
      drop();
      observer?.disconnect();
      observer = null;
      watched = null;
      of = '';
      if (timer) clearInterval(timer);
      timer = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
