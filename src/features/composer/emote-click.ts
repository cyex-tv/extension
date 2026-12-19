// Chat actions stay separate from picker insertion and native Twitch emotes.
import { emoteOf, hiddenEmotes } from '../cleanup/hide-emote';
import { beside, preview, CSS as tipCss } from '../cleanup/rich-tooltips';
import type { Feature, FeatureContext } from '../types';
import { EMOTE_CLASS } from '../../chat/render';
import { insertAtCaret } from './editor';

const TOAST_ID = 'cyextv-toast';
const TOAST_MS = 1400;
const CSS = `#${TOAST_ID}{position:fixed;left:50%;bottom:24px;translate:-50% 0;z-index:2147483646;padding:6px 10px;border:1px solid #43454d;border-radius:3px;background:#26272c;color:#e8e8ea;font:600 12px/1.4 'IBM Plex Sans','Segoe UI',system-ui,sans-serif;pointer-events:none}`;

/** The emote name a click landed on, or null when it wasn't one of ours inside a chat message. */
export function clickedEmote(target: EventTarget | null, messageSelector: string): string | null {
  const el = target instanceof Element ? target.closest<HTMLElement>(`.${EMOTE_CLASS}`) : null;
  if (!el || !el.closest(messageSelector)) return null;
  return el.dataset.name ?? null;
}

export function emoteClick(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  function toast(text: string) {
    if (!ctx) return;
    let t = ctx.doc.getElementById(TOAST_ID);
    if (!t) {
      t = ctx.doc.createElement('div');
      t.id = TOAST_ID;
      t.setAttribute('role', 'status');
      ctx.doc.body.append(t);
    }
    t.textContent = text;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ctx?.doc.getElementById(TOAST_ID)?.remove(), TOAST_MS);
  }

  let card: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  function close() {
    card?.remove();
    card = anchor = null;
  }
  function insert(name: string) {
    if (!ctx) return;
    const input = ctx.site.chatInput(ctx.doc);
    if (!input) return;
    close();
    input.focus();
    insertAtCaret(ctx.doc, input, name + ' ');
  }
  function copy(name: string) {
    const clip = ctx?.doc.defaultView?.navigator.clipboard;
    if (!clip) return toast('Clipboard unavailable');
    void clip.writeText(name).then(() => toast('Copied ' + name), () => toast('Copy failed'));
  }
  function show(c: FeatureContext, target: HTMLElement, name: string) {
    const { doc, site } = c;
    doc.querySelector('.cyextv-tip[role="tooltip"]')?.remove();
    const panel = doc.createElement('div');
    panel.className = 'cyextv-tip cyextv-emote-card';
    panel.dataset.shown = '';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', name);
    const action = (label: string, run: () => void) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = run;
      panel.append(b);
      return b;
    };
    const dismiss = action('Close', close);
    preview(doc, target, panel);
    const { provider, id } = target.dataset;
    const pages: Record<string,string> = {
      '7tv': 'https://7tv.app/emotes/', bttv: 'https://betterttv.com/emotes/',
      ffz: 'https://www.frankerfacez.com/emoticon/', cyextv: 'https://cyex.tv/emotes/'
    };
    if (provider && Object.hasOwn(pages, provider) && id) {
      const a = doc.createElement('a');
      a.href = pages[provider]! + encodeURIComponent(provider === 'cyextv' ? id.split('.')[0]! : provider === 'ffz' ? id + '-' + name : id);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'View on ' + (provider === 'cyextv' ? 'cyex.tv' : provider.toUpperCase());
      panel.append(a);
    }
    action('Copy name', () => copy(name));
    if (site.chatInput(doc)) action('Insert', () => insert(name));
    const emote = c.settings.chat.emoteHide && emoteOf(target);
    if (emote) {
      const hidden = hiddenEmotes.has(emote);
      action(hidden ? 'Show' : 'Hide', () => {
        close();
        void (hidden ? hiddenEmotes.remove(emote) : hiddenEmotes.add(emote)).catch(() => toast('Could not save emote preference'));
      });
    }
    anchor = target;
    card = panel;
    const position = () => { if (panel === card) beside(panel, target, site.messageSelector); };
    panel.addEventListener('load', position, true);
    doc.body.append(panel);
    position();
    dismiss.focus({preventScroll:true});
  }
  function escape(e: KeyboardEvent) {
    if (card && e.key === 'Escape') { e.stopPropagation(); close(); }
  }
  function scroll(e: Event) {
    if (card && !card.contains(e.target as Node)) close();
  }
  const onClick = (e: MouseEvent) => {
    if (!ctx || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;

    if (card?.contains(e.target as Node)) return;
    const name = clickedEmote(e.target, ctx.site.messageSelector + ', .cyextv-uc-row');
    if (!name) return close();
    const target = e.target instanceof Element && e.target.closest<HTMLElement>('.' + EMOTE_CLASS);
    const same = anchor === target;
    close();
    if (!target || same) return;
    e.preventDefault();
    const mode = ctx.settings.chat.emoteClick;
    if (mode === 'insert') insert(name);
    else if (mode === 'copy') copy(name);
    else if (mode === 'card') show(ctx, target, name);
  };

  return {
    id: 'emoteClick',
    enabled: (s) => s.chat.emoteClick !== 'off',
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteClick';
      style.textContent = `${tipCss}${CSS}
.cyextv-tip.cyextv-emote-card{pointer-events:auto;overflow:auto;overscroll-behavior:contain;width:238px;padding:12px;overflow-wrap:anywhere;z-index:2147482999}
.cyextv-emote-card img{margin:4px auto 10px;clear:both}
.cyextv-emote-card .cyextv-tip-name{font-size:14px}
.cyextv-emote-card .cyextv-tip-by{color:#bcbec6}
.cyextv-emote-card button,.cyextv-emote-card a{display:inline-block;padding:5px 8px;margin:8px 4px 0 0;background:#ffffff18;color:inherit;border-radius:4px;font:inherit;cursor:pointer}
.cyextv-emote-card a{display:block;text-align:center}
.cyextv-emote-card button:first-child{float:right;margin:0 0 4px 4px}
.cyextv-emote-card :is(button,a):hover{background:#ffffff30}
:is(${c.site.messageSelector},.cyextv-uc-row) .${EMOTE_CLASS}{cursor:pointer}`;
      c.doc.head.append(style);
      c.doc.addEventListener('keydown', escape, true);
      c.doc.addEventListener('scroll', scroll, true);
      c.doc.defaultView?.addEventListener('resize', close);
      c.doc.addEventListener('click', onClick);
    },
    stop() {
      close();
      ctx?.doc.removeEventListener('keydown', escape, true);
      ctx?.doc.removeEventListener('scroll', scroll, true);
      ctx?.doc.defaultView?.removeEventListener('resize', close);
      ctx?.doc.removeEventListener('click', onClick);
      ctx?.doc.getElementById(TOAST_ID)?.remove();
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
