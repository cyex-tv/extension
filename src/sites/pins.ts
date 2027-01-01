// The message pinned over chat, on both sites: where it is, its text and its sender's name. The
// page script (src/main/pins.ts) tags it with the sender's ID, as it does chat lines, and tells
// the content script with `PIN_EVENT`. Markup checked live on twitch.tv and kick.com, 2027/01/01.

export const PIN_EVENT = 'cyextv-pin';

/** Twitch's card, folded (one line, no sender) or open (the sender's name under the text). */
const TWITCH_CARD = 'pinned-chat__highlight-card';
const TWITCH_TEXT = '.pinned-chat__message';
const KICK_TEXT = '[data-testid="pinned-message-content"]';
const KICK_SENT_BY = '[data-testid="sent-by"]';
/** The box over Kick's chat that the pinned message opens in; it stays when the message goes. */
export const KICK_PIN_PLACE = '[data-island]';
/** How far above Kick's text the box that also holds "Sent by" is looked for. */
const KICK_UP = 4;

export const isTwitchPin = (el: Element) => el.classList.contains(TWITCH_CARD);
export const twitchPins = (root: ParentNode) => [...root.querySelectorAll(`.${TWITCH_CARD}`)];
export const twitchPinText = (pin: Element) => pin.querySelector(TWITCH_TEXT);
/** The sender's name, the part with their colour; "Pinned by" names someone else. */
export function twitchPinName(pin: Element): HTMLElement | null {
  const name = pin.querySelector<HTMLElement>('.chatter-name');
  return name?.querySelector<HTMLElement>('[style*="color"]') ?? name;
}

export const isKickPin = (el: Element) => !el.hasAttribute('data-index') && !!kickPinText(el);
export const kickPinText = (pin: Element) => pin.querySelector(KICK_TEXT);
export function kickPins(root: ParentNode): Element[] {
  return [...root.querySelectorAll(KICK_TEXT)].flatMap((text) => {
    let box = text.parentElement;
    for (let i = 0; box && i < KICK_UP; i++, box = box.parentElement) if (box.querySelector(KICK_SENT_BY)) return [box];
    return text.parentElement ? [text.parentElement] : [];
  });
}
export const kickPinName = (pin: Element) => pin.querySelector<HTMLElement>(`${KICK_SENT_BY} button[style*="color"], ${KICK_SENT_BY} button`);
