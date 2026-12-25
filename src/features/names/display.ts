// How chatters' names show (cyex deck's "Names"): the display name, "Display (login)" when the
// two differ beyond case (the default, so a localised name still tells you who it is), the
// login, or "login (Display)". Drawn with CSS from attributes on the site's name element: its
// text node (React's) is never touched, a paint still covers the pseudo-element, and a nickname
// (data-cyextv-nick) wins over all of it.
import type { NameDisplay } from '../chat-settings';
import type { Feature, FeatureContext } from '../types';

const ATTR = 'data-cyextv-name';
const LOGIN = 'data-cyextv-login';
const SHOWN = 'data-cyextv-display';
/** On the site's own " (login)", while our look already says it. */
const OWN = 'data-cyextv-own-login';
const STYLE_ID = 'cyextv-names';

/**
 * Inline text of size 0 has a box without height, and a paint fills only that box: the name would
 * be invisible. Padding above and below an inline box takes no room in the line. (Kick's name is a
 * button, which keeps its height.)
 */
export const paintRoom = (name: string, size: string) => `${name}[data-cyextv-paint]:not(button){padding-block:var(${size},13px) calc(var(${size},13px)*.28)}`;

export const NAMES_CSS = `
[${ATTR}="both"]:not([data-cyextv-nick])::after{content:" (" attr(${LOGIN}) ")";font-weight:400;opacity:.75}
:is([${ATTR}="login"],[${ATTR}="loginDisplay"]):not([data-cyextv-nick]){font-size:0!important;unicode-bidi:isolate}
[${ATTR}="login"]:not([data-cyextv-nick])::after{content:attr(${LOGIN});font-size:var(--cyextv-name-size,13px)}
[${ATTR}="loginDisplay"]:not([data-cyextv-nick])::after{content:attr(${LOGIN}) " (" attr(${SHOWN}) ")";font-size:var(--cyextv-name-size,13px)}
${paintRoom(`:is([${ATTR}="login"],[${ATTR}="loginDisplay"]):not([data-cyextv-nick])`, '--cyextv-name-size')}
[${OWN}]{display:none!important}
`;

/** Whether two names differ beyond letter case. */
export const differs = (shown: string, login: string) => shown.trim().toLowerCase() !== login.trim().toLowerCase();

/**
 * Which look a name gets: null leaves it as the site draws it. "both" and "login (Display)" only
 * add the other name when it says something the first doesn't.
 */
export function nameLook(mode: NameDisplay, shown: string, login: string): Exclude<NameDisplay, 'display'> | null {
  if (!shown || !login) return null;
  const other = differs(shown, login);
  switch (mode) {
    case 'display':
      return null;
    case 'both':
      return other ? 'both' : null;
    case 'login':
      return shown === login ? null : 'login';
    case 'loginDisplay':
      return other ? 'loginDisplay' : shown === login ? null : 'login';
  }
}

export function nameDisplay(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let sized = false;

  return {
    id: 'nameDisplay',
    enabled: (s) => s.names.display !== 'display',
    start(c) {
      ctx = c;
      sized = false;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = NAMES_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    message(message, info) {
      if (!ctx || !info.login) return;
      const name = ctx.site.nameElement(message);
      // Shrunk to 0 by our own rule already: its text is still the display name.
      const shown = name?.textContent?.trim() ?? '';
      if (!name) return;
      const look = nameLook(ctx.settings.names.display, shown, info.login);
      if (!look) return;
      // Twitch prints " (login)" after a localised name itself: that is "both" already, and with
      // the login first it would say it twice.
      const own = ctx.site.ownLogin?.(message);
      if (own) {
        if (look === 'both') return;
        own.setAttribute(OWN, '');
      }
      if (look !== 'both' && !sized) {
        // One read per start, not per line: the size the site gives names, for our own text.
        sized = true;
        const size = ctx.doc.defaultView?.getComputedStyle(name).fontSize;
        if (size && size !== '0px') ctx.doc.documentElement.style.setProperty('--cyextv-name-size', size);
      }
      name.setAttribute(ATTR, look);
      name.setAttribute(LOGIN, info.login);
      name.setAttribute(SHOWN, shown.slice(0, 40));
    },
    stop() {
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((n) => {
        n.removeAttribute(ATTR);
        n.removeAttribute(LOGIN);
        n.removeAttribute(SHOWN);
      });
      ctx?.doc.querySelectorAll(`[${OWN}]`).forEach((n) => n.removeAttribute(OWN));
      ctx?.doc.documentElement.style.removeProperty('--cyextv-name-size');
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
