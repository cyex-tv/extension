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

/** Presses Enter in the box; clicks the send button when the editor ignored the key. `again`: the viewer's own Enter, with the keys they held. */
export function submit(doc: Document, site: Site, box: HTMLElement, again?: { ctrlKey: boolean; metaKey: boolean }): void {
  const before = boxText(box);
  const Key = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  const init: KeyboardEventInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, ...again } as KeyboardEventInit;
  const down = new Key('keydown', init);
  // Marks our own Enter, so our /nuke catcher lets it through.
  if (!again) (down as KeyboardEvent & { cyextv?: boolean }).cyextv = true;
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

/** How long the next command leaves the box alone after the one before, and how long it waits at most. */
const REST_MS = 100;
const TURN_MS = 5000;
/** Longer than a command can take: by then the box is the viewer's in any case. */
const HELD_MS = 4000;
/** The viewer's own message has left the box, or the site refused it, after so many looks at it. */
const SENT_LOOK_MS = 50;
const SENT_LOOKS = 10;

/**
 * A document's message box while something goes out through it: a command of ours, or what the
 * viewer sends. Commands (the queue's, a click on a name) wait in line for it.
 */
type Turn = { holders: number; command: boolean; waiting: (() => void)[]; after: (() => void)[] };
const turns = new WeakMap<Document, Turn>();

/** Whether a command of ours is in the box, or has just left it: what it holds isn't the viewer's draft. */
export const commandInBox = (doc: Document): boolean => turns.get(doc)?.command ?? false;

/** Runs `fn` once the command in the box, if any, is gone and the box is the viewer's again. */
export function afterCommand(doc: Document, fn: () => void): void {
  const turn = turns.get(doc);
  if (turn?.command) turn.after.push(fn);
  else fn();
}

/** Nothing is in the box any more: for tests, which put a new page in the same document and stop its timers. */
export const freeBox = (doc: Document): void => void turns.delete(doc);

/** Keeps commands out of the box until the returned function is called. */
export function holdBox(doc: Document): () => void {
  let turn = turns.get(doc);
  if (!turn) turns.set(doc, (turn = { holders: 0, command: false, waiting: [], after: [] }));
  const mine = turn;
  mine.holders++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--mine.holders) return;
    const next = mine.waiting.shift();
    if (next) next();
    else if (turns.get(doc) === mine) turns.delete(doc);
  };
}

/** The viewer's `text` is on its way out of `box`: no command goes in, and takes it for a draft, before it left. */
export function holdWhileSent(doc: Document, box: HTMLElement, text: string, later: Later = (fn, ms) => void setTimeout(fn, ms)): void {
  const free = holdBox(doc);
  let looks = 0;
  const look = () => {
    if (box.isConnected && boxText(box).trim() === text.trim() && ++looks < SENT_LOOKS) later(look, SENT_LOOK_MS);
    else later(free, REST_MS);
  };
  later(look, SENT_LOOK_MS);
}

/** Runs `go` once the box is free, with what frees it again; `late` instead when that takes too long. */
function takeTurn(doc: Document, later: Later, go: (free: () => void) => void, late: () => void): void {
  const turn = turns.get(doc);
  if (!turn) return go(holdBox(doc));
  const start = () => go(holdBox(doc));
  turn.waiting.push(start);
  later(() => {
    const at = turn.waiting.indexOf(start);
    if (at < 0) return;
    turn.waiting.splice(at, 1);
    late();
  }, TURN_MS);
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
 * and one from another sender waits for its turn. An Enter of the viewer's meanwhile is for their
 * draft, not for our text: it is pressed once the draft is back, before any other command.
 */
export function chatSender(doc: Document, site: Site, later: Later = (fn, ms) => void setTimeout(fn, ms), active?: () => boolean): Sender {
  const type = (free: () => void, box: HTMLElement, chat: string, text: string, done?: (ok: boolean) => void, entered?: () => void) => {
    const draft = boxText(box);
    const turn = turns.get(doc)!;
    turn.command = true;
    /** The box now; none in another chat, unless it is still the same one. */
    const boxNow = () => {
      const at = site.chatInput(doc);
      return at && (at === box || chatAt(doc) === chat) ? at : null;
    };
    /** The viewer pressed Enter or Send. */
    let asked: { ctrlKey: boolean; metaKey: boolean } | null = null;
    const view = doc.defaultView;
    const ask = (e: Event) => {
      const at = turns.get(doc) === turn ? boxNow() : null;
      if (!at) return;
      const key = e.type === 'keydown' ? (e as KeyboardEvent & { cyextv?: boolean }) : null;
      if (key) {
        if (key.key !== 'Enter' || key.shiftKey || key.altKey || key.isComposing || key.cyextv || !(e.target instanceof Node) || !at.contains(e.target)) return;
      } else if (!sendClicked(e, doc, site)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const now = boxText(at);
      if ((draft + (holds(now, text) ? typedOver(now, text, draft) : now)).trim()) asked = { ctrlKey: !!key?.ctrlKey, metaKey: !!key?.metaKey };
    };
    // On the window: before every listener on the page.
    for (const t of ['keydown', 'click']) view?.addEventListener(t, ask, true);
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      for (const t of ['keydown', 'click']) view?.removeEventListener(t, ask, true);
      turn.command = false;
      for (const fn of turn.after.splice(0)) fn();
      const at = boxNow();
      if (asked && at && chatAt(doc) === chat && boxText(at).trim()) {
        holdWhileSent(doc, at, boxText(at), later);
        submit(doc, site, at, asked);
      }
      free();
    };
    // Whatever the site's editor does meanwhile, the viewer's Enter is never kept from it for good.
    later(end, HELD_MS);
    const settle = (went: boolean) => {
      const at = boxNow();
      if (at) {
        const now = boxText(at);
        // The site emptied the box when it took ours: all that is in it is theirs.
        const typed = went ? now : typedOver(now, text, draft);
        // Also after a change of channel, in the same box: what is written there stays, as without us.
        const back = (draft + typed).trim() ? draft + typed : '';
        // Not over the words of another box.
        if (back !== now && !(at !== box && now && typed === now)) setBox(doc, at, back);
      }
      later(end, REST_MS);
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
    takeTurn(doc, later, (free) => {
      const box = site.chatInput(doc);
      // It had to wait, and this is another chat now, or nobody wants it any more.
      if (box && chatAt(doc) === chat && active?.() !== false) return type(free, box, chat, text, done, entered);
      free();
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
