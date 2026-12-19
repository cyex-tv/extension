// Chat actions stay separate from picker insertion and native Twitch emotes.
import { emoteOf, hiddenEmotes } from '../cleanup/hide-emote';
import { siteEmoteUrl, visibleSets } from '../../site-emotes';
import { day } from '../people/card-logs';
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
  function copy(name: string, label = name) {
    const clip = ctx?.doc.defaultView?.navigator.clipboard;
    if (!clip) return toast('Clipboard unavailable');
    void clip.writeText(name).then(() => toast('Copied ' + label), () => toast('Copy failed'));
  }
  function show(c: FeatureContext, target: HTMLElement, name: string, nativeId?: string) {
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
    const dismiss = action('×', close);
    dismiss.setAttribute('aria-label','Close');
    dismiss.className = 'cx-dismiss';
    const id = nativeId ?? target.dataset.id;
    const provider = nativeId ? 'twitch' : target.dataset.provider;
    const data = nativeId ? doc.createElement('span') : target;
    if (nativeId) Object.assign(data.dataset,{provider,name,big:siteEmoteUrl(nativeId,2,c.settings.animations !== 'on')});
    preview(doc, data, panel);
    const heading = panel.querySelector('.cyextv-tip-name');
    const copyName = action('Copy name', () => copy(name));
    copyName.className = 'cx-copy';
    heading?.after(copyName);
    const facts = doc.createElement('dl');
    const fact = (label:string, value:string) => {
      const key = doc.createElement('dt'), val = doc.createElement('dd');
      key.textContent = label;
      val.textContent = value;
      facts.append(key,val);
    };
    if (nativeId) {
      const set = visibleSets.get(doc)?.find(s => s.emotes.some(e => e.id === nativeId));
      if (set) fact('Set', set.owner?.name || 'Global');
    } else {
      const entry = c.index?.find(name,target.closest<HTMLElement>('[data-cyextv-uid]')?.dataset.cyextvUid);
      if (entry && entry.id === id && entry.provider === provider) {
        if (entry.addedBy) fact('Added by',entry.addedBy);
        if (entry.addedAt) fact('Added',day(entry.addedAt));
        fact('Set',entry.event || (c.index.isChannel(entry) ? 'Channel set' : c.index.find(name) === entry ? 'Global' : 'Personal'));
      }
    }
    if (facts.childElementCount) panel.append(facts);
    const footer = doc.createElement('div');
    footer.className = 'cx-emote-actions';
    panel.append(footer);
    const pages: Record<string,string> = {
      twitch: 'https://chatvau.lt/emote/twitch/', '7tv': 'https://7tv.app/emotes/', bttv: 'https://betterttv.com/emotes/',
      ffz: 'https://www.frankerfacez.com/emoticon/', cyextv: 'https://cyex.tv/emotes/'
    };
    if (provider && Object.hasOwn(pages, provider) && id) {
      const a = doc.createElement('a');
      a.href = pages[provider]! + encodeURIComponent(provider === 'cyextv' ? id.split('.')[0]! : provider === 'ffz' ? id + '-' + name : id);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Emote page ↗';
      footer.append(a);
      const link = action('Copy link', () => copy(a.href, 'link'));
      footer.append(link);
    }
    if (site.chatInput(doc)) footer.append(action('Insert', () => insert(name)));
    const emote = !nativeId && c.settings.chat.emoteHide && emoteOf(target);
    if (emote) {
      const hidden = hiddenEmotes.has(emote);
      footer.append(action(hidden ? 'Show' : 'Hide', () => {
        close();
        void (hidden ? hiddenEmotes.remove(emote) : hiddenEmotes.add(emote)).catch(() => toast('Could not save emote preference'));
      }));
    }
    anchor = target;
    card = panel;
    const position = () => { if (panel === card && target.isConnected) beside(panel, target, site.messageSelector); };
    panel.addEventListener('load', position, true);
    doc.body.append(panel);
    position();
    dismiss.focus({preventScroll:true});
  }
  function escape(e: KeyboardEvent) {
    if (card && e.key === 'Escape') { e.stopPropagation(); close(); }
  }
  const onClick = (e: MouseEvent) => {
    if (!ctx || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;

    if (card?.contains(e.target as Node)) return;
    if (!(e.target instanceof Element)) return close();
    const selector = ctx.site.messageSelector + ', .cyextv-uc-row';
    let target = e.target.closest<HTMLElement>('.' + EMOTE_CLASS);
    let nativeId: string | undefined;
    if (!target && ctx.site.platform === 'twitch' && ctx.settings.chat.emoteClick === 'card') {
      const img = e.target.closest('button,[data-a-target="emote-name"]')?.querySelector('img') ?? e.target;
      if (img instanceof HTMLImageElement && img.alt && img.closest(selector)) {
        nativeId = /^https:\/\/static-cdn\.jtvnw\.net\/emoticons\/v[12]\/([\w-]+)\//.exec(img.src)?.[1];
        if (nativeId) { target = img; e.stopPropagation(); }
      }
    }
    const name = nativeId ? (target as HTMLImageElement).alt : clickedEmote(target,selector);
    if (!name) return close();
    const same = anchor === target;
    close();
    if (!target || same) return;
    e.preventDefault();
    const mode = ctx.settings.chat.emoteClick;
    if (mode === 'insert') insert(name);
    else if (mode === 'copy') copy(name);
    else if (mode === 'card') show(ctx, target, name, nativeId);
  };

  return {
    id: 'emoteClick',
    enabled: (s) => s.chat.emoteClick !== 'off',
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteClick';
      style.textContent = `${tipCss}${CSS}
.cyextv-tip.cyextv-emote-card{pointer-events:auto;overflow:auto;overscroll-behavior:contain;width:300px;padding:13px;background:#2b2b2d;overflow-wrap:anywhere;z-index:2147482999}
.cyextv-emote-card .cyextv-tip-part{display:grid;grid-template-columns:82px minmax(0,1fr);gap:4px 12px;align-items:start}
.cyextv-emote-card img{grid-row:1/4;width:82px;height:82px;object-fit:contain;background:#18181b;padding:5px;margin:0;box-sizing:border-box}
.cyextv-emote-card .cyextv-tip-name{font-size:16px;line-height:1.25;padding-right:20px;grid-column:2}
.cyextv-emote-card .cyextv-tip-by{color:#bcbec6;grid-column:2}
.cyextv-emote-card button,.cyextv-emote-card a{display:inline-block;padding:4px;color:inherit;background:none;border:0;border-radius:3px;font:inherit;cursor:pointer}
.cyextv-emote-card .cx-dismiss{position:absolute;right:7px;top:5px;font-size:18px}
.cyextv-emote-card .cx-copy{justify-self:start;grid-column:2;color:#ccc;padding:0 3px}
.cyextv-emote-card dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:12px 0 0}
.cyextv-emote-card dt{color:#bcbec6}
.cyextv-emote-card dd{margin:0}
.cyextv-emote-card .cx-emote-actions{display:flex;flex-wrap:wrap;justify-content:space-between;gap:3px;border-top:1px solid #ffffff20;padding-top:8px;margin-top:12px}
.cyextv-emote-card :is(button,a):hover{background:#ffffff25}
:is(${c.site.messageSelector},.cyextv-uc-row) .${EMOTE_CLASS}{cursor:pointer}`;
      c.doc.head.append(style);
      c.doc.addEventListener('keydown', escape, true);
      c.doc.defaultView?.addEventListener('resize', close);
      c.doc.addEventListener('click', onClick, true);
    },
    stop() {
      close();
      ctx?.doc.removeEventListener('keydown', escape, true);
      ctx?.doc.defaultView?.removeEventListener('resize', close);
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx?.doc.getElementById(TOAST_ID)?.remove();
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
