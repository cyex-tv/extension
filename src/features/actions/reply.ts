import { insertAtCaret, restoreCaret } from '../composer/editor';
import type { Feature, FeatureContext } from '../types';

// Twitch can mount the native control after hover. Keep the slot stable, including
// across wrapped lines, and let Twitch decide which messages can receive replies.
const NATIVE = ':is(button[data-a-target="chat-reply-button"],button[data-test-selector="chat-reply-button"],button[aria-label^="Click to reply" i])';
const BUTTON = 'button[data-cyextv-reply-action]';
/** On a line that has our button: a plain attribute, since `:has()` is worked out again for every new row. */
const ANSWERABLE = 'data-cyextv-answerable';

// The row's hover colour under the button, opaque so text doesn't show through: Kick's, and
// Twitch's translucent hover over its dark and light chat.
const UNDER = { kick: 'rgb(35,39,43)', twitchDark: 'rgb(52,52,60)', twitchLight: 'rgb(228,228,229)' };

function css(line: string, twitch: boolean): string {
  const look = `
${line} ${BUTTON}{all:unset;box-sizing:border-box;display:inline-grid;place-items:center;vertical-align:middle;width:16px;height:16px;visibility:hidden;color:inherit;cursor:pointer;border-radius:50%}
${line} ${BUTTON} svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
${line} ${BUTTON}:hover{background:color-mix(in srgb,currentColor 14%,transparent)}
${line} ${BUTTON}:focus-visible{outline:2px solid currentColor}
`;
  // It sits over the line's bottom right corner rather than after the text, so a line that nearly
  // fills the width doesn't wrap the button (hidden or not) onto a line of its own. Touch always
  // shows it, so there the line's text stops short of the corner instead.
  const under = twitch ? UNDER.twitchDark : UNDER.kick;
  // In the middle of a one-line message; on a longer one a fixed step up from the bottom, level with its
  // last line. Percentages of the line's height, so nothing is measured.
  // The pin button has the top right corner; on touch the text stops short of both.
  const pinned = `${line}[data-cyextv-pinnable]`;
  // Twitch pads the line itself; on Kick the row is the virtualiser's, so its block is padded.
  const text = twitch ? '' : ' > div:not(.cyextv-context)';
  // The button itself is opaque, so the text it sits over never shows through; only the arrow is dimmed.
  const corner = `${line} ${BUTTON}{position:absolute;inset-inline-end:12px;bottom:min(calc(50% - 10px),7px);width:20px;height:20px;border-radius:4px;background:${under}}
html[data-cyextv-corners="sharp"] ${line} ${BUTTON}{border-radius:3px}
${pinned} ${BUTTON}{inset-inline-end:40px}
${line} ${BUTTON}:hover{background:color-mix(in srgb,currentColor 14%,${under})}
${line} ${BUTTON} > svg{opacity:.8}
${line} ${BUTTON}:hover > svg{opacity:1}
`;
  const touch = `${line} ${BUTTON}{background:none;opacity:1;bottom:min(calc(50% - 12px),5px);width:24px;height:24px}
${line}[${ANSWERABLE}]${text}{padding-inline-end:40px}
${pinned}[${ANSWERABLE}]${text}{padding-inline-end:68px}`;
  if (twitch) {
    const can = `:has(${NATIVE}:enabled:not([aria-disabled="true"]))`;
    // Layered, so a position the site gives its line wins.
    return `${look}@layer base{:where(${line}[${ANSWERABLE}]){position:relative}}
${corner}.tw-root--theme-light ${line} ${BUTTON}{background:${UNDER.twitchLight}}
.tw-root--theme-light ${line} ${BUTTON}:hover{background:color-mix(in srgb,currentColor 14%,${UNDER.twitchLight})}
${line}[${ANSWERABLE}] ${NATIVE}{display:none!important}
${line}${can} ${BUTTON}{visibility:visible;opacity:0;pointer-events:none}
${line}:is(:hover,:focus-within)${can} ${BUTTON}{opacity:1;pointer-events:auto}
@media(hover:none){${touch}
.tw-root--theme-light ${line} ${BUTTON}{background:none}
${line}${can} ${BUTTON}{opacity:1;pointer-events:auto}}
`;
  }
  // Elsewhere every message can be answered (by name at least), and the site's own button may
  // only exist while the line is hovered.
  return `${look}${corner}${line} ${BUTTON}{visibility:visible;opacity:0;pointer-events:none}
${line}:is(:hover,:focus-within) ${BUTTON}{opacity:1;pointer-events:auto}
${line} ${BUTTON}:hover{opacity:1}
${line}[${ANSWERABLE}] button:is([aria-label="Reply" i],[title="Reply" i]):not([data-cyextv],[data-prevent-expand]){display:none!important}
@media(hover:none){${touch}
${line} ${BUTTON}{pointer-events:auto}}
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
      ctx?.doc.querySelectorAll(BUTTON).forEach((b) => b.remove());
      ctx?.doc.querySelectorAll(`[${ANSWERABLE}]`).forEach((l) => l.removeAttribute(ANSWERABLE));
      style?.remove();
      template = ctx = style = null;
    },
  };
}
