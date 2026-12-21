// Pause chat (cyex deck's "Pause on hover" and "Pause while holding"): chat stops moving while the
// pointer is over it or a key is held, and a pill says how many lines came in meanwhile. Twitch's
// list is never touched: the scroll position is pinned instead. Twitch scrolls to the bottom when
// a line comes in; we put the view back where it was (by the line that was at the top, so lines
// the site trims above don't shift it), and Twitch, seeing the view off the bottom, holds its own
// auto-scroll as if you had scrolled up. Moving on scrolls back to the bottom, and Twitch follows
// live chat again. Your own scrolling while paused is left alone, and then nothing jumps back.
//
// Other features pause too through `holdChat` (a selected line, say).
import type { Feature, FeatureContext } from '../types';

const PILL = 'cyextv-paused';
const ATTR = 'data-cyextv-paused';
const STYLE_ID = 'cyextv-pause';
/** Scrolling by the user (wheel, keys, touch) counts for this long after the input. */
export const USER_SCROLL_MS = 300;
/** Closer to the bottom than this counts as at the bottom (following live chat). */
export const AT_BOTTOM_PX = 30;

const CSS = `
.${PILL}{position:sticky;bottom:0;height:0;display:flex;align-items:flex-start;justify-content:center;z-index:3;pointer-events:none}
.chat-list--default > .${PILL}{position:absolute;inset:auto 0 0}
.${PILL}>button{pointer-events:auto;transform:translateY(calc(-100% - 8px));padding:4px 10px;border:0;border-radius:3px;font:600 12px/1.4 system-ui;white-space:nowrap;color:#fff;background:rgba(20,20,22,.88);box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:pointer}
.${PILL}>button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
html[${ATTR}] :is(.chat-paused-footer,[data-a-target="chat-paused-footer"],[class*="chat-paused-footer"]){display:none!important}
`;

const KEY_NAMES = { ctrl: 'Control', alt: 'Alt', shift: 'Shift' } as const;

/** The pill's words for `n` lines that came in while paused. */
export function pausedText(n: number): string {
  if (n <= 0) return 'Chat paused';
  return n === 1 ? '1 new message' : `${n > 999 ? '999+' : n} new messages`;
}

type Control = { set(reason: string, on: boolean): void };
let current: Control | null = null;

/** Pauses chat for `reason` (or lets it go); nothing happens while the pause feature is off. */
export function holdChat(reason: string, on: boolean): void {
  current?.set(reason, on);
}

export function chatPause(): Feature {
  let ctx: FeatureContext | null = null;
  const reasons = new Set<string>();
  let box: HTMLElement | null = null;
  let pinned = false;
  let savedTop = 0;
  let anchor: HTMLElement | null = null;
  let anchorTop = 0;
  let userUntil = 0;
  let userMoved = false;
  let count = 0;
  let pendingPin = false;
  let nextLookup = 0;
  let retryHover = 0;
  let pill: HTMLElement | null = null;
  let stillTimer: ReturnType<typeof setTimeout> | null = null;
  /** The pill was clicked: hover doesn't pause again until the pointer leaves chat. */
  let hoverOff = false;
  let style: HTMLStyleElement | null = null;

  const now = () => ctx?.now() ?? Date.now();

  /** The line at the top of the view, and where it is. */
  const anchorIn = (b: HTMLElement): HTMLElement | null => {
    const list = ctx?.site.chatList(ctx.doc);
    if (!list) return null;
    const history = list.previousElementSibling;
    if (history?.classList.contains('cyextv-history') && history.getBoundingClientRect().bottom > b.getBoundingClientRect().top)
      return list as HTMLElement;
    for (const m of ctx!.site.messages(list)) {
      const el = m as HTMLElement;
      if (el.offsetTop + el.offsetHeight > b.scrollTop) return el;
    }
    return null;
  };

  const pin = () => {
    if (!box || !pinned) return;
    // The top line moved (lines trimmed above it): follow it, so the view shows the same lines.
    const shift = anchor?.isConnected ? anchor.offsetTop - anchorTop : 0;
    const target = savedTop + shift;
    if (box.scrollTop !== target) box.scrollTop = target;
  };

  const remember = () => {
    if (!box) return;
    savedTop = box.scrollTop;
    anchor = anchorIn(box);
    anchorTop = anchor?.offsetTop ?? 0;
  };

  const onScroll = () => {
    if (!pinned || !box) return;
    if (now() < userUntil) {
      // The user scrolls: that's where they want to be now.
      userMoved = true;
      remember();
      return;
    }
    pin();
  };
  const onUser = (e: Event) => {
    // A click inside chat (a name, a button) isn't scrolling; one on the scroll bar itself is.
    if (e.type === 'pointerdown' && e.target !== box) return;
    userUntil = now() + USER_SCROLL_MS;
  };

  const drawPill = () => {
    if (!ctx || !pinned) return;
    if (pill?.isConnected) { pill.firstElementChild!.textContent = pausedText(count); return; }
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return;
    if (!pill) {
      pill = ctx.doc.createElement('div');
      pill.className = PILL;
      pill.setAttribute('data-cyextv', '');
      const b = ctx.doc.createElement('button');
      b.type = 'button';
      b.title = 'Back to live chat';
      b.addEventListener('click', (e) => {
        e.preventDefault();
        resume(true);
      });
      pill.append(b);
    }
    const viewport = box?.closest('.chat-list--default');
    if (viewport && viewport !== box) viewport.append(pill);
    else list.after(pill);
    pill.firstElementChild!.textContent = pausedText(count);
  };

  const begin = () => {
    if (!ctx || pinned) return;
    box = ctx.site.chatScroller?.(ctx.doc) ?? null;
    if (!box) return;
    // Already scrolled up: the site holds chat itself; nothing to pin.
    if (box.scrollHeight - box.scrollTop - box.clientHeight > AT_BOTTOM_PX) return;
    pinned = true;
    userMoved = false;
    count = 0;
    remember();
    box.addEventListener('scroll', onScroll, { passive: true });
    for (const e of ['wheel', 'touchmove', 'keydown', 'pointerdown']) box.addEventListener(e, onUser, { passive: true });
    ctx.doc.documentElement.setAttribute(ATTR, '');
    drawPill();
  };

  const end = () => {
    if (!pinned) return;
    pinned = false;
    if (box) {
      box.removeEventListener('scroll', onScroll);
      for (const e of ['wheel', 'touchmove', 'keydown', 'pointerdown']) box.removeEventListener(e, onUser);
      // Back to live chat, unless the user scrolled somewhere on purpose.
      if (!userMoved) box.scrollTop = box.scrollHeight;
    }
    ctx?.doc.documentElement.removeAttribute(ATTR);
    pill?.remove();
    anchor = null;
    count = 0;
  };

  const set = (reason: string, on: boolean) => {
    if (on) reasons.add(reason);
    else reasons.delete(reason);
    if (reasons.size && !pinned) begin();
    else if (!reasons.size && pinned) end();
  };

  // Hover: over the chat's scroll area.
  const inChat = (t: EventTarget | null) => {
    if (!ctx || !(t instanceof Node)) return false;
    if (!box?.isConnected) {
      // Browse pages often have no chat. Avoid a document scan on every mouse sample.
      const time = now();
      if (time < nextLookup && !(t instanceof Element && t.closest('.chat-list--default,#chatroom-messages'))) return false;
      nextLookup = time + 500;
      box = ctx.site.chatScroller?.(ctx.doc) ?? null;
    }
    return !!box && (box.contains(t) || !!box.closest('.chat-list--default')?.contains(t));
  };
  // Explicit resume overrides a manual scroll. Release our pin before asking
  // Twitch to clear its own backlog, then follow the reconciled list once.
  let resumeFrame = 0;
  const cancelResume = () => {
    if (resumeFrame) ctx?.doc.defaultView?.cancelAnimationFrame(resumeFrame);
    resumeFrame = 0;
  };
  const resume = (notify: boolean) => {
    if (!ctx) return;
    const target = ctx.site.chatScroller?.(ctx.doc);
    hoverOff = true;
    reasons.clear();
    userMoved = false;
    userUntil = 0;
    end();
    if (!target) return;
    if (notify) target.closest('.chat-list--default')?.querySelector<HTMLElement>(
      'button[data-cx-scroll-notice],[role="button"][data-cx-scroll-notice],button[data-a-target="chat-paused-footer"]'
    )?.click();
    target.scrollTop = target.scrollHeight;
    cancelResume();
    resumeFrame = ctx.doc.defaultView?.requestAnimationFrame(() => {
      resumeFrame = 0;
      if (!pinned && target.isConnected) target.scrollTop = target.scrollHeight;
    }) ?? 0;
  };
  const nativeClick = (e: Event) => {
    if (e.isTrusted && e.target instanceof Element && e.target.closest('[data-cx-scroll-notice],[data-a-target="chat-paused-footer"],.chat-paused-footer')) resume(false);
  };
  const onOver = (e: Event) => {
    if (!ctx?.settings.chat.pauseOnHover) return;
    const over = inChat(e.target);
    if (!over) {
      hoverOff = false;
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = null;
      return set('hover', false);
    }
    if (hoverOff) return;
    if (!pinned && e.type === 'mousemove' && now() < retryHover) return;
    if (!pinned) retryHover = now() + 120;
    set('hover', true);
    const still = ctx.settings.chat.pauseStill;
    if (still > 0) {
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = setTimeout(() => {
        stillTimer = null;
        set('hover', false);
      }, still * 1000);
    }
  };
  const onLeave = (e: MouseEvent) => {
    // Leaving the window (relatedTarget null) or the page: not over chat any more.
    if (!e.relatedTarget) onOver({ target: null } as unknown as Event);
  };

  // Holding a key.
  const keyName = () => (ctx && ctx.settings.chat.pauseKey !== 'none' ? KEY_NAMES[ctx.settings.chat.pauseKey] : null);
  const onKey = (e: KeyboardEvent) => {
    const k = keyName();
    if (k && e.key === k) set('key', e.type === 'keydown');
  };
  const onBlur = () => set('key', false);

  return {
    id: 'chatPause',
    enabled: (s) => s.chat.pauseOnHover || s.chat.pauseKey !== 'none',
    start(c) {
      ctx = c;
      current = { set };
      hoverOff = false;
      c.doc.addEventListener('click', nativeClick, true);
      c.doc.addEventListener('wheel', cancelResume, {capture:true, passive:true});
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      c.doc.addEventListener('mousemove', onOver, { passive: true });
      c.doc.addEventListener('mouseover', onOver, { passive: true });
      c.doc.addEventListener('mouseout', onLeave, { passive: true });
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('keyup', onKey, true);
      c.doc.defaultView?.addEventListener('blur', onBlur);
    },
    message(_m, info) {
      if (!pinned || info.at === 0) return;
      count++;
      // Read geometry once after the batch of message writes.
      if (!pendingPin) {
        pendingPin = true;
        queueMicrotask(() => {
          pendingPin = false;
          if (pinned) pin();
        });
      }
      if (count <= 1000 || !pill?.isConnected) drawPill();
    },
    stop() {
      const c = ctx;
      cancelResume();
      c?.doc.removeEventListener('click', nativeClick, true);
      c?.doc.removeEventListener('wheel', cancelResume, true);
      reasons.clear();
      end();
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = null;
      if (c) {
        c.doc.removeEventListener('mousemove', onOver);
        c.doc.removeEventListener('mouseover', onOver);
        c.doc.removeEventListener('mouseout', onLeave);
        c.doc.removeEventListener('keydown', onKey, true);
        c.doc.removeEventListener('keyup', onKey, true);
        c.doc.defaultView?.removeEventListener('blur', onBlur);
      }
      style?.remove();
      style = null;
      pill = null;
      box = null;
      if (current?.set === set) current = null;
      ctx = null;
    },
  };
}
