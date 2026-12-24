// Typing a command into the site's own message box and sending it, as if the viewer had typed it.
// Whatever the viewer had started writing is put back afterwards. The text goes in with
// `execCommand('insertText')` (the sites' editors take that as typing), and is sent with an Enter
// key press on the box; when the editor doesn't take the Enter (nothing called preventDefault),
// the site's send button is clicked instead.
import { askInsert } from '../composer/insert-event';
import type { Site } from '../../sites/index';
import { siteToast } from '../../ui/site-toast';

const isField = (el: HTMLElement): el is HTMLTextAreaElement | HTMLInputElement => el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';

/** The box's text, with Kick's own emotes (pictures in its box) as their names. */
function written(box: HTMLElement): string {
  if (!box.querySelector('[data-emote-name]')) return box.textContent ?? '';
  let out = '';
  let emote = false;
  const read = (n: Node) => {
    const name = n.nodeType === 1 ? (n as Element).getAttribute('data-emote-name') : null;
    if (name) out += name;
    // Kick adds a space after an emote, before the one that was typed.
    else if (n.nodeType === 3) out += emote ? (n as Text).data.replace(/^  /, ' ') : (n as Text).data;
    else return n.childNodes.forEach(read);
    emote = !!name;
  };
  read(box);
  return out;
}

/** The box's text as typed. */
export function boxText(box: HTMLElement): string {
  return isField(box) ? box.value : written(box).replace(/​|﻿/g, '');
}

function fire(box: HTMLElement, text: string) {
  const win = box.ownerDocument.defaultView;
  const Ev = win?.InputEvent ?? win?.Event ?? Event;
  box.dispatchEvent(new Ev('input', { bubbles: true, inputType: 'insertText', data: text } as InputEventInit));
}

/** Replaces everything in the box with `text`. */
export function setBox(doc: Document, box: HTMLElement, text: string): void {
  box.focus?.();
  if (isField(box)) {
    box.value = '';
    box.setRangeText(text, 0, 0, 'end');
    fire(box, text);
    return;
  }
  // Twitch's and Kick's editors take it themselves (the page script): typing into Twitch's empty box
  // doesn't reach it, and Kick's shows typed text only a moment later.
  if (askInsert(doc, box, text, false, 'all')) return;
  const sel = doc.getSelection();
  if (sel) {
    const range = doc.createRange();
    range.selectNodeContents(box);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const exec = (doc as Document & { execCommand?: (c: string, ui: boolean, v?: string) => boolean }).execCommand;
  let typed = false;
  try {
    typed = typeof exec === 'function' && (text ? exec.call(doc, 'insertText', false, text) : exec.call(doc, 'delete', false)) === true;
  } catch {
    typed = false;
  }
  if (typed && boxText(box) === text) return;
  // jsdom and odd editors: write the text and say so.
  box.replaceChildren(doc.createTextNode(text));
  if (sel) {
    const end = doc.createRange();
    end.selectNodeContents(box);
    end.collapse(false);
    sel.removeAllRanges();
    sel.addRange(end);
  }
  fire(box, text);
}

/** Set while we press the site's send button ourselves. */
let pressing = false;

/** The message box, when `e` is the viewer's own click on the site's send button. */
export function sendClicked(e: Event, doc: Document, site: Site): HTMLElement | null {
  if (pressing || !(e.target instanceof Node)) return null;
  const button = site.sendButton(doc);
  return button?.contains(e.target) ? site.chatInput(doc) : null;
}

/** Presses Enter in the box; clicks the send button when the editor ignored the key. */
export function submit(doc: Document, site: Site, box: HTMLElement): void {
  const before = boxText(box);
  const Key = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  const init: KeyboardEventInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true } as KeyboardEventInit;
  const down = new Key('keydown', init);
  // Marks our own Enter, so our /nuke catcher lets it through.
  (down as KeyboardEvent & { cyextv?: boolean }).cyextv = true;
  const taken = !box.dispatchEvent(down);
  box.dispatchEvent(new Key('keyup', init));
  if (!taken && site.chatInput(doc) === box && boxText(box) === before) {
    pressing = true;
    try {
      site.sendButton(doc)?.click();
    } finally {
      pressing = false;
    }
  }
}

/** False: there is no message box. Otherwise `done` says, a moment later, whether the text really went. */
export type Sender = (text: string, done?: (ok: boolean) => void) => boolean;
type Later = (fn: () => void, ms: number) => void;

/** A deferred Enter belongs to exactly one editor, route and draft. `done`: whether it was pressed. */
export function sendLater(
  doc: Document, site: Site, box: HTMLElement, text: string, restore: string | null,
  later: Later, active: () => boolean = () => true, done?: (ok: boolean) => void,
): void {
  const path = doc.location?.pathname;
  const current = () => active() && doc.location?.pathname === path && site.chatInput(doc) === box;
  setBox(doc, box, text);
  later(() => {
    // Kick adds a space after an emote at the end.
    if (!current() || boxText(box).trimEnd() !== text.trimEnd()) {
      done?.(false);
      return;
    }
    submit(doc, site, box);
    done?.(true);
    if (restore?.trim()) later(() => {
      if (current() && !boxText(box)) setBox(doc, box, restore);
    }, 120);
  }, 30);
}

/** What was typed into the box while our `text` stood in it, over the `draft` it replaced. */
function typedOver(now: string, text: string, draft: string): string {
  let start = 0;
  while (start < now.length && start < text.length && now[start] === text[start]) start++;
  let end = 0;
  while (end < now.length - start && end < text.length - start && now.at(-1 - end) === text.at(-1 - end)) end++;
  let typed = now;
  // All of our text is still there, with something typed into it or after it.
  if (start + end === text.length) typed = now.slice(start, now.length - end);
  // Only a piece of it is left, or none.
  else if (start + end === now.length) typed = '';
  // Its start is still there: never leave a piece of a command in the box.
  else if (start > 1) typed = now.slice(start);
  // The box hadn't taken our text yet, or added it to the draft.
  return draft && typed.startsWith(draft) ? typed.slice(draft.length) : typed;
}

/**
 * A sender for the queue: puts `text` in the box, sends it on the next frame (the editors update
 * their state from the input first), then puts the viewer's draft back, with whatever they typed
 * in the meantime. When they typed into it, or left the chat, nothing is sent.
 */
export function chatSender(doc: Document, site: Site, later: Later = (fn, ms) => void setTimeout(fn, ms), active?: () => boolean): Sender {
  return (text, done) => {
    const box = site.chatInput(doc);
    if (!box) return false;
    const draft = boxText(box);
    const path = doc.location?.pathname;
    const putBack = (went: boolean) => {
      const at = site.chatInput(doc);
      if (!at || (at !== box && doc.location?.pathname !== path)) return;
      const now = boxText(at);
      // The site didn't take it: it stays for the viewer to see.
      if (went && now.trimEnd() === text.trimEnd()) return;
      const typed = typedOver(now, text, draft);
      // Another box, with words of its own.
      if (at !== box && now && typed === now) return;
      if (draft + typed !== now) setBox(doc, at, draft + typed);
    };
    sendLater(doc, site, box, text, null, later, active, (ok) => {
      if (ok) later(() => putBack(true), 120);
      else putBack(false);
      done?.(ok);
    });
    return true;
  };
}

/** Says that a command didn't go out. Not the mod tools' own note, which closes when the chat changes. */
export const sayNotSent = (doc: Document, what: string): void => siteToast(doc, 'cyextv-not-sent', `Not sent: ${what}`, { ms: 5000 });

/** Sends one text from outside the mod tools' queue, and says so when it didn't go out. */
export function sendOrSay(doc: Document, text: string, what: string, send: Sender): void {
  const done = (ok: boolean) => void (ok || sayNotSent(doc, what));
  if (!send(text, done)) done(false);
}
