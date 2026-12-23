// Chat actions stay separate from picker insertion and native Twitch emotes.
import { emoteOf, hiddenEmotes } from '../cleanup/hide-emote';
import { siteEmoteUrl, visibleSets } from '../../site-emotes';
import { day } from '../people/card-logs';
import { beside, preview, CSS as tipCss } from '../cleanup/rich-tooltips';
import type { Feature, FeatureContext } from '../types';
import { EMOTE_CLASS } from '../../chat/render';
import { insertAtCaret } from './editor';
import { askEmote } from './insert-event';

const TOAST_ID = 'cyextv-toast';
/** On the page while our card is open, so the site's own emote tooltip stays out of the way. */
const OPEN = 'cyextvEmoteCard';
const TOAST_MS = 1400;
/** How often an open card checks it is still on the channel it opened on. */
const CHANNEL_CHECK_MS = 500;
/** On an emote we made focusable for the keyboard. */
const KEY = 'data-cyextv-key';
const KEY_ATTRS = [KEY, 'tabindex', 'role', 'aria-label'];
const TWITCH_EMOTE = /^https:\/\/static-cdn\.jtvnw\.net\/emoticons\/v[12]\/([\w-]+)\//;
const CSS = `#${TOAST_ID}{position:fixed;left:50%;bottom:24px;translate:-50% 0;z-index:2147483646;padding:6px 10px;border:1px solid #43454d;border-radius:3px;background:#26272c;color:#e8e8ea;font:600 12px/1.4 'IBM Plex Sans','Segoe UI',system-ui,sans-serif;pointer-events:none}`;

/** One of the site's own emotes (not drawn by us), as the card shows it. */
type Own = { id: string; provider: 'twitch' | 'kick'; big: string };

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
  /** Where focus was when the card opened (the message box, say): it goes back there on close. */
  let returnTo: HTMLElement | null = null;
  /** Focus at the last mouse press: the browser blurs the message box before the click lands. */
  let pressedFrom: { from: HTMLElement; target: Node } | null = null;
  /** While a card is open: the check that closes it once the channel changes. */
  let channelTimer: ReturnType<typeof setInterval> | null = null;
  /** The page a card opened on (its path names the channel). Kick changes channel without restarting features. */
  const where = (c: FeatureContext) => c.doc.location?.pathname ?? '';
  function close() {
    if (channelTimer) clearInterval(channelTimer);
    channelTimer = null;
    // Only when focus is still ours: a click elsewhere has put it where it belongs already.
    const active = card?.ownerDocument.activeElement;
    const ours = !!card && (!active || active === card.ownerDocument.body || card.contains(active));
    card?.remove();
    if (ours && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    card = anchor = returnTo = null;
    if (ctx) delete ctx.doc.documentElement.dataset[OPEN];
  }
  function insert(name: string, kickId?: string) {
    if (!ctx) return;
    const input = ctx.site.chatInput(ctx.doc);
    if (!input) return;
    close();
    input.focus();
    // One of Kick's own goes in as an emote, or as its code when the editor won't take it.
    if (!kickId) insertAtCaret(ctx.doc, input, name + ' ');
    else if (!askEmote(ctx.doc, input, kickId, name)) insertAtCaret(ctx.doc, input, `[emote:${kickId}:${name}] `);
  }
  function copy(name: string, label = name) {
    const clip = ctx?.doc.defaultView?.navigator.clipboard;
    if (!clip) return toast('Clipboard unavailable');
    void clip.writeText(name).then(() => toast('Copied ' + label), () => toast('Copy failed'));
  }
  function show(c: FeatureContext, target: HTMLElement, name: string, own?: Own, from?: HTMLElement | null) {
    const { doc, site } = c;
    doc.querySelector('.cyextv-tip[role="tooltip"]')?.remove();
    const panel = doc.createElement('div');
    panel.className = 'cyextv-tip cyextv-emote-card';
    panel.dataset.site = site.platform;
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
    const id = own?.id ?? target.dataset.id;
    const provider = own?.provider ?? target.dataset.provider;
    const data = own ? doc.createElement('span') : target;
    if (own) Object.assign(data.dataset,{provider,name,big:own.big});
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
    if (own) {
      const set = visibleSets.get(doc)?.find(s => s.emotes.some(e => e.id === own.id));
      // Kick names its sets ("<channel> subscribers", "Global", "Emojis"); Twitch's read as before.
      if (set) fact('Set', set.owner?.name || (own.provider === 'kick' ? set.title : '') || 'Global');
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
    if (site.chatInput(doc)) footer.append(action('Insert', () => insert(name, own?.provider === 'kick' ? own.id : undefined)));
    const emote = !own && c.settings.chat.emoteHide && emoteOf(target);
    if (emote) {
      const hidden = hiddenEmotes.has(emote);
      footer.append(action(hidden ? 'Show' : 'Hide', () => {
        close();
        void (hidden ? hiddenEmotes.remove(emote) : hiddenEmotes.add(emote)).catch(() => toast('Could not save emote preference'));
      }));
    }
    anchor = target;
    if (!card) {
      // A mouse open: where focus was before the press (gone if it was in a card just closed).
      const active = from?.isConnected ? from : doc.activeElement;
      returnTo = active instanceof HTMLElement && active !== doc.body ? active : null;
    }
    card = panel;
    const position = () => { if (panel === card && target.isConnected) beside(panel, target, site.messageSelector); };
    panel.addEventListener('load', position, true);
    if (site.platform === 'kick') doc.documentElement.dataset[OPEN] = '';
    if (!channelTimer) {
      const opened = where(c);
      channelTimer = setInterval(() => { if (ctx !== c || where(c) !== opened) close(); }, CHANNEL_CHECK_MS);
    }
    doc.body.append(panel);
    position();
    dismiss.focus({preventScroll:true});
  }
  function escape(e: KeyboardEvent) {
    if (card && e.key === 'Escape') { e.stopPropagation(); close(); }
  }
  const onClick = (e: MouseEvent) => {
    // Only the press that led to this click counts (the click lands on it or an ancestor).
    const pressed = pressedFrom && e.target instanceof Node && e.target.contains(pressedFrom.target) ? pressedFrom.from : null;
    pressedFrom = null;
    if (!ctx || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;

    if (card?.contains(e.target as Node)) return;
    if (!(e.target instanceof Element)) return close();
    const selector = ctx.site.messageSelector + ', .cyextv-uc-row';
    let target = e.target.closest<HTMLElement>('.' + EMOTE_CLASS);
    let own: Own | undefined;
    let ownName = '';
    const row = !target && ctx.site.nativeEmote && ctx.settings.chat.emoteClick === 'card' ? e.target.closest(selector) : null;
    for (let n: Element | null = row && e.target; n && n !== row; n = n.parentElement) {
      const found = ctx.site.nativeEmote!(n);
      if (!found) continue;
      own = { id: found.id, provider: ctx.site.platform, big: found.url };
      ownName = found.name;
      target = n as HTMLElement;
      // The site's own click handlers on the line stay out of it.
      e.stopPropagation();
      break;
    }
    if (!target && ctx.site.platform === 'twitch' && ctx.settings.chat.emoteClick === 'card') {
      const img = e.target.closest('button,[data-a-target="emote-name"]')?.querySelector('img') ?? e.target;
      if (img instanceof HTMLImageElement && img.alt && img.closest(selector)) {
        const id = TWITCH_EMOTE.exec(img.src)?.[1];
        if (id) {
          own = { id, provider: 'twitch', big: siteEmoteUrl(id, 2, ctx.settings.animations !== 'on') };
          ownName = img.alt;
          target = img;
          e.stopPropagation();
        }
      }
    }
    const name = own ? ownName : clickedEmote(target,selector);
    if (!name) return close();
    const same = anchor === target;
    close();
    if (!target || same) return;
    e.preventDefault();
    const mode = ctx.settings.chat.emoteClick;
    if (mode === 'insert') insert(name);
    else if (mode === 'copy') copy(name);
    else if (mode === 'card') show(ctx, target, name, own, pressed);
  };

  // Keyboard: emotes are never Tab stops (a busy chat has hundreds). Only the line that has focus
  // gets its emotes made focusable; the arrows walk them, Enter or Space does what a click does.
  const lines = () => ctx!.site.messageSelector + ', .cyextv-uc-row';
  /** A line's emotes in reading order, made focusable on the way. */
  function reachable(line: Element): HTMLElement[] {
    const { site, settings } = ctx!;
    const found: HTMLElement[] = [];
    for (const el of line.querySelectorAll<HTMLElement>(`.${EMOTE_CLASS}, img`)) {
      let name: string | undefined;
      if (el.classList.contains(EMOTE_CLASS)) name = el.dataset.name;
      else if (settings.chat.emoteClick === 'card' && !el.closest(`.${EMOTE_CLASS}`)) {
        name = site.nativeEmote?.(el)?.name;
        if (!name && site.platform === 'twitch' && TWITCH_EMOTE.test((el as HTMLImageElement).src)) name = (el as HTMLImageElement).alt;
      }
      if (!name) continue;
      if (!el.hasAttribute(KEY)) {
        el.setAttribute(KEY, '');
        el.setAttribute('tabindex', '-1');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', name);
      }
      found.push(el);
    }
    return found;
  }
  const unmark = (el: Element) => KEY_ATTRS.forEach((a) => el.removeAttribute(a));
  /** What had focus in a line before the arrows moved onto its emotes. */
  let walkedFrom: HTMLElement | null = null;
  const onFocus = (e: FocusEvent) => {
    const line = e.target instanceof Element ? e.target.closest(lines()) : null;
    if (line) reachable(line);
  };
  // A mouse press never focuses an emote: clicking stays as it was.
  const onPress = (e: MouseEvent) => {
    // Capture phase, before the press moves focus.
    const active = ctx?.doc.activeElement;
    pressedFrom = active instanceof HTMLElement && active !== ctx?.doc.body && e.target instanceof Node ? { from: active, target: e.target } : null;
    const el = e.target instanceof Element ? e.target.closest(`[${KEY}]`) : null;
    if (el) unmark(el);
  };
  const onKey = (e: KeyboardEvent) => {
    // A key's click (Enter on an emote) is not the mouse's.
    pressedFrom = null;
    const at = e.target;
    if (!ctx || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !(at instanceof HTMLElement)) return;
    const press = e.key === 'Enter' || e.key === ' ';
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (press && at.hasAttribute(KEY)) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) at.click();
      return;
    }
    if (!step || at.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    const line = at.closest(lines());
    if (!line) return;
    const emotes = reachable(line);
    const index = emotes.indexOf(at);
    let next: HTMLElement | undefined;
    if (index >= 0) next = emotes[index + step] ?? (step < 0 && walkedFrom && line.contains(walkedFrom) ? walkedFrom : undefined);
    else if (step > 0) {
      next = emotes.find((el) => at.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (next) walkedFrom = at;
    }
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  };

  return {
    id: 'emoteClick',
    enabled: (s) => s.chat.emoteClick !== 'off',
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteClick';
      style.textContent = `${tipCss}${CSS}
.cyextv-tip.cyextv-emote-card{--cx-card:#2b2b2d;--cx-well:#18181b;--cx-dim:#bcbec6;--cx-line:#ffffff20;--cx-hover:#ffffff25;pointer-events:auto;overflow:auto;overscroll-behavior:contain;width:300px;padding:13px;background:var(--cx-card);overflow-wrap:anywhere;z-index:2147482999}
.cyextv-tip.cyextv-emote-card[data-site="kick"]{--cx-card:rgb(24,27,31);--cx-well:rgb(9,11,15);--cx-text:#fff;--cx-dim:rgb(169,173,181);--cx-line:color-mix(in srgb,var(--cx-text) 13%,transparent);--cx-hover:color-mix(in srgb,var(--cx-text) 12%,transparent);color:var(--cx-text);border-color:var(--cx-line);border-radius:8px;font-family:Inter,system-ui,sans-serif}
.cyextv-emote-card[data-site="kick"] :is(img,button,a){border-radius:4px}
html[data-cyextv-corners="sharp"] .cyextv-emote-card[data-site="kick"] :is(img,button,a){border-radius:3px}
html[data-cyextv-corners="sharp"] .cyextv-tip.cyextv-emote-card[data-site="kick"]{border-radius:3px}
.cyextv-emote-card .cyextv-tip-part{display:grid;grid-template-columns:82px minmax(0,1fr);gap:4px 12px;align-items:start}
.cyextv-emote-card img{grid-row:1/4;width:82px;height:82px;object-fit:contain;background:var(--cx-well);padding:5px;margin:0;box-sizing:border-box}
.cyextv-emote-card .cyextv-tip-name{font-size:16px;line-height:1.25;padding-right:20px;grid-column:2}
.cyextv-emote-card .cyextv-tip-by{color:var(--cx-dim);grid-column:2}
.cyextv-emote-card button,.cyextv-emote-card a{display:inline-block;padding:4px;color:inherit;background:none;border:0;border-radius:3px;font:inherit;cursor:pointer}
.cyextv-emote-card .cx-dismiss{position:absolute;right:7px;top:5px;font-size:18px;line-height:1;width:24px;height:24px;padding:0;display:grid;place-items:center}
.cyextv-emote-card .cx-copy{justify-self:start;grid-column:2;color:#ccc;padding:0 3px}
.cyextv-emote-card[data-site="kick"] .cx-copy{color:var(--cx-dim)}
.cyextv-emote-card dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:12px 0 0}
.cyextv-emote-card dt{color:var(--cx-dim)}
.cyextv-emote-card dd{margin:0}
.cyextv-emote-card .cx-emote-actions{display:flex;flex-wrap:wrap;justify-content:space-between;gap:3px;border-top:1px solid var(--cx-line);padding-top:8px;margin-top:12px}
.cyextv-emote-card :is(button,a):hover{background:var(--cx-hover)}
/* Kick: a wrapped action fills its row instead of sitting alone at one end. */
.cyextv-emote-card[data-site="kick"] .cx-emote-actions > *{flex:1 0 auto;text-align:center;white-space:nowrap}
html[data-cyextv-emote-card] [data-radix-popper-content-wrapper]:has([role="tooltip"]){display:none!important}
${c.site.nativeEmote && c.settings.chat.emoteClick === 'card' ? `${c.site.messageSelector} [data-emote-id]{cursor:pointer}` : ''}
:is(${c.site.messageSelector},.cyextv-uc-row) .${EMOTE_CLASS}{cursor:pointer}
[${KEY}]:focus-visible{outline:2px solid currentColor;outline-offset:1px}`;
      c.doc.head.append(style);
      c.doc.addEventListener('keydown', escape, true);
      c.doc.defaultView?.addEventListener('resize', close);
      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('focusin', onFocus);
      c.doc.addEventListener('mousedown', onPress, true);
    },
    stop() {
      close();
      ctx?.doc.removeEventListener('keydown', escape, true);
      ctx?.doc.defaultView?.removeEventListener('resize', close);
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.removeEventListener('focusin', onFocus);
      ctx?.doc.removeEventListener('mousedown', onPress, true);
      ctx?.doc.querySelectorAll(`[${KEY}]`).forEach(unmark);
      walkedFrom = null;
      pressedFrom = null;
      ctx?.doc.getElementById(TOAST_ID)?.remove();
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
