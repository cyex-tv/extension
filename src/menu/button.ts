// The cyex.tv button in the site's top bar (Twitch: between Get Bits and Get Ad-Free; Kick: first
// in the group on the right), or in the row under the message box while there is no bar to see (popout
// chat, theatre mode, a narrow Kick window). It opens the settings menu. The button sits in its own
// shadow root, so the site's styles can't change it, but it takes the site's own colours through
// their CSS variables (those reach into a shadow root), so it looks like the icon buttons next to it.
// Kept small on purpose: the content script loads it at start; the menu itself loads on first press.
import { shown, type Site } from '../sites/index';
import { isHydrated } from '../sites/hydrated';
import { hollowMark } from './mark';
import { streamer, streamerNote } from '../features/streamer/state';

export const BUTTON_ID = 'cyextv-menu-button';
export const BUTTON_LABEL = 'cyex.tv settings';
/** Opens the setup wizard from the menu. */
export const OPEN_PAGE_MESSAGE = 'open-page';
/** How long the bar may be busy before the button is checked again (the sites redraw it often). */
export const RECHECK_MS = 250;
/** Kick: how often the bar is asked for while React hasn't taken it over, and when the button goes in anyway. */
export const HYDRATE_MS = 50;
export const HYDRATE_MAX_MS = 6000;

// Twitch's top-bar icon buttons: 32px with 4px either side, round (3px in Sharp), a text-button hover from its own tokens.
// Fallbacks (no Twitch variables) are drawn from the text colour, never a colour of our own.
const TWITCH_CSS = `
:host { display: flex; align-items: center; align-self: center; flex: none; position: relative; margin: 0 4px; }
button { --hover: var(--color-background-button-text-hover, color-mix(in srgb, currentColor 14%, transparent));
  --active: var(--color-background-button-text-active, color-mix(in srgb, currentColor 22%, transparent));
  width: 32px; height: 32px; border-radius: var(--cx-r-i, 50%); color: var(--color-fill-button-icon, currentColor); }
button:hover { color: var(--color-fill-button-icon-hover, currentColor); }
.tip { top: calc(100% + 2px); background: var(--color-background-tooltip, CanvasText); color: var(--color-text-tooltip, Canvas);
  border-radius: var(--border-radius-medium, 4px); font-size: 13px; font-weight: 600; line-height: 1.2; padding: 3px 6px; }
`;

// Kick's top bar: the buttons on its right are 48px with 12px corners and only change colour under the
// pointer. Ours shows a box, so it is 40px in a 48px place, with the focus ring inside: at 48px the ring
// ran into the player on smaller windows. In Sharp our button follows its neighbours.
const KICK_CSS = `
:host { display: flex; align-items: center; flex: none; position: relative; margin: 0 4px; }
button { --hover: var(--edge-color-state-hovered, color-mix(in srgb, currentColor 5%, transparent)); --active: color-mix(in srgb, currentColor 12%, transparent);
  width: 40px; height: 40px; border-radius: var(--radius-xl, 12px); color: var(--edge-color-surface-fg-default, currentColor); }
button:focus-visible { outline-offset: -2px; }
.tip { top: calc(100% + 4px); background: #232729; color: #fff; border-radius: var(--edge-radius-md, 8px); font-size: 12px; font-weight: 600; line-height: 1.2; padding: 6px 10px; }
@media (max-width: 1023px) { :host { margin: 0; } }
:host([data-place="chat"]) { margin: 0; }
`;

// Under the message box: the size and corners of the site's own icon buttons there, the tooltip above.
const CHAT_CSS = `
:host([data-place="chat"]) { align-self: center; }
:host([data-place="chat"]) button { width: 32px; height: 32px; border-radius: var(--cx-r-i, 12px); }
:host([data-place="chat"]) .tip { top: auto; bottom: calc(100% + 4px); }
`;

// Twitch's gear brings 16px of space on its left; half of it is enough between two icons.
const TWITCH_CHAT_CSS = ':host([data-place="chat"]) { margin-inline-end: -8px; }';

const BASE_CSS = `
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
button:hover { background: var(--hover); }
button:active { background: var(--active); }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
svg { width: 20px; height: 20px; display: block; }
.tip { position: absolute; left: 50%; translate: -50% 0; z-index: 10; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; }
button:hover + .tip, button:focus-visible:not([data-quiet]) + .tip { opacity: 1; visibility: visible; transition: opacity .12s .15s, visibility 0s .15s; }
@media (prefers-reduced-motion: reduce) { button:hover + .tip, button:focus-visible:not([data-quiet]) + .tip { transition: none; } }
`;

/** Focus given back by us (the menu closed), not by the Tab key: the ring shows, the tooltip stays away until focus moves on. */
export function focusQuietly(button: HTMLElement): void {
  button.dataset.quiet = '';
  button.focus();
  const root = button.getRootNode() as Document | ShadowRoot;
  const left = () => {
    // The window losing focus isn't focus moving on: it comes back to the button by itself.
    if (root.activeElement === button) return;
    delete button.dataset.quiet;
    button.removeEventListener('blur', left);
  };
  button.addEventListener('blur', left);
}

/** The button (its shadow host), ready to put into the bar. */
export function menuButton(doc: Document, platform: Site['platform'], onpress: (button: HTMLElement) => void): HTMLElement {
  const host = doc.createElement('div');
  host.id = BUTTON_ID;
  host.setAttribute('data-cyextv', '');
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = BASE_CSS + (platform === 'kick' ? KICK_CSS : TWITCH_CSS + TWITCH_CHAT_CSS) + CHAT_CSS;
  const button = doc.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', BUTTON_LABEL);
  button.setAttribute('aria-haspopup', 'dialog');
  button.append(hollowMark(doc, 20, platform === 'kick'));
  const tip = doc.createElement('span');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.textContent = BUTTON_LABEL;
  // Streamer mode shows in the tooltip (and the label), so a glance at the bar says it's on.
  const note = () => {
    const extra = streamerNote(streamer.reason());
    tip.textContent = extra ? `${BUTTON_LABEL} · ${extra}` : BUTTON_LABEL;
    button.setAttribute('aria-label', tip.textContent);
    host.toggleAttribute('data-streamer', !!extra);
  };
  note();
  streamer.onChange(note);
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onpress(button);
  });
  root.append(style, button, tip);
  buttons.set(host, button);
  return host;
}

/** The button inside a placed host (the root is closed to the page). */
const buttons = new WeakMap<Element, HTMLButtonElement>();
export const buttonOf = (host: Element | null): HTMLButtonElement | null => (host && buttons.get(host)) ?? null;

/**
 * Puts the button in the site's top bar and keeps it there: the sites redraw the bar as you move
 * around (single-page apps) and fill it in piece by piece while they load, so a mutation anywhere
 * checks the slot again, at most every RECHECK_MS, and the button moves when its slot did (a bar
 * that had only the avatar at first gets its other items a moment later). Once placed, only the bar
 * and the elements above it are watched (see `arm`). Some sites keep a second
 * top bar for narrow windows and hide one by width (Kick): a resize checks again too, and so does a
 * click or a key outside the text fields, which is how theatre mode goes on and off. There is only this
 * one button: it moves between the bar and the row under the message box.
 */
export function startMenuButton(site: Site, doc: Document, onpress: (button: HTMLElement) => void): { place(): boolean; stop(): void } {
  // One an older copy of this script left (Firefox runs the new one in open tabs on an update) does nothing any more.
  doc.querySelectorAll(`#${BUTTON_ID}`).forEach((n) => n.remove());
  let host: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The element the narrow watch is on (the bar), or null while the whole page is watched. */
  let watched: Element | null = null;
  /** When the bar was first found not yet taken over (ms), or 0. */
  let waiting = 0;
  const place = (): boolean => {
    timer = null;
    const bar = site.menuSlot(doc);
    const inBar = !!bar && shown(bar.parent) && !site.barCovered?.(doc);
    const chat = inBar ? null : site.chatMenuSlot(doc);
    const slot = chat ?? bar;
    if (!slot) {
      // The next bar is a new one: it gets its own wait.
      waiting = 0;
      arm(false);
      return !!host?.isConnected;
    }
    if (site.platform === 'kick' && slot.parent !== host?.parentNode && !isHydrated(slot.parent)) {
      waiting ||= Date.now();
      if (Date.now() - waiting < HYDRATE_MAX_MS) {
        timer = setTimeout(place, HYDRATE_MS);
        return !!host?.isConnected;
      }
    }
    waiting = 0;
    host ??= menuButton(doc, site.platform, onpress);
    host.dataset.place = chat ? 'chat' : 'bar';
    // The slot is worked out with the button in the page: "before the button" is where it is.
    const before = slot.before === host ? host.nextSibling : slot.before;
    if (!(slot.parent === host.parentNode && before === host.nextSibling && shown(host))) slot.parent.insertBefore(host, before);
    arm(inBar || !!chat);
    return true;
  };
  const later = () => {
    if (!timer) timer = setTimeout(place, RECHECK_MS);
  };
  // Our own move is a mutation too; it must not ask for another check, or the checks never end.
  const observer = new MutationObserver((records) => {
    if (timer) return;
    if (!watched && records.every(r => (r.target as Partial<Element>).closest?.('[data-test-selector="chat-scrollable-area__message-container"],#chatroom-messages'))) return;
    const ours = (n: Node) => n === host;
    if (host?.isConnected && records.every((r) => [...r.addedNodes].every(ours) && [...r.removedNodes].every(ours))) return;
    later();
  });
  /**
   * With the button placed, only its bar is watched (all of it), plus each element above the bar
   * for its direct children: a redrawn or replaced bar is still seen, but chat, players and
   * tooltips elsewhere in the page (Kick changes its chat rows many times a second) are not.
   * Until then, or while it can't be seen where it is, the whole page.
   */
  function arm(seen: boolean) {
    const bar = seen && host?.isConnected ? (host.parentElement?.closest('nav, header') ?? host.parentElement) : null;
    observer.takeRecords();
    observer.disconnect();
    watched = bar;
    if (!bar) {
      observer.observe(doc.documentElement, { childList: true, subtree: true });
      return;
    }
    observer.observe(bar, { childList: true, subtree: true });
    for (let n = bar.parentElement; n; n = n.parentElement) observer.observe(n, { childList: true });
  }
  const view = doc.defaultView;
  view?.addEventListener('resize', later);
  const acted = (e: Event) => {
    if (e.type === 'keyup' && (e.target as HTMLElement | null)?.closest?.('input,textarea,[contenteditable]')) return;
    later();
  };
  for (const type of ['click', 'keyup']) doc.addEventListener(type, acted, true);
  place();
  return {
    place,
    stop() {
      observer.disconnect();
      view?.removeEventListener('resize', later);
      for (const type of ['click', 'keyup']) doc.removeEventListener(type, acted, true);
      if (timer) clearTimeout(timer);
      host?.remove();
    },
  };
}
