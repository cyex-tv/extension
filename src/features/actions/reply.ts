import { insertAtCaret, restoreCaret } from '../composer/editor';
import type { Feature, FeatureContext } from '../types';
import { placeReply } from './reply-place';

// Twitch can mount the native control after hover. Keep the slot stable, including
// across wrapped lines, and let Twitch decide which messages can receive replies.
const NATIVE = ':is(button[data-a-target="chat-reply-button"],button[data-test-selector="chat-reply-button"],button[aria-label^="Click to reply" i])';
const BUTTON = 'button[data-cyextv-reply-action]';
/** On a line that has our button: a plain attribute, since `:has()` is worked out again for every new row. */
const ANSWERABLE = 'data-cyextv-answerable';

// The row's hover colour under the button in the corner, opaque so text doesn't show through: as measured on
// Kick's chat and on Twitch's dark and light one. `odd`: a tinted row ("Alternate line backgrounds").
const UNDER = { kick: 'rgb(22,23,27)', kickOdd: 'rgb(30,32,36)', twitchDark: 'rgb(61,61,64)', twitchOdd: 'rgb(68,68,71)', twitchLight: 'rgb(228,228,229)' };

/** Twitch's own bubble round its reply button: hidden with it, or an empty circle stays behind ours. */
const BUBBLE = '.chat-line__reply-icon';
/** The corner's distance from the line's top right one where there is no pin: inside the site's hover box. */
const EDGE = { twitch: { x: 10, y: 3 }, kick: { x: 8, y: 2 } };

function css(line: string, twitch: boolean): string {
  const b = `${line} ${BUTTON}`;
  // Out of the text's flow, so it never wraps onto a line of its own; reply-place.ts puts it after
  // the last word, or beside the pin (`data-corner`), where it covers text and so is opaque.
  // Its size and corners are the pin button's.
  const look = `
${b}{all:unset;--cyextv-under:${twitch ? UNDER.twitchDark : UNDER.kick};box-sizing:border-box;position:absolute;display:inline-grid;place-items:center;width:24px;height:24px;color:inherit;cursor:pointer;border-radius:var(--cx-r-i)}
${line}[data-cyextv-odd] ${BUTTON}{--cyextv-under:${twitch ? UNDER.twitchOdd : UNDER.kickOdd}}
${b}[data-corner]{background:var(--cyextv-under)}
${b} > svg{display:block;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none;opacity:.8}
${b}:hover{background:color-mix(in srgb,currentColor 14%,var(--cyextv-under))}
${b}:hover > svg{opacity:1}
${b}:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
`;
  // Touch always shows it and nothing is pointed at, so it stands where the text ends by itself, and
  // the text stops short of it and the pin.
  const text = twitch ? '' : ' > div:not(.cyextv-context) > div';
  const touch = `${b}{margin:-2px 0 0 4px}
${line}[${ANSWERABLE}]${text}{padding-inline-end:32px}
${line}[data-cyextv-pinnable][${ANSWERABLE}]${text}{padding-inline-end:${twitch ? 62 : 58}px}`;
  if (twitch) {
    const can = `:has(${NATIVE}:enabled:not([aria-disabled="true"]))`;
    // Layered, so a position the site gives its line wins.
    return `${look}@layer base{:where(${line}[${ANSWERABLE}]){position:relative}}
.tw-root--theme-light ${b}{--cyextv-under:${UNDER.twitchLight}}
${line}[${ANSWERABLE}] ${NATIVE}{display:none!important}
${line}[${ANSWERABLE}] ${BUBBLE}{visibility:hidden!important}
${b}{visibility:hidden}
${line}${can} ${BUTTON}{visibility:visible;opacity:0;pointer-events:none}
${line}:is(:hover,:focus-within)${can} ${BUTTON}{opacity:1;pointer-events:auto}
@media(hover:none){${touch}
${line}${can} ${BUTTON}{opacity:1;pointer-events:auto}}
`;
  }
  // Elsewhere every message can be answered (by name at least), and the site's own button may
  // only exist while the line is hovered.
  return `${look}${b}{opacity:0;pointer-events:none}
${line}:is(:hover,:focus-within) ${BUTTON}{opacity:1;pointer-events:auto}
${line}[${ANSWERABLE}] button:is([aria-label="Reply" i],[title="Reply" i]):not([data-cyextv],[data-prevent-expand]){display:none!important}
@media(hover:none){${touch}
${b}{opacity:1;pointer-events:auto}}
`;
}

export function inlineReply(): Feature {
  let ctx: FeatureContext | null = null;
  let template: HTMLButtonElement | null = null;
  let style: HTMLStyleElement | null = null;

  /** The site's own reply control on the line, never ours (ours carries `data-cyextv`, which sites skip). */
  function native(line: Element): HTMLElement | null {
    if (ctx!.site.platform === 'twitch') return line.querySelector<HTMLElement>(NATIVE);
    const found = ctx!.site.lineButton?.(line, 'reply') ?? null;
    return found && !found.closest('[data-cyextv]') ? found : null;
  }

  /** No reply control of the site's: the sender's name goes into the message box. */
  function mention(line: Element) {
    const c = ctx!;
    const name = c.site.nameElement(line)?.getAttribute('title') || c.site.login(line);
    const input = c.site.chatInput(c.doc);
    if (!name || !input) return;
    restoreCaret(c.doc, input, null);
    insertAtCaret(c.doc, input, `@${name} `);
  }

  const click = (event: Event) => {
    const button = event.target instanceof Element && event.target.closest(BUTTON);
    if (!button || !ctx) return;
    const line = button.closest(ctx.site.messageSelector);
    event.preventDefault();
    event.stopPropagation();
    if (!line) return;
    const control = native(line);
    if (!control) {
      if (ctx.site.platform !== 'twitch') mention(line);
    } else if (!(control as HTMLButtonElement).disabled && control.getAttribute('aria-disabled') !== 'true') {
      control.click();
    }
  };

  /** The line pointed at or focused gets its button in place before it is drawn. */
  const place = (event: Event) => {
    if (!ctx || !(event.target instanceof Element)) return;
    const line = event.target.closest(ctx.site.messageSelector);
    const button = line?.querySelector<HTMLElement>(BUTTON);
    const body = line && button && ctx.site.body(line);
    if (!body || ctx.doc.defaultView?.matchMedia?.('(hover:none)').matches) return;
    placeReply(line, body, button, ctx.site.platform === 'twitch' ? EDGE.twitch : EDGE.kick);
  };
  return {
    id: 'inlineReply',
    enabled: (s) => !s.chat.hide.replyButton,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.textContent = css(c.site.messageSelector, c.site.platform === 'twitch');
      c.doc.head.append(style);
      template = c.doc.createElement('button');
      template.type = 'button';
      template.setAttribute('aria-label', 'Reply');
      template.title = 'Reply';
      template.setAttribute('data-cyextv', '');
      template.setAttribute('data-cyextv-reply-action', '');
      const svg = c.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = c.doc.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', 'M9 5 3 11l6 6M3 11h10q8 0 8 8');
      svg.append(path);
      template.append(svg);
      c.doc.addEventListener('click', click, true);
      for (const type of ['pointerover', 'focusin']) c.doc.addEventListener(type, place, { capture: true, passive: true });
    },
    message(line) {
      if (!template || !ctx || !line.matches(ctx.site.messageSelector) || line.querySelector(BUTTON)) return;
      // Rows without a sender (dividers, notices) have nobody to answer.
      if (ctx.site.platform !== 'twitch' && !ctx.site.login(line)) return;
      const body = ctx.site.body(line);
      if (!body) return;
      body.after(template.cloneNode(true));
      line.setAttribute(ANSWERABLE, '');
    },
    stop() {
      ctx?.doc.removeEventListener('click', click, true);
      for (const type of ['pointerover', 'focusin']) ctx?.doc.removeEventListener(type, place, true);
      ctx?.doc.querySelectorAll(BUTTON).forEach((b) => b.remove());
      ctx?.doc.querySelectorAll(`[${ANSWERABLE}]`).forEach((l) => l.removeAttribute(ANSWERABLE));
      style?.remove();
      template = ctx = style = null;
    },
  };
}
