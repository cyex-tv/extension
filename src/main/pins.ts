// Tags the message pinned over chat with its sender's ID and tells the content script. Runs in the
// page's world (see ./index.ts).
import { kickPinSender, twitchPinSender } from './react';
import { KICK_PIN_PLACE, kickPins, PIN_EVENT, twitchPins } from '../sites/pins';

const UID = 'data-cyextv-uid';

/** `look` finds the pins there are now and reads their senders again; `stop` is for tests. */
export function watchPins(doc: Document, kick: boolean): { look: () => void; stop: () => void } {
  const told = new WeakSet<Element>();
  let watched: Element[] = [];
  const look = () => {
    const pins = (kick ? kickPins : twitchPins)(doc);
    // Kick opens the message in a box that is always there; Twitch's card comes and goes whole.
    const places = kick ? [...new Set([...doc.querySelectorAll(KICK_PIN_PLACE), ...pins])] : pins;
    if (places.length !== watched.length || places.some((p, i) => p !== watched[i])) {
      observer.disconnect();
      watched = places;
      for (const p of places) observer.observe(p, { childList: true, subtree: true, characterData: true });
    }
    for (const pin of pins) {
      const id = (kick ? kickPinSender : twitchPinSender)(pin);
      if (told.has(pin) && pin.getAttribute(UID) === id) continue;
      // A sender no longer known takes the last one's name along: never someone else's emotes.
      if (id) pin.setAttribute(UID, id);
      else pin.removeAttribute(UID);
      told.add(pin);
      pin.dispatchEvent(new Event(PIN_EVENT, { bubbles: true }));
    }
  };
  const observer = new MutationObserver(look);
  look();
  return { look, stop: () => observer.disconnect() };
}
