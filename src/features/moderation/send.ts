// Typing a command into the site's own message box and sending it, as if the viewer had typed it.
// Whatever the viewer had started writing is put back afterwards. The text goes in with
// `execCommand('insertText')` (the sites' editors take that as typing), and is sent with an Enter
// key press on the box; when the editor doesn't take the Enter (nothing called preventDefault),
// the site's send button is clicked instead.
import { askInsert } from '../composer/insert-event';
import type { Site } from '../../sites/index';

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

export type Sender = (text: string) => boolean;
type Later = (fn: () => void, ms: number) => void;

/** A deferred Enter belongs to exactly one editor, route and draft. */
export function sendLater(
  doc: Document, site: Site, box: HTMLElement, text: string, restore: string | null,
  later: Later, active: () => boolean = () => true,
): void {
  const path = doc.location?.pathname;
  const current = () => active() && doc.location?.pathname === path && site.chatInput(doc) === box;
  setBox(doc, box, text);
  later(() => {
    // Kick adds a space after an emote at the end.
    if (!current() || boxText(box).trimEnd() !== text.trimEnd()) return;
    submit(doc, site, box);
    if (restore?.trim()) later(() => {
      if (current() && !boxText(box)) setBox(doc, box, restore);
    }, 120);
  }, 30);
}

/**
 * A sender for the queue: puts `text` in the box, sends it on the next frame (the editors update
 * their state from the input first), then puts the viewer's draft back.
 */
export function chatSender(doc: Document, site: Site, later: Later = (fn, ms) => void setTimeout(fn, ms), active?: () => boolean): Sender {
  return (text) => {
    const box = site.chatInput(doc);
    if (!box) return false;
    sendLater(doc, site, box, text, boxText(box), later, active);
    return true;
  };
}
