import { insertAtCaret, restoreCaret } from '../composer/editor';
import type { Feature, FeatureContext } from '../types';

// Twitch can mount the native control after hover. Keep the slot stable, including
// across wrapped lines, and let Twitch decide which messages can receive replies.
const NATIVE = ':is(button[data-a-target="chat-reply-button"],button[data-test-selector="chat-reply-button"],button[aria-label^="Click to reply" i])';
const BUTTON = 'button[data-cyextv-reply-action]';

function css(line: string, twitch: boolean): string {
  const look = `
${line} ${BUTTON}{all:unset;box-sizing:border-box;display:inline-grid;place-items:center;vertical-align:middle;width:16px;height:16px;visibility:hidden;color:inherit;cursor:pointer;border-radius:50%}
${line} ${BUTTON} svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
${line} ${BUTTON}:hover{background:color-mix(in srgb,currentColor 14%,transparent)}
${line} ${BUTTON}:focus-visible{outline:2px solid currentColor}
`;
  if (twitch)
    return `${look}${line}:has(${BUTTON}) ${NATIVE}{display:none!important}
${line}:has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{visibility:visible;opacity:0;pointer-events:none}
${line}:is(:hover,:focus-within):has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{opacity:.8;pointer-events:auto}
@media(hover:none){${line}:has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{opacity:1;pointer-events:auto;width:24px;height:24px}}
`;
  // Elsewhere every message can be answered (by name at least), and the site's own button may
  // only exist while the line is hovered. It sits over the line's bottom right corner rather than
  // after the text, so a line that nearly fills the width doesn't wrap the button onto a line of
  // its own; on the row's hover colour, so text under it doesn't show through. Touch keeps it
  // after the text, where it always shows.
  return `${look}${line} ${BUTTON}{visibility:visible;opacity:0;pointer-events:none;position:absolute;inset-inline-end:12px;bottom:2px;width:20px;height:20px;border-radius:4px;background:rgb(35,39,43)}
html[data-cyextv-corners="sharp"] ${line} ${BUTTON}{border-radius:3px}
${line}:has(> [data-cyextv-pin]) ${BUTTON}{inset-inline-end:40px}
${line}:is(:hover,:focus-within) ${BUTTON}{opacity:.8;pointer-events:auto}
${line} ${BUTTON}:hover{opacity:1;background:color-mix(in srgb,currentColor 14%,rgb(35,39,43))}
${line}:has(${BUTTON}) button:is([aria-label="Reply" i],[title="Reply" i]):not([data-cyextv],[data-prevent-expand]){display:none!important}
@media(hover:none){${line} ${BUTTON}{position:static;margin-left:4px;background:none;opacity:1;pointer-events:auto;width:24px;height:24px}}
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
      ctx.site.body(line)?.after(template.cloneNode(true));
    },
    stop() {
      ctx?.doc.removeEventListener('click', click, true);
      ctx?.doc.querySelectorAll(BUTTON).forEach((b) => b.remove());
      style?.remove();
      template = ctx = style = null;
    },
  };
}
