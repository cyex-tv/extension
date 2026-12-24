// Typing a command into the site's own message box and sending it, as if the viewer had typed it.
// Whatever the viewer had started writing is put back afterwards. The text goes in with
// `execCommand('insertText')` (the sites' editors take that as typing), and is sent with an Enter
// key press on the box; when the editor doesn't take the Enter (nothing called preventDefault),
// the site's send button is clicked instead.
import { askInsert } from '../composer/insert-event';
import { type Site, loginFromPath } from '../../sites/index';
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

/**
 * False: there is no message box. Otherwise `done` says, a moment later, whether the text really
 * went; `entered` that Enter was pressed, from when on it can't be taken back.
 */
export type Sender = (text: string, done?: (ok: boolean) => void, entered?: () => void) => boolean;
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

/** How much of `text` the box has at its start and at its end, with other words in between. */
function overlap(now: string, text: string): { start: number; end: number } {
  let start = 0;
  while (start < now.length && start < text.length && now[start] === text[start]) start++;
  let end = 0;
  while (end < now.length - start && end < text.length - start && now.at(-1 - end) === text.at(-1 - end)) end++;
  return { start, end };
}

/** Whether all of `text` is still in the box, maybe with something typed into it. */
const holds = (now: string, text: string) => {
  const { start, end } = overlap(now, text);
  return start + end === text.length;
};

/** What was typed into the box while our `text` stood in it, over the `draft` it replaced. */
function typedOver(now: string, text: string, draft: string): string {
  const { start, end } = overlap(now, text);
  let typed = now;
  if (start + end === text.length) typed = now.slice(start, now.length - end);
  // Only a piece of it is left, or none.
  else if (start + end === now.length) typed = '';
  // Its start is still there: never leave a piece of a command in the box.
  else if (start > 1) typed = now.slice(start);
  // The box hadn't taken our text yet, or added it to the draft.
  return draft && typed.startsWith(draft) ? typed.slice(draft.length) : typed;
}

/** After Enter, the box is looked at until our text has left it: first after 120 ms, then ten times more, for about 2 s. */
const FIRST_LOOK_MS = 120;
const LOOK_MS = 200;
const LOOKS = 11;

/** The box holds one command at a time: how long the next one leaves it alone after that, and how long it waits at most. */
const REST_MS = 100;
const TURN_MS = 5000;
/** Documents with a command in the box, and the commands waiting for it (the queue's, a click on a name). */
const turns = new WeakMap<Document, (() => void)[]>();

/** Whether a command of ours is in the box, or has just left it: what it holds isn't the viewer's draft. */
export const commandInBox = (doc: Document): boolean => turns.has(doc);

/** Nothing is in the box any more: for tests, which put a new page in the same document and stop its timers. */
export const freeBox = (doc: Document): void => void turns.delete(doc);

/** Runs `go` once the box is free; `late` instead when that takes too long. Each `go` ends with `endTurn`. */
function takeTurn(doc: Document, later: Later, go: () => void, late: () => void): void {
  const waiting = turns.get(doc);
  if (!waiting) {
    turns.set(doc, []);
    return go();
  }
  waiting.push(go);
  later(() => {
    const at = waiting.indexOf(go);
    if (at < 0) return;
    waiting.splice(at, 1);
    late();
  }, TURN_MS);
}

function endTurn(doc: Document): void {
  const next = turns.get(doc)?.shift();
  if (next) next();
  else turns.delete(doc);
}

/** The chat an address is for: a channel's other pages keep it. */
const chatAt = (doc: Document): string => {
  const path = doc.location?.pathname ?? '';
  return loginFromPath(path) ?? path;
};

/**
 * A sender for the queue: puts `text` in the box, sends it on the next frame (the editors update
 * their state from the input first), and once the site has taken it puts the viewer's draft back,
 * with whatever they typed in the meantime. When they typed into it, or left the chat, nothing is
 * sent. `done` comes last, when the box is theirs again: the next command can't meet this one there,
 * and one from another sender waits for its turn.
 */
export function chatSender(doc: Document, site: Site, later: Later = (fn, ms) => void setTimeout(fn, ms), active?: () => boolean): Sender {
  const type = (box: HTMLElement, chat: string, text: string, done?: (ok: boolean) => void, entered?: () => void) => {
    const draft = boxText(box);
    /** The box now; none in another chat, unless it is still the same one. */
    const boxNow = () => {
      const at = site.chatInput(doc);
      return at && (at === box || chatAt(doc) === chat) ? at : null;
    };
    const settle = (went: boolean) => {
      const at = boxNow();
      if (at) {
        const now = boxText(at);
        // The site emptied the box when it took ours: all that is in it is theirs.
        const typed = went ? now : typedOver(now, text, draft);
        // The draft was for the chat it was written in.
        const all = chatAt(doc) === chat ? draft + typed : typed;
        const back = all.trim() ? all : '';
        // Not over the words of another box.
        if (back !== now && !(at !== box && now && typed === now)) setBox(doc, at, back);
      }
      later(() => endTurn(doc), REST_MS);
      done?.(went);
    };
    let looks = 0;
    const look = () => {
      const at = boxNow();
      if (!at || !holds(boxText(at), text)) settle(true);
      // The site didn't take it, or is slow to.
      else if (++looks < LOOKS) later(look, LOOK_MS);
      else settle(false);
    };
    sendLater(doc, site, box, text, null, later, active, (pressed) => {
      if (!pressed) return settle(false);
      entered?.();
      later(look, FIRST_LOOK_MS);
    });
  };
  return (text, done, entered) => {
    if (!site.chatInput(doc)) return false;
    const chat = chatAt(doc);
    takeTurn(doc, later, () => {
      const box = site.chatInput(doc);
      // It had to wait, and this is another chat now, or nobody wants it any more.
      if (box && chatAt(doc) === chat && active?.() !== false) return type(box, chat, text, done, entered);
      endTurn(doc);
      done?.(false);
    }, () => done?.(false));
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
