// Pick a chat line without the mouse (cyex deck's line selection): Alt+Up and Alt+Down move a
// marker over chat's lines, newest first, and chat holds still while one is picked. Then R or
// Enter replies (the site's own reply), M mentions them in the message box, C copies the line,
// P pins it (mods: the site's own Pin, needs a live check), Esc lets go. Only an attribute and an
// outline on the site's line; nothing of it is replaced.
import { idOf } from '../by-id';
import { insertAtCaret } from '../composer/editor';
import { lineText } from '../lines/messages';
import { pageRole } from '../moderation/roles';
import { isTyping } from '../people/shortcuts';
import type { Feature, FeatureContext } from '../types';
import { chatMoved, holdChat } from './pause';

const ATTR = 'data-cyextv-selected';
const STYLE_ID = 'cyextv-line-select';
const CSS = `[${ATTR}]{background:color-mix(in srgb,currentColor 16%,transparent)!important;border-radius:var(--cx-r-c)}@media(forced-colors:active){[${ATTR}],[${ATTR}] *{forced-color-adjust:none;background:Highlight!important;color:HighlightText!important}}`;
/** The site's "more options" button on a line and its menu's Pin entry (Twitch; live check). */
const MORE = ['button[data-test-selector*="more-options" i]', 'button[data-a-target*="more-options" i]', 'button[aria-label*="more options" i]', 'button[aria-label*="more actions" i]'];
const MENU_ITEMS = '[role="menu"] [role="menuitem"], [role="menu"] button, [role="dialog"] button, .tw-balloon button';
/** How long the site's menu gets to open before Pin is looked for. */
export const MENU_WAIT_MS = 150;

export function lineSelect(): Feature {
  let ctx: FeatureContext | null = null;
  let picked: Element | null = null;
  /** The picked message, for a row the site makes anew (Kick). */
  let pickedId: string | null = null;
  let style: HTMLStyleElement | null = null;
  /** The message box had focus when the first line was picked: it gets it back on Esc. */
  let fromInput = false;

  /** Lines that can be picked: on the page and not hidden by us. */
  const lines = (): Element[] => {
    if (!ctx) return [];
    const list = ctx.site.chatList(ctx.doc);
    return list ? ctx.site.messages(list).filter((m) => !m.closest('[data-cyextv-hidden]')) : [];
  };

  const pick = (m: Element | null) => {
    picked?.removeAttribute(ATTR);
    picked = m;
    pickedId = m && ctx ? idOf(ctx.site, m) : null;
    if (m) {
      m.setAttribute(ATTR, '');
      (m as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    }
    holdChat('select', !!m);
    // The line may have been out of view: chat is held where it shows.
    if (m) chatMoved();
  };

  const move = (dir: -1 | 1) => {
    const all = lines();
    if (!all.length) return;
    const at = picked ? all.indexOf(picked) : -1;
    // None yet (or it scrolled away): Up starts at the newest line.
    if (at < 0) return pick(dir < 0 ? all[all.length - 1]! : null);
    const next = all[at + dir];
    pick(next ?? (dir > 0 ? null : picked));
  };

  const input = () => (ctx ? ctx.site.chatInput(ctx.doc) : null);

  const act = (key: string): boolean => {
    if (!ctx || !picked?.isConnected) return false;
    const m = picked;
    const login = ctx.site.login(m);
    switch (key) {
      case 'r':
      case 'enter': {
        const reply = ctx.site.lineButton?.(m, 'reply');
        if (reply) reply.click();
        else if (login) mention(login);
        break;
      }
      case 'm':
        if (login) mention(login);
        break;
      case 'c': {
        const body = ctx.site.body(m);
        const text = body ? lineText(body) : '';
        if (text) void ctx.doc.defaultView?.navigator.clipboard?.writeText(text).catch(() => {});
        break;
      }
      case 'p': {
        const role = pageRole(ctx.doc);
        if (role !== 'mod' && role !== 'broadcaster' && role !== 'lead') return false;
        pin(m);
        break;
      }
      default:
        return false;
    }
    pick(null);
    return true;
  };

  const mention = (login: string) => {
    const box = input();
    if (!box || !ctx) return;
    box.focus();
    insertAtCaret(ctx.doc, box, `@${login} `);
  };

  /** The site's own Pin: a button on the line, else its "more options" menu's entry. */
  const pin = (m: Element) => {
    if (!ctx) return;
    const direct = ctx.site.lineButton?.(m, 'pin');
    if (direct) return direct.click();
    const more = MORE.flatMap((s) => [...m.querySelectorAll<HTMLElement>(s)])[0];
    if (!more) return;
    more.click();
    const doc = ctx.doc;
    setTimeout(() => {
      const item = [...doc.querySelectorAll<HTMLElement>(MENU_ITEMS)].find((b) => /^\s*pin\b/i.test(b.textContent ?? '') && !b.closest('[data-cyextv]'));
      item?.click();
    }, MENU_WAIT_MS);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!ctx || e.isComposing) return;
    const active = ctx.doc.activeElement;
    const inInput = !!active && active === input();
    // Alt+Up/Down: anywhere but another text field (the message box is fine).
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (isTyping(active) && !inInput) return;
      e.preventDefault();
      e.stopPropagation();
      if (!picked && inInput) {
        fromInput = true;
        (active as HTMLElement).blur();
      }
      move(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (!picked) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      pick(null);
      if (fromInput) input()?.focus();
      fromInput = false;
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(active)) return;
    if (act(e.key.toLowerCase())) {
      e.preventDefault();
      e.stopPropagation();
      fromInput = false;
    }
  };

  // A click anywhere lets go of the picked line.
  const onDown = () => {
    if (picked) pick(null);
  };

  return {
    id: 'lineSelect',
    enabled: (s) => s.chat.shortcuts,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('pointerdown', onDown, true);
    },
    message(message) {
      if (!ctx || !pickedId || message === picked || idOf(ctx.site, message) !== pickedId) return;
      picked?.removeAttribute(ATTR);
      picked = message;
      message.setAttribute(ATTR, '');
    },
    stop() {
      pick(null);
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.removeEventListener('pointerdown', onDown, true);
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
