// Typing a command into the site's own message box and sending it, as if the viewer had typed it.
// Whatever the viewer had started writing is put back afterwards. The text goes in with
// `execCommand('insertText')` (the sites' editors take that as typing), and is sent with an Enter
// key press on the box; when the editor doesn't take the Enter (nothing called preventDefault),
// the site's send button is clicked instead.
import { askInsert } from '../composer/insert-event';
import type { Site } from '../../sites/index';

const isField = (el: HTMLElement): el is HTMLTextAreaElement | HTMLInputElement => el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';

/** The box's text as typed. */
export function boxText(box: HTMLElement): string {
  return isField(box) ? box.value : (box.textContent ?? '').replace(/​|﻿/g, '');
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
  // Twitch's editor takes it itself (the page script); typing into its empty box doesn't reach it.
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

/** Presses Enter in the box; clicks the send button when the editor ignored the key. */
export function submit(doc: Document, site: Site, box: HTMLElement): void {
  const Key = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  const init: KeyboardEventInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true } as KeyboardEventInit;
  const down = new Key('keydown', init);
  // Marks our own Enter, so our /nuke catcher lets it through.
  (down as KeyboardEvent & { cyextv?: boolean }).cyextv = true;
  const taken = !box.dispatchEvent(down);
  box.dispatchEvent(new Key('keyup', init));
  if (!taken) site.sendButton(doc)?.click();
}

export type Sender = (text: string) => boolean;

/**
 * A sender for the queue: puts `text` in the box, sends it on the next frame (the editors update
 * their state from the input first), then puts the viewer's draft back.
 */
export function chatSender(doc: Document, site: Site, later: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms)): Sender {
  return (text) => {
    const box = site.chatInput(doc);
    if (!box) return false;
    const draft = boxText(box);
    setBox(doc, box, text);
    later(() => {
      const now = site.chatInput(doc);
      if (!now) return;
      submit(doc, site, now);
      later(() => {
        const after = site.chatInput(doc);
        if (draft.trim() && after && !boxText(after).trim()) setBox(doc, after, draft);
      }, 120);
    }, 30);
    return true;
  };
}
