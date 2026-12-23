// Quick replies (cyex deck): saved phrases, up to 20 of 500 characters, kept on this device. A
// button by the message box opens a short list; a click (or Enter) puts the phrase in the box at
// the caret, without sending. "Save this message" keeps what the box holds as a new phrase;
// the cross removes one (with the rest editable on the settings page, Writing → Quick replies).
import { boxText } from '../moderation/send';
import { svg } from '../moderation/style';
import { orToast } from '../../ui/not-saved';
import { iconButtonCss } from '../../ui/site-tokens';
import type { Feature, FeatureContext } from '../types';
import { insertAtCaret, restoreCaret, saveCaret, type Saved } from './editor';
import { type LocalLists, QUICK_LENGTH, QUICK_MAX, localLists } from './lists';
import { type Popover, openPopover, place } from './popover';

const HOST_ID = 'cyextv-quick-replies';
const CHECK_MS = 1000;
const BUTTON_CSS = iconButtonCss('.cyextv-qr-btn');
// Lucide "message-square-text".
/** A speech bubble with two lines of text, as one path. */
const ICON = 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM13 8H7M17 12H7';

export function quickReplies(lists: LocalLists = localLists): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let button: HTMLButtonElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let pop: Popover | null = null;
  let saved: Saved = null;
  let off: (() => void) | null = null;
  let cleanup: (() => void) | null = null;

  const ensureButton = () => {
    if (!ctx) return;
    const slot = ctx.site.inputButtonSlot(ctx.doc);
    if (!slot?.parentNode) return;
    if (button?.isConnected && (slot === button || button.nextElementSibling === slot || button.parentNode === slot.parentNode)) return;
    if (!button) {
      button = ctx.doc.createElement('button');
      button.type = 'button';
      button.className = 'cyextv-qr-btn';
      button.title = 'Quick replies';
      button.setAttribute('aria-label', 'Quick replies');
      button.setAttribute('data-cyextv', '');
      button.setAttribute('aria-haspopup', 'menu');
      button.setAttribute('aria-expanded', 'false');
      button.append(svg(ctx.doc, ICON));
      // The message box keeps its focus and caret.
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => (pop ? close(true) : open()));
    }
    slot.parentNode.insertBefore(button, slot);
  };

  const close = (focusBox: boolean) => {
    cleanup?.();
    cleanup = null;
    pop?.close();
    pop = null;
    button?.setAttribute('aria-expanded', 'false');
    if (focusBox && ctx) {
      const box = ctx.site.chatInput(ctx.doc);
      if (box) restoreCaret(ctx.doc, box, saved);
    }
  };

  const pick = (text: string) => {
    if (!ctx) return;
    const box = ctx.site.chatInput(ctx.doc);
    close(false);
    if (!box) return;
    restoreCaret(ctx.doc, box, saved);
    insertAtCaret(ctx.doc, box, text);
  };

  const draw = () => {
    if (!ctx || !pop) return;
    const doc = ctx.doc;
    const items = lists.quickReplies.list();
    const panel = pop.panel;
    // Focus stays on the row it was on, or the nearest one left: outside the list, Esc wouldn't reach it.
    const had = pop.root.activeElement as HTMLElement | null;
    const rowAt = had ? [...panel.querySelectorAll('.row')].findIndex((r) => r.contains(had)) : -1;
    panel.replaceChildren();
    const head = doc.createElement('div');
    head.className = 'head';
    head.textContent = 'Quick replies';
    panel.append(head);
    const list = doc.createElement('ul');
    list.className = 'list';
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', 'Quick replies');
    if (!items.length) {
      const empty = doc.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'None yet. Type a message and save it here.';
      list.append(empty);
    }
    for (const text of items) {
      const row = doc.createElement('li');
      row.className = 'row';
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'item';
      item.setAttribute('role', 'menuitem');
      item.textContent = text.length > 120 ? `${text.slice(0, 120)}…` : text;
      item.title = text;
      item.addEventListener('click', () => pick(text));
      const x = doc.createElement('button');
      x.type = 'button';
      x.className = 'x';
      x.append(svg(doc, 'M18 6 6 18M6 6l12 12'));
      x.title = 'Remove';
      x.setAttribute('aria-label', `Remove “${text.slice(0, 40)}”`);
      x.addEventListener('click', () => void orToast(doc, lists.quickReplies.set(lists.quickReplies.list().filter((t) => t !== text))));
      row.append(item, x);
      list.append(row);
    }
    panel.append(list);
    const box = ctx.site.chatInput(doc);
    const current = box ? boxText(box).trim() : '';
    const foot = doc.createElement('div');
    foot.className = 'foot';
    const save = doc.createElement('button');
    save.type = 'button';
    save.className = 'btn';
    save.textContent = 'Save this message';
    save.disabled = !current || items.length >= QUICK_MAX || items.includes(current.slice(0, QUICK_LENGTH));
    save.title = items.length >= QUICK_MAX ? `Up to ${QUICK_MAX} replies` : 'Keeps what the message box holds';
    save.addEventListener('click', () => void orToast(doc, lists.quickReplies.set([...lists.quickReplies.list(), current])));
    foot.append(save);
    panel.append(foot);
    if (!had) return;
    if (button) place(pop, button);
    const rows = [...panel.querySelectorAll('.row')];
    const row = rows[rowAt < 0 ? rows.length - 1 : Math.min(rowAt, rows.length - 1)];
    (row?.querySelector<HTMLElement>(had.matches('.x') ? '.x' : '.item') ?? (save.disabled ? panel : save)).focus();
  };

  const open = () => {
    if (!ctx || !button) return;
    const doc = ctx.doc;
    const box = ctx.site.chatInput(doc);
    saved = box ? saveCaret(doc, box) : null;
    pop = openPopover(doc, HOST_ID, ctx.settings.theme, 'Quick replies');
    draw();
    place(pop, button);
    button.setAttribute('aria-expanded', 'true');
    pop.root.querySelector<HTMLElement>('.item, .btn:not([disabled])')?.focus();
    const host = pop.host;
    const outside = (e: Event) => {
      if (!e.composedPath().includes(host) && !e.composedPath().includes(button!)) close(false);
    };
    const key = (e: KeyboardEvent) => {
      if (!pop) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...pop.root.querySelectorAll<HTMLElement>('.item')];
      if (!items.length) return;
      const i = items.indexOf(pop.root.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
      e.preventDefault();
    };
    doc.addEventListener('pointerdown', outside, true);
    host.addEventListener('keydown', key);
    const resized = () => close(false);
    doc.defaultView?.addEventListener('resize', resized);
    cleanup = () => {
      doc.defaultView?.removeEventListener('resize', resized);
      doc.removeEventListener('pointerdown', outside, true);
      host.removeEventListener('keydown', key);
    };
  };

  return {
    id: 'quickReplies',
    enabled: (s) => s.composer.quickReplies,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-qr-style';
      style.textContent = BUTTON_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      ensureButton();
      timer = setInterval(ensureButton, CHECK_MS);
      off = lists.quickReplies.subscribe(() => draw());
    },
    stop() {
      close(false);
      off?.();
      off = null;
      if (timer) clearInterval(timer);
      timer = null;
      button?.remove();
      button = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
