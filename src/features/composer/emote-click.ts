// Chat actions stay separate from picker insertion and native Twitch emotes.
import { emoteOf, hiddenEmotes } from '../cleanup/hide-emote';
import { adderName } from '../../providers/seventv';
import { siteEmoteUrl, visibleSets } from '../../site-emotes';
import { day } from '../people/card-logs';
import { beside, preview, CSS as tipCss } from '../cleanup/rich-tooltips';
import type { Feature, FeatureContext } from '../types';
import { EMOTE_CLASS } from '../../chat/render';
import { insertAtCaret } from './editor';
import { svg } from '../moderation/style';
import { orToast } from '../../ui/not-saved';
import { closeToast, siteToast } from '../../ui/site-toast';
import { onPressOutside } from '../../ui/outside';
import { slimScroll } from '../../ui/scrollbar';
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

  function toast(text: string) {
    if (ctx) siteToast(ctx.doc, TOAST_ID, text, { ms: TOAST_MS });
  }

  let card: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  /** Where focus was when the card opened (the message box, say): it goes back there on close. */
  let returnTo: HTMLElement | null = null;
  /** Focus at the last mouse press: the browser blurs the message box before the click lands. */
  let pressedFrom: { from: HTMLElement; target: Node } | null = null;
  /** While a card is open: the check that closes it once the channel changes. */
  let channelTimer: ReturnType<typeof setInterval> | null = null;
  /** While a card is open: the watch for a press outside it. */
  let unwatch: (() => void) | null = null;
  /** The page a card opened on (its path names the channel). Kick changes channel without restarting features. */
  const where = (c: FeatureContext) => c.doc.location?.pathname ?? '';
  function close() {
    if (channelTimer) clearInterval(channelTimer);
    channelTimer = null;
    unwatch?.();
    unwatch = null;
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
    if (!clip) return toast('Couldn’t copy. Allow clipboard access and try again.');
    void clip.writeText(name).then(() => toast('Copied ' + label), () => toast('Couldn’t copy. Allow clipboard access and try again.'));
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
    const dismiss = action('', close);
    dismiss.append(svg(doc, 'M18 6 6 18M6 6l12 12'));
    dismiss.title = 'Close';
    dismiss.setAttribute('aria-label','Close');
    dismiss.className = 'cx-dismiss';
    const id = own?.id ?? target.dataset.id;
    const provider = own?.provider ?? target.dataset.provider;
    const data = own ? doc.createElement('span') : target;
    if (own) Object.assign(data.dataset,{provider,name,big:own.big});
    preview(doc, data, panel);
    const heading = panel.querySelector('.cyextv-tip-name');
    const copyName = action('', () => copy(name));
    copyName.className = 'cx-copy';
    copyName.title = 'Copy name';
    copyName.setAttribute('aria-label', 'Copy name');
    copyName.append(svg(doc, 'M8 8h12v13H8z M4 16H3V3h12v1'));
    const nameRow = doc.createElement('div');
    nameRow.className = 'cx-name-row';
    heading?.replaceWith(nameRow);
    if (heading) nameRow.append(heading, copyName);
    panel.querySelectorAll<HTMLElement>('.cyextv-tip-name').forEach((n) => { n.title = n.textContent ?? ''; });
    const facts = doc.createElement('dl');
    const fact = (label:string, value:string) => {
      const key = doc.createElement('dt'), val = doc.createElement('dd');
      key.textContent = label;
      val.textContent = value;
      facts.append(key,val);
      return val;
    };
    if (own) {
      const set = visibleSets.get(doc)?.find(s => s.emotes.some(e => e.id === own.id));
      if (set?.owner?.name) fact('Channel', set.owner.name);
    } else {
      const entry = c.index?.find(name,target.closest<HTMLElement>('[data-cyextv-uid]')?.dataset.cyextvUid);
      if (entry && entry.id === id && entry.provider === provider) {
        if (entry.original) {
          const original = doc.createElement('div');
          original.className = 'cyextv-tip-by';
          original.textContent = 'Originally ' + entry.original;
          original.title = entry.original;
          nameRow.after(original);
        }
        if (entry.addedBy) fact('Added by',entry.addedBy);
        else if (entry.adder && c.fetch) {
          // Its line is there from the start, so nothing moves when the name comes in.
          const by = fact('Added by','…');
          void adderName(c.fetch, entry.adder).then((n) => { by.textContent = n ?? 'Unknown'; });
        }
        if (entry.addedAt) fact('Added',day(entry.addedAt));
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
        void orToast(doc, hidden ? hiddenEmotes.remove(emote) : hiddenEmotes.add(emote));
      }));
    }
    anchor = target;
    if (!card) {
      // A mouse open: where focus was before the press (gone if it was in a card just closed).
      const active = from?.isConnected ? from : doc.activeElement;
      returnTo = active instanceof HTMLElement && active !== doc.body ? active : null;
    }
    card = panel;
    // A press on its emote is left to the click, which closes it too.
    unwatch ??= onPressOutside(doc, (n) => !!card?.contains(n) || !!anchor?.contains(n), close);
    const position = () => { if (panel === card && target.isConnected) beside(panel, target); };
    panel.addEventListener('load', position, true);
    if (site.platform === 'kick') doc.documentElement.dataset[OPEN] = '';
    if (!channelTimer) {
      const opened = where(c);
      channelTimer = setInterval(() => { if (ctx !== c || where(c) !== opened) close(); }, CHANNEL_CHECK_MS);
    }
    doc.body.append(panel);
    // As wide as its name needs, then fixed: what comes in later never resizes it.
    panel.style.width = Math.ceil(panel.getBoundingClientRect().width) + 'px';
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
      // Every rule names both classes: the hover preview has the same styles, and may come later in the page.
      style.textContent = `${tipCss}
.cyextv-tip.cyextv-emote-card{pointer-events:auto;overflow:auto;overscroll-behavior:contain;min-width:min(300px,100vw - 16px);max-width:min(420px,100vw - 16px);padding:13px;overflow-wrap:anywhere;z-index:2147482999}${slimScroll('.cyextv-tip.cyextv-emote-card')}
.cyextv-tip.cyextv-emote-card :is(img,button,a){border-radius:var(--cx-r-c)}
.cyextv-tip.cyextv-emote-card .cyextv-tip-part{position:relative;box-sizing:content-box;min-height:82px;padding-left:94px}
.cyextv-tip.cyextv-emote-card img{position:absolute;left:0;width:82px;height:82px;object-fit:contain;background:var(--cx-well);padding:5px;margin:0;box-sizing:border-box}
.cyextv-tip.cyextv-emote-card .cx-name-row{display:flex;align-items:center;gap:4px;min-width:0;padding-right:24px}
.cyextv-tip.cyextv-emote-card .cyextv-tip-name{font-size:16px;line-height:24px;min-width:0}
.cyextv-tip.cyextv-emote-card .cyextv-tip-part>.cyextv-tip-by{margin-top:4px}
.cyextv-tip.cyextv-emote-card :is(.cyextv-tip-name,.cyextv-tip-by,dd){overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cyextv-tip.cyextv-emote-card button,.cyextv-tip.cyextv-emote-card a{display:inline-block;padding:4px;color:inherit;background:none;border:0;font:inherit;cursor:pointer}
.cyextv-tip.cyextv-emote-card .cx-dismiss{position:absolute;right:5px;top:5px;font-size:18px;line-height:1;width:28px;height:28px;padding:0;display:grid;place-items:center}
.cyextv-tip.cyextv-emote-card :is(.cx-dismiss,.cx-copy) svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.cyextv-tip.cyextv-emote-card .cx-copy{flex:none;width:24px;height:24px;padding:0;display:grid;place-items:center;color:var(--cx-muted)}
.cyextv-tip.cyextv-emote-card dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 14px;margin:12px 0 0}
.cyextv-tip.cyextv-emote-card dt{color:var(--cx-dim)}
.cyextv-tip.cyextv-emote-card dd{margin:0}
.cyextv-tip.cyextv-emote-card .cx-emote-actions{display:flex;flex-wrap:wrap;justify-content:space-between;gap:3px;border-top:1px solid var(--cx-border);padding-top:8px;margin-top:12px}
.cyextv-tip.cyextv-emote-card :is(button,a):hover{background:var(--cx-over)}
.cyextv-tip.cyextv-emote-card :is(button,a):focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-tip.cyextv-emote-card :is(button,a):active{opacity:.6}
/* Kick: a wrapped action fills its row instead of sitting alone at one end. */
.cyextv-tip.cyextv-emote-card[data-site="kick"] .cx-emote-actions > *{flex:1 0 auto;text-align:center;white-space:nowrap}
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
      if (ctx) closeToast(ctx.doc, TOAST_ID);
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
