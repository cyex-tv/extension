import type { Feature, FeatureContext } from '../types';

// Twitch can mount the native control after hover. Keep the slot stable, including
// across wrapped lines, and let Twitch decide which messages can receive replies.
const NATIVE = ':is(button[data-a-target="chat-reply-button"],button[data-test-selector="chat-reply-button"],button[aria-label^="Click to reply" i])';
const BUTTON = 'button[data-cyextv-reply-action]';
const LINE = '[data-a-target="chat-line-message"]';
const CSS = `
${LINE} ${BUTTON}{all:unset;box-sizing:border-box;display:inline-grid;place-items:center;vertical-align:middle;width:22px;height:16px;visibility:hidden;color:inherit;cursor:pointer;border-radius:3px}
${LINE} ${BUTTON} svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
${LINE}:has(${BUTTON}) ${NATIVE}{display:none!important}
${LINE}:has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{visibility:visible;opacity:0;pointer-events:none}
${LINE}:is(:hover,:focus-within):has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{opacity:.8;pointer-events:auto}
${LINE} ${BUTTON}:hover{background:color-mix(in srgb,currentColor 14%,transparent)}
${LINE} ${BUTTON}:focus-visible{outline:2px solid currentColor}
@media(hover:none){${LINE}:has(${NATIVE}:enabled:not([aria-disabled="true"])) ${BUTTON}{opacity:1;pointer-events:auto;width:24px;height:24px}}
`;

export function inlineReply(): Feature {
  let ctx: FeatureContext | null = null;
  let template: HTMLButtonElement | null = null;
  let style: HTMLStyleElement | null = null;
  const click = (event: Event) => {
    const button = event.target instanceof Element && event.target.closest(BUTTON);
    if (!button || !ctx) return;
    const native = button.closest(LINE)?.querySelector<HTMLButtonElement>(NATIVE);
    event.preventDefault();
    event.stopPropagation();
    if (native && !native.disabled && native.getAttribute('aria-disabled') !== 'true') native.click();
  };
  return {
    id: 'inlineReply',
    enabled: (s) => !s.chat.hide.replyButton,
    start(c) {
      if (c.site.platform !== 'twitch') return;
      ctx = c;
      style = c.doc.createElement('style');
      style.textContent = CSS;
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
      if (!template || !ctx || !line.matches(LINE) || line.querySelector(BUTTON)) return;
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
