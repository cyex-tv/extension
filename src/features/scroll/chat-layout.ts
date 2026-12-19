import type { Feature } from '../types';

const KEY = 'twitchChatWidth';
const COLUMN = '.channel-root__right-column';
const CSS = `
.chat-room__content > .chat-input{flex-shrink:0!important;padding-bottom:10px!important}
.chat-room__content > .chat-input:has(.chat-input-tray__open){padding-top:12px!important}
.chat-room__content > .chat-input .chat-input-tray__open{position:relative!important;inset:auto!important}
.chat-room__content > .chat-input .chat-input-container__input-wrapper{margin-bottom:0!important}
.chat-room__content > .chat-list--default{min-height:0!important;flex:1 1 0!important}
.chat-room__content .cyextv-paused{bottom:6px}
.cyextv-chat-grip{display:none}
@media(min-width:800px){
.right-column--beside .channel-root__right-column--expanded > .cyextv-chat-grip{
 display:block;position:absolute;inset:54px auto 0 -4px;width:8px;touch-action:none;cursor:ew-resize;z-index:12}
.cyextv-chat-grip:is(:hover,:focus-visible,[data-moving]){background:linear-gradient(90deg,transparent 3px,#999 3px 5px,transparent 5px)}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded){
 --cx-chat:min(var(--cx-preferred),45vw)}
html[data-cx-width] .right-column--beside .channel-root__right-column--expanded{
 width:var(--cx-chat)!important;right:0!important;transform:none!important;transition:none!important}
html[data-cx-width] .right-column--beside .channel-root__right-column--expanded :is(.chat-shell__expanded,.stream-chat,.chat-room,.chat-room__content){width:100%!important;min-width:0!important}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded) .channel-root__player--with-chat{right:var(--cx-chat)!important;transition:none!important}
html[data-cx-width]:has(.right-column--beside .channel-root__right-column--expanded) .channel-root__info--with-chat > .channel-info-content{width:calc(100% - var(--cx-chat))!important}
}
`;

export function chatLayout(): Feature {
  let cleanup: (() => void) | undefined;
  return {
    id: 'chatLayout',
    enabled: () => true,
    start({doc,site,local}) {
      const win = doc.defaultView;
      if (site.platform !== 'twitch' || !win) return;
      const root = doc.documentElement;
      const style = doc.createElement('style');
      style.textContent = CSS;
      doc.head.append(style);
      const grip = doc.createElement('div');
      grip.className = 'cyextv-chat-grip';
      grip.tabIndex = 0;
      grip.role = 'separator';
      grip.title = 'Drag to resize chat. Double-click to reset.';
      grip.setAttribute('aria-label','Chat width');
      grip.setAttribute('aria-orientation','vertical');
      grip.setAttribute('aria-valuemin','300');
      let width = 0, frame = 0, changed = false, stopped = false;
      const max = () => Math.min(800, Math.floor(win.innerWidth * .45));
      const apply = () => {
        frame = 0;
        root.toggleAttribute('data-cx-width', !!width);
        if (width) root.style.setProperty('--cx-preferred', width + 'px');
        else root.style.removeProperty('--cx-preferred');
        grip.setAttribute('aria-valuemax',String(max()));
        grip.setAttribute('aria-valuenow',String(Math.min(width || 340,max())));
      };
      const set = (value: number, save = false) => {
        changed = true;
        width = value === 0 ? 0 : Math.max(300, Math.min(max(), Math.round(value)));
        if (!frame) frame = win.requestAnimationFrame(apply);
        if (save) void local?.set({[KEY]:width}).catch(() => {});
      };
      void local?.get(KEY).then(data => {
        const n = data[KEY];
        if (!stopped && !changed && typeof n === 'number' && n >= 300 && n <= 800) { width = n; apply(); }
      }).catch(() => {});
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
      const attach = () => {
        if (!grip.isConnected && doc.getElementById('live-page-chat')) doc.querySelector(COLUMN)?.append(grip);
      };
      apply();
      attach();
      // Twitch replaces the column on navigation. Avoid observing every incoming message.
      const timer = win.setInterval(attach, 1500);
      win.addEventListener('resize', apply);
      cleanup = () => {
        stopped = true;
        win.clearInterval(timer);
        win.removeEventListener('resize', apply);
        win.cancelAnimationFrame(frame);
        grip.remove();
        style.remove();
        root.removeAttribute('data-cx-width');
        root.style.removeProperty('--cx-preferred');
      };
    },
    stop() { cleanup?.(); cleanup = undefined; },
  };
}
