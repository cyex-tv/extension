// Pause chat (cyex deck's "Pause on hover" and "Pause while holding"): chat stops moving while the
// pointer is over it or a key is held, and a pill says how many lines came in meanwhile. Twitch's
// list is never touched: the scroll position is pinned instead. Twitch scrolls to the bottom when
// a line comes in; we put the view back where it was (by the line that was at the top, so lines
// the site trims above don't shift it), and Twitch, seeing the view off the bottom, holds its own
// auto-scroll as if you had scrolled up. Moving on scrolls back to the bottom, and Twitch follows
// live chat again. Your own scrolling while paused is left alone, and then nothing jumps back.
// Before the held line is trimmed in a fast chat, Twitch's own pause takes over; Kick's does from
// the start (hold.ts).
//
// Other features pause too through `holdChat` (a selected line, say).
//
// Kick draws its rows `position: absolute` and moves them with `translateY`, so `offsetTop` is 0
// for every row there: positions are read with `getBoundingClientRect`, relative to the scroller,
// which works on both sites. Kick has its own "N new messages" jump button; while our pill shows it
// is hidden, and our pill's click presses it, so Kick follows live chat again too.
import { cameSince, type Feature, type FeatureContext, type MessageInfo } from '../types';
import { askKick, askSite, nearTop, releaseKick, releaseSite, siteHolds } from './hold';

const PILL = 'cyextv-paused';
const ATTR = 'data-cyextv-paused';
const STYLE_ID = 'cyextv-pause';
/** Scrolling by the user (wheel, keys, touch) counts for this long after the input. */
export const USER_SCROLL_MS = 300;
/** Closer to the bottom than this counts as at the bottom (following live chat). */
export const AT_BOTTOM_PX = 30;
/** How long a newly shown pill lets clicks through to the line under it. */
export const PILL_ARM_MS = 400;
/** Twitch has taken over the pause by then. */
const HANDOVER_MS = 150;
/** Set for a moment after a pause, while the site takes its own "Chat paused" button away. */
const AFTER_ATTR = 'data-cyextv-resumed';
export const AFTER_MS = 700;

const CSS = `
.${PILL}{position:sticky;bottom:0;height:0;display:flex;align-items:flex-start;justify-content:center;z-index:3;pointer-events:none}
.chat-list--default > .${PILL}{position:absolute;inset:auto 0 0}
.${PILL}>button{pointer-events:auto;transform:translateY(calc(-100% - 8px));box-sizing:border-box;display:inline-flex;align-items:center;height:28px;padding:0 10px;border:1px solid var(--cx-border);border-radius:var(--cx-r-c);font:600 12px/16px Inter,system-ui,sans-serif;white-space:nowrap;color:var(--cx-text);background:var(--cx-surface);box-shadow:var(--cx-lift);cursor:pointer}
.${PILL}>button:hover{background:var(--cx-over)}
.${PILL}>button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
html[${ATTR}] :is(.chat-paused-footer,[data-a-target="chat-paused-footer"],[class*="chat-paused-footer"]){display:none!important}
html:is([${ATTR}],[${AFTER_ATTR}]) :is([data-cx-scroll-notice],[data-chat-entries] > .grid > div > button[data-part="root"]){display:none!important}
@layer base{:where([data-chat-entries][data-cyextv-pill]){position:relative}}
[data-chat-entries] > .${PILL}{position:absolute;inset:auto 0 0}
`;

/** Kick's own jump button: `button[data-part="root"]` whose label says "N new messages" or "Chat paused for scrolling". */
const KICK_JUMP = /^\s*(?:(?:\d+\+?\s+)?new messages?|chat paused)\b/i;

/** Where `el` sits in `box`'s scrolled content (rows moved by `translateY` included). */
export function topIn(el: Element, box: Element): number {
  return el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
}

/**
 * The first of `lines` (in page order, top to bottom) that reaches below `top` in `box`'s content:
 * a binary search, so a pause reads a handful of rows, not every row on every scroll.
 */
export function firstBelow(lines: readonly Element[], box: Element, top: number): Element | null {
  const boxTop = box.getBoundingClientRect().top - box.scrollTop;
  let lo = 0;
  let hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.getBoundingClientRect().bottom - boxTop > top) hi = mid;
    else lo = mid + 1;
  }
  return lines[lo] ?? null;
}

const KEY_NAMES = { ctrl: 'Control', alt: 'Alt', shift: 'Shift' } as const;

/** The pill's words for `n` lines that came in while paused; `more`: at least that many. */
export function pausedText(n: number, more = false): string {
  if (n <= 0) return 'Chat paused';
  if (more && n <= 999) return `${n}+ new messages`;
  return n === 1 ? '1 new message' : `${n > 999 ? '999+' : n} new messages`;
}

type Control = { set(reason: string, on: boolean): void; moved(): void };
let current: Control | null = null;

/** Pauses chat for `reason` (or lets it go); nothing happens while the pause feature is off. */
export function holdChat(reason: string, on: boolean): void {
  current?.set(reason, on);
}

/** Chat was scrolled on purpose (to a selected line, say): a pause holds what shows now. */
export function chatMoved(): void {
  current?.moved();
}

export function chatPause(): Feature {
  let ctx: FeatureContext | null = null;
  const reasons = new Set<string>();
  let box: HTMLElement | null = null;
  let pinned = false;
  /** Lines from before this were on the page already: judged again after a settings change, not new. */
  let startedAt = 0;
  let savedTop = 0;
  let anchor: HTMLElement | null = null;
  let anchorTop = 0;
  /** The held line's message, on a site that draws lines again (Kick). */
  let anchorId: string | null = null;
  /** The lines in view below the held one, and how far below it: the next one is held when it is removed (a ban, on Kick). */
  let below: { id: string; by: number }[] = [];
  /** Watches the list's height, so a line removed above is made up for before the page is drawn. */
  let sized: ResizeObserver | null = null;
  /** The list's first line when the pause began: once it is gone, the site is trimming. */
  let oldest: Element | null = null;
  let asking = false;
  let userUntil = 0;
  let userMoved = false;
  /** The scroll bar is being dragged: that says nothing but `scroll` until it is let go. */
  let dragging = false;
  let count = 0;
  let pendingPin = false;
  let nextLookup = 0;
  let retryHover = 0;
  let rememberFrame = 0;
  let nextJumpLook = 0;
  let pill: HTMLElement | null = null;
  let stillTimer: ReturnType<typeof setTimeout> | null = null;
  /** Where the pointer was last over chat, and whether it rested there long enough to let chat go. */
  let lastAt = '';
  let rested = false;
  /** The site replaced the list during a pause: it goes on in the new one as soon as that can be held. */
  let moving = false;
  /** The pill was clicked: hover doesn't pause again until the pointer leaves chat. */
  let hoverOff = false;
  /** The last pointer was a finger or pen: its stand-in mouse events aren't hovering. */
  let touch = false;
  let style: HTMLStyleElement | null = null;

  const now = () => ctx?.now() ?? Date.now();

  /** The line at the top of the view, and where it is. */
  const anchorIn = (b: HTMLElement): HTMLElement | null => {
    const list = ctx?.site.chatList(ctx.doc);
    if (!list) return null;
    const history = list.previousElementSibling;
    if (history?.classList.contains('cyextv-history') && history.getBoundingClientRect().bottom > b.getBoundingClientRect().top)
      return list as HTMLElement;
    return firstBelow(ctx!.site.messages(list), b, b.scrollTop) as HTMLElement | null;
  };

  const pin = () => {
    if (!box || !pinned) return;
    // The user scrolled since the last frame and it isn't recorded yet: record it now, or the
    // old place would be written back over their scroll.
    if (rememberFrame) {
      cancelRemember();
      scrolledByUser();
      return;
    }
    if (anchor && !anchor.isConnected && !(anchor = drawnAgain())) return lost();
    noteBelow();
    // The top line moved (lines trimmed above it): follow it, so the view shows the same lines.
    const target = savedTop + (anchor ? topIn(anchor, box) - anchorTop : 0);
    if (box.scrollTop !== target) {
      box.scrollTop = target;
      // Kick moved the view: it isn't holding (its chat was too short to, or it was let go).
      kickTurn(askKick);
    }
    keepRows();
  };

  /** One of our own turns of the wheel for Kick: not the user scrolling. */
  const kickTurn = (turn: (box: Element) => void) => {
    if (ctx?.site.platform !== 'kick' || !box) return;
    asking = true;
    turn(box);
    asking = false;
  };

  /** The held line under a new element (Kick draws its rows anew at times), or the first one below it that is still there. */
  const drawnAgain = (): HTMLElement | null => {
    const sent = ctx?.site.sent;
    if (!ctx || !sent || !anchorId) return null;
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return null;
    const drawn = new Map(ctx.site.messages(list).map((m) => [sent(m)?.id, m as HTMLElement]));
    const next = [{ id: anchorId, by: 0 }, ...below].find((line) => drawn.has(line.id));
    if (!next) return null;
    anchorId = next.id;
    anchorTop += next.by;
    return drawn.get(next.id)!;
  };

  const noteBelow = () => {
    below = [];
    const sent = ctx?.site.sent;
    const list = sent && ctx!.site.chatList(ctx!.doc);
    if (!list || !box || !anchor || !anchorId) return;
    const lines = ctx!.site.messages(list);
    const top = topIn(anchor, box);
    for (let i = lines.indexOf(anchor) + 1; i > 0 && i < lines.length; i++) {
      const by = topIn(lines[i]!, box) - top;
      if (by > box.clientHeight) break;
      const id = sent!(lines[i]!)?.id;
      if (id) below.push({ id, by });
    }
  };

  /** The held line is gone (chat cleared, or trimmed after all): hold what shows now instead. */
  const lost = () => {
    if (!box) return;
    remember();
    // At the live edge nothing below is unseen.
    if (anchor && atBottom(box)) {
      count = 0;
      drawPill();
    }
  };

  /** Twitch trims from the top: it holds chat itself before the held line's turn comes. */
  const keepRows = () => {
    if (ctx?.site.platform !== 'twitch' || !box || !anchor || !oldest || oldest.isConnected) return;
    const list = ctx.site.chatList(ctx.doc);
    if (!list || siteHolds(list) || !nearTop(anchor, list)) return;
    asking = true;
    askSite(box);
    asking = false;
    // No new line may come by to say so any more: the pill's count is a "+" from here.
    ctx.doc.defaultView?.setTimeout(drawPill, HANDOVER_MS);
  };

  const remember = () => {
    if (!box) return;
    savedTop = box.scrollTop;
    anchor = anchorIn(box);
    anchorTop = anchor ? topIn(anchor, box) : 0;
    anchorId = (anchor && ctx?.site.sent?.(anchor)?.id) ?? null;
    below = [];
  };

  const atBottom = (b: HTMLElement) => b.scrollHeight - b.scrollTop - b.clientHeight <= AT_BOTTOM_PX;

  /** The user's own scroll: up, they stay there after the pause; back at the bottom, they follow live chat again. */
  const scrolledByUser = () => {
    if (!box) return;
    remember();
    userMoved = !atBottom(box);
    if (userMoved || !count) return;
    count = 0;
    drawPill();
  };

  const cancelRemember = () => {
    if (rememberFrame) ctx?.doc.defaultView?.cancelAnimationFrame(rememberFrame);
    rememberFrame = 0;
  };

  const onScroll = () => {
    if (!pinned || !box) return;
    if (dragging || now() < userUntil) {
      // The user scrolls: that's where they want to be now. Looked up once a frame, not per event.
      userMoved = true;
      const view = ctx?.doc.defaultView;
      if (!rememberFrame && view) rememberFrame = view.requestAnimationFrame(() => {
        rememberFrame = 0;
        if (pinned) scrolledByUser();
      });
      else if (!view) scrolledByUser();
      return;
    }
    pin();
  };
  const onUser = (e: Event) => {
    if (asking) return;
    // A click inside chat (a name, a button) isn't scrolling; one on the scroll bar itself is.
    if (e.type === 'pointerdown') {
      if (e.target !== box) return;
      dragging = true;
    }
    userUntil = now() + USER_SCROLL_MS;
  };

  const drawPill = () => {
    if (!ctx || !pinned) return;
    const list = ctx.site.chatList(ctx.doc);
    const words = pausedText(count, siteHolds(list));
    if (pill?.isConnected) { pill.firstElementChild!.textContent = words; return; }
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
        // A keyboard press (Enter, Space) has no click count. The pill goes away with the resume,
        // so its focus is handed on; a mouse click leaves focus to the browser.
        const byKey = e.detail === 0 && ctx?.doc.activeElement === b;
        resume(true);
        if (byKey) handFocus();
      });
      pill.append(b);
    }
    const viewport = box?.closest('.chat-list--default');
    // Kick: the list scrolls itself; the pill goes in the entries block that holds it.
    const entries = list.closest('[data-chat-entries]');
    if (viewport && viewport !== box) viewport.append(pill);
    else if (entries) {
      entries.setAttribute('data-cyextv-pill', '');
      entries.append(pill);
    }
    else list.after(pill);
    pill.firstElementChild!.textContent = words;
    // The pill shows the moment the pointer comes into chat, over the last line: a click already
    // on its way there (an emote, a name) goes through to it instead of resuming chat.
    // (On the button: it takes clicks on its own, `pointer-events:auto`, inside a pill that doesn't.)
    const shown = pill.firstElementChild as HTMLElement;
    shown.style.pointerEvents = 'none';
    ctx.doc.defaultView?.setTimeout(() => shown.style.removeProperty('pointer-events'), PILL_ARM_MS);
    flagJump();
  };

  /** The chat panel around the scroller: Twitch's viewport, or Kick's chatroom. */
  const panelOf = (el: Element | null | undefined): Element | null =>
    el?.closest('.chat-list--default') ?? el?.closest('#channel-chatroom') ?? el?.closest('[data-chat-entries]')?.parentElement ?? null;

  /** Marks Kick's own jump button, so CSS hides it while paused and resume can press it. */
  const flagJump = () => {
    if (!ctx || ctx.site.platform !== 'kick') return;
    const time = now();
    if (time < nextJumpLook) return;
    nextJumpLook = time + 250;
    const panel = panelOf(box);
    if (!panel) return;
    for (const b of panel.querySelectorAll('button[data-part="root"]')) {
      if (b.closest('#chatroom-messages,[data-cyextv]')) continue;
      const label = b.querySelector('[data-part="label"]')?.textContent ?? b.textContent ?? '';
      if (KICK_JUMP.test(label)) b.setAttribute('data-cx-scroll-notice', '');
    }
  };

  const begin = () => {
    if (!ctx || pinned) return;
    box = ctx.site.chatScroller?.(ctx.doc) ?? null;
    if (!box) return;
    // Already scrolled up: the site holds chat itself; nothing to pin.
    if (!atBottom(box)) return;
    pinned = true;
    userMoved = dragging = false;
    count = 0;
    oldest = ctx.site.chatList(ctx.doc)?.firstElementChild ?? null;
    remember();
    box.addEventListener('scroll', onScroll, { passive: true });
    for (const e of ['wheel', 'touchmove', 'keydown', 'pointerdown']) box.addEventListener(e, onUser, { passive: true });
    ctx.doc.documentElement.setAttribute(ATTR, '');
    afterPause(false);
    kickTurn(askKick);
    noteBelow();
    const Observer = ctx.site.platform === 'kick' ? ctx.doc.defaultView?.ResizeObserver : undefined;
    if (Observer && anchor?.parentElement) {
      sized = new Observer(() => pin());
      sized.observe(anchor.parentElement);
    }
    drawPill();
  };

  let afterTimer: ReturnType<typeof setTimeout> | null = null;
  const afterPause = (on: boolean) => {
    if (afterTimer) clearTimeout(afterTimer);
    afterTimer = on ? setTimeout(() => afterPause(false), AFTER_MS) : null;
    ctx?.doc.documentElement.toggleAttribute(AFTER_ATTR, on);
  };

  /** `press`: Twitch's own pause is let go too, where it has taken over. */
  const end = (press = true) => {
    if (!pinned) return;
    pinned = false;
    cancelRemember();
    sized?.disconnect();
    sized = null;
    below = [];
    if (box) {
      box.removeEventListener('scroll', onScroll);
      for (const e of ['wheel', 'touchmove', 'keydown', 'pointerdown']) box.removeEventListener(e, onUser);
      // Back to live chat, unless the user scrolled somewhere on purpose.
      if (!userMoved || atBottom(box)) {
        if (press && siteHolds(ctx?.site.chatList(ctx.doc))) releaseSite(panelOf(box));
        box.scrollTop = box.scrollHeight;
        kickTurn(releaseKick);
        if (ctx?.site.platform === 'kick') afterPause(true);
      }
    }
    ctx?.doc.documentElement.removeAttribute(ATTR);
    pill?.parentElement?.removeAttribute('data-cyextv-pill');
    pill?.remove();
    anchor = oldest = null;
    anchorId = null;
    count = 0;
  };

  /** The list held is gone from the page: that pause ends, and what asked for it holds the new list. */
  const renew = () => {
    if (pinned && !box?.isConnected) {
      end(false);
      box = null;
      moving = true;
    }
    if (!moving) return;
    if (reasons.size) begin();
    moving = !pinned && reasons.size > 0;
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
    if (pinned && !box?.isConnected) renew();
    if (!box?.isConnected) {
      // Browse pages often have no chat. Avoid a document scan on every mouse sample.
      const time = now();
      if (time < nextLookup && !(t instanceof Element && t.closest('.chat-list--default,#chatroom-messages'))) return false;
      nextLookup = time + 500;
      box = ctx.site.chatScroller?.(ctx.doc) ?? null;
    }
    return !!box && (box.contains(t) || !!box.closest('.chat-list--default,[data-chat-entries]')?.contains(t));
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
    nextJumpLook = 0;
    flagJump();
    hoverOff = true;
    reasons.clear();
    userMoved = false;
    userUntil = 0;
    end(false);
    if (!target) return;
    if (notify) panelOf(target)?.querySelector<HTMLElement>(
      'button[data-cx-scroll-notice],[role="button"][data-cx-scroll-notice],button[data-a-target="chat-paused-footer"]'
    )?.click();
    target.scrollTop = target.scrollHeight;
    cancelResume();
    resumeFrame = ctx.doc.defaultView?.requestAnimationFrame(() => {
      resumeFrame = 0;
      if (!pinned && target.isConnected) target.scrollTop = target.scrollHeight;
    }) ?? 0;
  };
  /** The message box, else the chat's scroller, so focus doesn't fall to the page's body. */
  const handFocus = () => {
    if (!ctx) return;
    const doc = ctx.doc;
    const input = ctx.site.chatInput(doc);
    input?.focus({ preventScroll: true });
    // No box, or one that won't take focus (hidden, disabled).
    if (input && doc.activeElement === input) return;
    const scroller = ctx.site.chatScroller?.(doc);
    if (!scroller) return;
    if (!scroller.hasAttribute('tabindex')) {
      // Focusable only while it holds focus: the site's element is left as it was.
      scroller.setAttribute('tabindex', '-1');
      scroller.addEventListener('blur', () => scroller.removeAttribute('tabindex'), { once: true });
    }
    scroller.focus({ preventScroll: true });
  };
  const nativeClick = (e: Event) => {
    if (e.isTrusted && e.target instanceof Element && e.target.closest('[data-cx-scroll-notice],[data-a-target="chat-paused-footer"],.chat-paused-footer')) resume(false);
  };
  const onOver = (e: Event) => {
    if (!ctx?.settings.chat.pauseOnHover) return;
    const over = inChat(e.target);
    // A tap on a name must not hold chat until the next tap elsewhere.
    if (over && touch) return;
    if (!over) {
      hoverOff = rested = false;
      lastAt = '';
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = null;
      return set('hover', false);
    }
    if (hoverOff) return;
    const { clientX, clientY } = e as MouseEvent;
    const at = `${clientX},${clientY}`;
    // Lines moving under a pointer that rests send events too: it still rests.
    if (at === lastAt && (rested || stillTimer)) return;
    lastAt = at;
    rested = false;
    if (!pinned && e.type === 'mousemove' && now() < retryHover) return;
    if (!pinned) retryHover = now() + 120;
    set('hover', true);
    const still = ctx.settings.chat.pauseStill;
    if (still > 0) {
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = setTimeout(() => {
        stillTimer = null;
        rested = true;
        set('hover', false);
      }, still * 1000);
    }
  };
  const onLeave = (e: MouseEvent) => {
    // Leaving the window (relatedTarget null) or the page: not over chat any more.
    if (!e.relatedTarget) onOver({ target: null } as unknown as Event);
  };

  const onPointer = (e: Event) => {
    // A pen that hovers reports moves too, but a lifted one never leaves: treated as touch.
    const { pointerType: type, buttons } = e as PointerEvent;
    if (e.type === 'pointermove' && !buttons) dragging = false;
    if (type) touch = type !== 'mouse';
  };

  // Holding a key.
  const keyName = () => (ctx && ctx.settings.chat.pauseKey !== 'none' ? KEY_NAMES[ctx.settings.chat.pauseKey] : null);
  const onKey = (e: KeyboardEvent) => {
    const k = keyName();
    if (k && e.key === k) set('key', e.type === 'keydown');
  };
  const onBlur = () => set('key', false);

  /** One more message while paused. */
  const came = (info: MessageInfo) => {
    if (!cameSince(info, startedAt)) return;
    renew();
    if (!pinned) return;
    count++;
    flagJump();
    if (count <= 1000 || !pill?.isConnected) drawPill();
  };

  return {
    id: 'chatPause',
    enabled: (s) => s.chat.pauseOnHover || s.chat.pauseKey !== 'none',
    start(c) {
      ctx = c;
      current = { set, moved: () => void (pinned && remember()) };
      startedAt = c.now();
      hoverOff = rested = moving = false;
      lastAt = '';
      touch = false;
      // Capture: the pointer's kind is known before the mouse events that follow it.
      for (const t of ['pointerover', 'pointerdown', 'pointermove']) c.doc.addEventListener(t, onPointer, { capture: true, passive: true });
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
      if (!cameSince(info, startedAt)) return;
      renew();
      if (!pinned) return;
      if (!info.told) came(info);
      // Read geometry once after the batch of message writes.
      if (!pendingPin) {
        pendingPin = true;
        queueMicrotask(() => {
          pendingPin = false;
          if (pinned) pin();
        });
      }
    },
    heard: came,
    stop() {
      const c = ctx;
      cancelResume();
      c?.doc.removeEventListener('click', nativeClick, true);
      c?.doc.removeEventListener('wheel', cancelResume, true);
      reasons.clear();
      end();
      afterPause(false);
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = null;
      if (c) {
        for (const t of ['pointerover', 'pointerdown', 'pointermove']) c.doc.removeEventListener(t, onPointer, true);
        c.doc.removeEventListener('mousemove', onOver);
        c.doc.removeEventListener('mouseover', onOver);
        c.doc.removeEventListener('mouseout', onLeave);
        c.doc.removeEventListener('keydown', onKey, true);
        c.doc.removeEventListener('keyup', onKey, true);
        c.doc.defaultView?.removeEventListener('blur', onBlur);
      }
      style?.remove();
      style = null;
      if (c?.site.platform === 'kick') panelOf(box)?.querySelectorAll('[data-cx-scroll-notice]').forEach((n) => n.removeAttribute('data-cx-scroll-notice'));
      pill = null;
      box = null;
      if (current?.set === set) current = null;
      ctx = null;
    },
  };
}
