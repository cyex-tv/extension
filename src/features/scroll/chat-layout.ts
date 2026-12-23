import type { Feature } from '../types';
import type { Site } from '../../sites/index';

const KEY = 'twitchChatWidth';
const COLUMN = '.channel-root__right-column';
const CSS = `
/* Keep Twitch's positioning wrapper, but draw only one surface on the actual control. */
html body .chat-list--default :is([class*="chat-paused-footer"],[data-a-target="chat-paused-footer"]):has([data-cx-scroll-notice]),
html body .chat-list--default [data-cx-scroll-wrap]{
 background:transparent!important;box-shadow:none!important;border:0!important;border-radius:0!important}
html body [data-cx-scroll-notice],html body .cyextv-paused>button{
 display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;
 box-sizing:border-box!important;min-height:28px!important;height:28px!important;width:max-content!important;
 max-width:calc(100% - 8px)!important;padding:0 10px!important;white-space:nowrap!important;
 font:600 12px/16px Inter,system-ui,sans-serif!important;color:#efeff1!important;background:#18181bf5!important;
 border:1px solid #ffffff30!important;border-radius:var(--cx-notice-radius)!important;box-shadow:0 1px 4px #0004!important}
html body [data-cx-scroll-notice] :is(div,span,p){box-shadow:none!important;font:inherit!important;color:inherit!important;background:transparent!important;border:0!important;border-radius:inherit!important;padding:0!important;height:auto!important}
html[data-cyextv-corners="sharp"] body :is([data-cx-scroll-notice],.cyextv-paused>button){border-radius:3px!important}
html[data-cyextv-corners="rounded"] body :is([data-cx-scroll-notice],.cyextv-paused>button){border-radius:14px!important}
html body [data-cx-scroll-notice] svg{width:14px!important;height:14px!important}
html[data-cyextv-paused] body [data-cx-scroll-notice]{display:none!important}

.chat-room__content > .chat-input{flex-shrink:0!important;padding-bottom:8px!important}
.chat-room__content > .chat-input:has(.chat-input-tray__open){padding-top:4px!important}
.chat-room__content > .chat-input .chat-input-tray__open{position:relative!important;inset:auto!important}
.chat-room__content > .chat-input .chat-input-container__input-wrapper{margin-bottom:0!important}
.chat-room__content > .chat-list--default{min-height:0!important;flex:1 1 0!important;position:relative;overflow:hidden!important}
.chat-list--default [data-a-target="chat-scroller"]{max-height:100%;overscroll-behavior-y:contain}
.chat-room__content > .chat-input [data-a-target="emote-picker-button"]{display:inline-flex;align-items:center;justify-content:center}
.chat-room__content > .chat-input [data-a-target="emote-picker-button"] svg{display:block;translate:0 1px}
.chat-room__content,.chat-room,.stream-chat,.chat-shell__expanded{min-height:0!important}
.chat-room__content > .chat-room__viewer-card{position:absolute!important;inset:0!important;z-index:20!important;pointer-events:none}
.chat-room__viewer-card .viewer-card-layer__draggable,.chat-room__viewer-card .viewer-card{pointer-events:auto}
.channel-root__right-column:has(.viewer-card) > .cyextv-chat-grip{visibility:hidden}
.cyextv-chat-grip{display:none}
@media(min-width:800px){
.right-column--beside .channel-root__right-column--expanded > .cyextv-chat-grip,
.right-column--theatre.right-column--beside:not(.right-column--collapsed) .channel-root__right-column > .cyextv-chat-grip{
 display:block;position:absolute;inset:54px auto 0 -4px;width:8px;touch-action:none;cursor:ew-resize;z-index:11}
.cyextv-chat-grip:is(:hover,:focus-visible,[data-moving]){background:linear-gradient(90deg,transparent 3px,#999 3px 5px,transparent 5px)}
html[data-cx-width]{--cx-chat:min(var(--cx-preferred),45vw)}
html[data-cx-width] .right-column--beside .channel-root__right-column--expanded{
 width:var(--cx-chat)!important;right:calc(-1 * var(--cx-chat))!important;transform:translateX(-100%)!important;transition:none!important}
html[data-cx-width] .right-column--beside:not(.right-column--theatre) .toggle-visibility__right-column--expanded{
 transform:translateX(calc(-1 * var(--cx-chat)))!important;transition:none!important}
html[data-cx-width] .right-column--theatre.right-column--beside:not(.right-column--collapsed){width:var(--cx-chat)!important}
html[data-cx-width] .right-column--theatre.right-column--beside:not(.right-column--collapsed) .channel-root__right-column{width:100%!important}
html[data-cx-width]:has(.right-column--theatre.right-column--beside:not(.right-column--collapsed)) .persistent-player--theatre{width:calc(100% - var(--cx-chat))!important}
html[data-cx-width] .right-column--beside :is(.channel-root__right-column--expanded,.right-column--theatre .channel-root__right-column) :is(.chat-shell__expanded,.stream-chat,.chat-room,.chat-room__content){width:100%!important;min-width:0!important}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded) .channel-root__player--with-chat{left:0!important;width:auto!important;right:var(--cx-chat)!important;transition:none!important}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded) .root-scrollable__wrapper:has(.channel-root__player--with-chat) > .persistent-player[style*="position: absolute"][style*="top: 0px"]:not([class*="mini"]){
 left:0!important;right:var(--cx-chat)!important;width:auto!important;transform:none!important;transition:none!important}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded) .channel-root__info--with-chat > .channel-info-content{width:calc(100% - var(--cx-chat))!important}
}
`;

// Kick: its chat panel already keeps the composer below the list and has its own width handle
// (`#channel-chatroom[data-is-resizing]`, `--chat-width` on <html>), so neither the Twitch layout
// fixes nor our grip are drawn there. What carries over is keeping the live edge: when the list's
// height changes (the composer grows a line, a reply bar opens), a reader at the bottom stays there.
const KICK_CSS = `#chatroom-messages{overscroll-behavior-y:contain}`;
/** How often the Kick list is looked up again (Kick swaps it on a channel change). */
export const KICK_ATTACH_MS = 1500;

function startKick(doc: Document, site: Site): () => void {
  const win = doc.defaultView!;
  const style = doc.createElement('style');
  style.textContent = KICK_CSS;
  doc.head.append(style);
  let viewport: HTMLElement | null = null;
  let height = 0;
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    const box = viewport;
    if (!box?.isConnected) return;
    const previous = height;
    height = box.clientHeight;
    if (!previous || height === previous || !height || doc.documentElement.hasAttribute('data-cyextv-paused')) return;
    // Kick's own width drag rewraps every line; its list settles that itself.
    if (box.closest('#channel-chatroom')?.getAttribute('data-is-resizing') === 'true') return;
    if (box.scrollHeight - box.scrollTop - previous <= 3) box.scrollTop = box.scrollHeight;
  });
  const attach = () => {
    if (viewport?.isConnected || !resized) return;
    resized.disconnect();
    viewport = site.chatScroller?.(doc) ?? null;
    if (viewport) {
      // Taken from the observer's first report: reading it here would lay the whole page out.
      height = 0;
      resized.observe(viewport);
    }
  };
  attach();
  const timer = win.setInterval(attach, KICK_ATTACH_MS);
  return () => {
    resized?.disconnect();
    win.clearInterval(timer);
    style.remove();
  };
}

export function chatLayout(): Feature {
  let cleanup: (() => void) | undefined;
  return {
    id: 'chatLayout',
    enabled: () => true,
    start({doc,site,local,settings}) {
      const win = doc.defaultView;
      if (!win) return;
      if (site.platform === 'kick') {
        cleanup = startKick(doc, site);
        return;
      }
      if (site.platform !== 'twitch') return;
      const root = doc.documentElement;
      // Left by an older copy of this script (Firefox runs the new one in open tabs on an update).
      doc.querySelectorAll('#cyextv-chat-layout,.cyextv-chat-grip').forEach(n => n.remove());
      const style = doc.createElement('style');
      style.id = 'cyextv-chat-layout';
      style.textContent = CSS.replaceAll('var(--cx-notice-radius)',settings.corners === 'sharp' ? '3px' : '14px');
      doc.head.append(style);
      const grip = doc.createElement('div');
      grip.className = 'cyextv-chat-grip';
      grip.tabIndex = 0;
      grip.role = 'separator';
      grip.title = 'Drag to resize chat. Double-click to reset.';
      grip.setAttribute('aria-label','Chat width');
      grip.setAttribute('aria-orientation','vertical');
      grip.setAttribute('aria-valuemin','300');
      grip.setAttribute('aria-valuemax','800');
      let width = 0, frame = 0, changed = false, stopped = false;
      const max = () => Math.min(800, Math.floor(win.innerWidth * .45));
      const apply = () => {
        frame = 0;
        root.toggleAttribute('data-cx-width', !!width);
        if (width) root.style.setProperty('--cx-preferred', width + 'px');
        else root.style.removeProperty('--cx-preferred');
        grip.setAttribute('aria-valuenow',String(width || 340));
      };
      // The window's width costs a layout of the page: asked for once the grip is used, not at the start.
      const measure = () => {
        grip.setAttribute('aria-valuemax',String(max()));
        grip.setAttribute('aria-valuenow',String(Math.min(width || 340,max())));
      };
      grip.onfocus = measure;
      const set = (value: number, save = false) => {
        changed = true;
        width = value === 0 ? 0 : Math.max(300, Math.min(max(), Math.round(value)));
        if (!frame) frame = win.requestAnimationFrame(apply);
        if (save) void local?.set({[KEY]:width}).catch(() => {});
      };
      let origin = 0;
      grip.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        origin = e.clientX + grip.parentElement!.getBoundingClientRect().width;
        grip.setPointerCapture(e.pointerId);
        grip.dataset.moving = '';
      };
      grip.onpointermove = e => {
        if (grip.hasPointerCapture(e.pointerId)) set(origin - e.clientX);
      };
      grip.onlostpointercapture = () => { delete grip.dataset.moving; set(width,true); };
      grip.ondblclick = () => set(0,true);
      grip.onkeydown = e => {
        if (!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key)) return;
        e.preventDefault();
        const current = Math.min(width || 340,max());
        set(e.key === 'Enter' ? 0 : e.key === 'Home' ? 300 : e.key === 'End' ? max() : current + (e.key === 'ArrowLeft' ? 16 : -16),true);
      };
      let chat: Element | null = null;
      const flagNotice = (node: Element) => {
        if (node.closest('.cyextv-paused,[data-test-selector="chat-scrollable-area__message-container"]')) return;
        // Twitch sometimes replaces the named footer with generated layout classes.
        const selector = 'button,[role="button"],[data-a-target="chat-paused-footer"]';
        const candidates = node.matches(selector) ? [node, ...node.querySelectorAll(selector)] : node.querySelectorAll(selector);
        for (const b of candidates) {
          if (b.closest('[data-a-target="chat-line-message"],[data-test-selector="chat-scrollable-area__message-container"],.cyextv-paused')) continue;
          if (b.closest('[class*="chat-paused-footer"],[data-a-target="chat-paused-footer"]') ||
              /^chat paused(?: due to scroll| while scrolling)?$/i.test(b.textContent?.trim() ?? '')) {
            if (b.querySelector(selector)) continue;
            b.parentElement?.closest('[data-cx-scroll-notice]')?.removeAttribute('data-cx-scroll-notice');
            b.setAttribute('data-cx-scroll-notice','');
            // Marked here, not with :has(): the page would check that again for every new line.
            if (b.parentElement?.matches('.chat-list--default div') && b.parentElement.childElementCount === 1) b.parentElement.setAttribute('data-cx-scroll-wrap','');
          }
        }
      };
      const notices = new MutationObserver(records => {
        let taken = false;
        for (const r of records) {
          if (!(r.target instanceof Element) || r.target.closest('[data-test-selector="chat-scrollable-area__message-container"]')) continue;
          for (const child of r.addedNodes) if (child instanceof Element) flagNotice(child);
          taken ||= r.removedNodes.length > 0;
        }
        if (!taken) return;
        // Twitch reuses the wrapper for other things once the notice is gone.
        for (const wrap of chat?.querySelectorAll('[data-cx-scroll-wrap]') ?? [])
          if (!wrap.querySelector('[data-cx-scroll-notice]')) wrap.removeAttribute('data-cx-scroll-wrap');
      });
      // Preserve the live edge when a tray, input line or reward banner changes
      // height. A reader who scrolled up keeps their place.
      let viewport: HTMLElement | null = null;
      let height = 0;
      const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
        const box = viewport;
        if (!box?.isConnected) return;
        const previous = height;
        height = box.clientHeight;
        if (!previous || height === previous || !height || root.hasAttribute('data-cyextv-paused')) return;
        if (box.scrollHeight - box.scrollTop - previous <= 3 &&
            !chat?.querySelector('[data-cx-scroll-notice]')) box.scrollTop = box.scrollHeight;
      });
      const attach = () => {
        if (!chat?.isConnected) {
          notices.disconnect();
          chat = doc.querySelector('.chat-list--default');
          if (chat) {
            flagNotice(chat);
            notices.observe(chat,{childList:true,subtree:true});
          }
        }
        if (!viewport?.isConnected && resized) {
          resized.disconnect();
          viewport = site.chatScroller?.(doc) ?? null;
          if (viewport) {
            // As on Kick: the observer's first report brings the height.
            height = 0;
            resized.observe(viewport);
          }
        }
        if (!grip.isConnected && doc.getElementById('live-page-chat')) doc.querySelector(COLUMN)?.append(grip);
      };
      apply();
      attach();
      // Twitch replaces the column on navigation. Avoid observing every incoming message.
      const timer = win.setInterval(attach, 1500);
      win.addEventListener('resize', apply);
      cleanup = () => {
        stopped = true;
        resized?.disconnect();
        win.clearInterval(timer);
        win.removeEventListener('resize', apply);
        win.cancelAnimationFrame(frame);
        notices.disconnect();
        chat?.querySelectorAll('[data-cx-scroll-notice]').forEach(n => n.removeAttribute('data-cx-scroll-notice'));
        chat?.querySelectorAll('[data-cx-scroll-wrap]').forEach(n => n.removeAttribute('data-cx-scroll-wrap'));
        grip.remove();
        style.remove();
        root.removeAttribute('data-cx-width');
        root.style.removeProperty('--cx-preferred');
      };
      void local?.get(KEY).then(data => {
        const n = data[KEY];
        if (!stopped && !changed && typeof n === 'number' && n >= 300 && n <= 800) { width = n; apply(); }
      }).catch(() => {});
    },
    stop() { cleanup?.(); cleanup = undefined; },
  };
}
