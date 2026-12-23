// Twitch keeps about 150 lines: when chat is only pinned, the line at the top of the view is
// trimmed away after some 135 new ones, and nothing is left to hold on to. Twitch's own "paused due
// to scroll" stops both its scrolling and its trimming, so a long pause is handed over to it. It
// starts on a wheel event with the view off the bottom; by the time it is needed the lines below
// have taken care of that, so nothing on the page moves.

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

/** Asks Twitch to hold chat, as a turn of the wheel does. */
export function askSite(box: Element): void {
  const View = box.ownerDocument.defaultView as (Window & typeof globalThis) | null;
  if (View) box.dispatchEvent(new View.WheelEvent('wheel', { bubbles: true, deltaY: 0 }));
}

/** Lets Twitch follow live chat again, through its own footer. */
export function releaseSite(panel: Element | null): void {
  panel?.querySelector<HTMLElement>(FOOTER)?.click();
}
