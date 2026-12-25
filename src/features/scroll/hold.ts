// Twitch keeps about 150 lines: when chat is only pinned, the line at the top of the view is
// trimmed away after some 135 new ones, and nothing is left to hold on to. Twitch's own "paused due
// to scroll" stops both its scrolling and its trimming, so a long pause is handed over to it. It
// starts on a wheel event with the view off the bottom; by the time it is needed the lines below
// have taken care of that, so nothing on the page moves.
//
// Kick keeps 300 messages. Once it has them, each new one trims the first and draws every row anew,
// and under the pointer it scrolls smoothly and misses that the view was held. Its own hold ends
// both. A turn of the wheel up starts it, a turn down at the bottom ends it.

const PAUSED = 'chat-scrollable-area__message-container--paused';
const FOOTER = '[data-cx-scroll-notice],.chat-paused-footer button,button[data-a-target="chat-paused-footer"]';
/** Fewer lines than this above the held one: it would be trimmed soon. */
export const ROWS_LEFT = 50;

/** Whether Twitch itself holds chat now. It draws no new lines then, so ours can't be counted any more. */
export function siteHolds(list: Element | null | undefined): boolean {
  return !!list?.classList.contains(PAUSED);
}

/** Whether `row` is about to be trimmed from the top of `list` (it, or fewer than ROWS_LEFT lines, are first). */
export function nearTop(row: Element, list: Element): boolean {
  let at: Element | null = row;
  while (at && at.parentElement !== list) at = at.parentElement;
  let above = 0;
  for (let n = at?.previousElementSibling; n && above < ROWS_LEFT; n = n.previousElementSibling) above++;
  return above < ROWS_LEFT;
}

/** A turn of the wheel that scrolls nothing: the site's own handler hears it, the browser doesn't. */
function wheel(box: Element, deltaY: number): void {
  const View = box.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (View) box.dispatchEvent(new View.WheelEvent('wheel', { bubbles: true, deltaY }));
}

/** Asks Twitch to hold chat, as a turn of the wheel does. */
export function askSite(box: Element): void {
  wheel(box, 0);
}

/** Asks Kick to hold chat. */
export function askKick(box: Element): void {
  wheel(box, -1);
}

/** Lets Kick follow live chat again; `box` is at the bottom. */
export function releaseKick(box: Element): void {
  wheel(box, 1);
}

/** Lets Twitch follow live chat again, through its own footer. */
export function releaseSite(panel: Element | null): void {
  panel?.querySelector<HTMLElement>(FOOTER)?.click();
}
