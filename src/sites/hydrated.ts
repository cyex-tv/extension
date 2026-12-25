// Kick sends its page as finished HTML and hands it to React part by part. An element put into a
// part React hasn't taken over yet makes it throw that part away and draw it again (React error
// 418), so the content script first asks the page script, which can see React's own marks.
export const HYDRATED_EVENT = 'cyextv:hydrated';

/** True when the page script says React has taken over the part `el` is in. */
export function isHydrated(el: Element): boolean {
  const Ev = (el.ownerDocument.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
  return !el.dispatchEvent(new Ev(HYDRATED_EVENT, { bubbles: true, cancelable: true }));
}
