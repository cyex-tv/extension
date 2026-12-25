// A small row of buttons over a chat line's top right corner, shown while the pointer is on the line or a
// button in it has focus (so Tab reaches them). Features add their own button with `addAction`;
// one row per line, kept in order of the features. Our own node only: the site's are untouched.
export const ROW_CLASS = 'cyextv-actions';
const STYLE_ID = 'cyextv-actions-style';

export function actionsCss(messageSelector: string): string {
  return `
/* The row floats over the line's top right (left of the site's own hover icons) and never takes layout space, so
   lines keep their height; hidden until the line is hovered or a button in it has focus. A line the
   site doesn't position itself is marked by addAction and made the row's anchor here; one the site
   positions (Kick's list places every line with position: absolute) is left exactly as it is. */
/* A low priority fallback: Twitch's own styles are in no layer, so they win.
   Never force style recalculation between two consecutive chat writes. */
@layer cyextv-anchor { :where([data-cyextv-anchor]) { position: relative; } }
.${ROW_CLASS} { position: absolute; top: 2px; right: 44px; z-index: 2; display: inline-flex; gap: 2px; padding: 1px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent); border-radius: var(--cx-r-s);
  background: var(--color-background-base, var(--color-background-body, var(--cx-surface))); opacity: 0; pointer-events: none; transition: opacity .12s ease; }
:is(${messageSelector}, [data-cyextv-history]):hover .${ROW_CLASS}, .${ROW_CLASS}:focus-within { opacity: 1; pointer-events: auto; }
.${ROW_CLASS} button { display: inline-grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 1px solid transparent; border-radius: var(--cx-r-c); background: none; color: inherit; cursor: pointer; opacity: .75; }
.${ROW_CLASS} button:hover { opacity: 1; background: color-mix(in srgb, currentColor 12%, transparent); }
.${ROW_CLASS} button:focus-visible { opacity: 1; outline: 2px solid currentColor; outline-offset: 1px; }
.${ROW_CLASS} button:active { opacity: .5; }
.${ROW_CLASS} button[aria-busy='true'] { opacity: .45; cursor: progress; }
.${ROW_CLASS} svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
@media (prefers-reduced-motion: reduce) { .${ROW_CLASS} { transition: none; } }
`;
}

export function useActionStyles(doc: Document, messageSelector: string): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = actionsCss(messageSelector);
  (doc.head ?? doc.documentElement).append(style);
}

export function removeActionStyles(doc: Document): void {
  if (doc.querySelector(`.${ROW_CLASS}`)) return;
  doc.getElementById(STYLE_ID)?.remove();
}

export type Action = {
  /** Unique per feature; a line gets each action once. */
  id: string;
  label: string;
  /** A 24-grid Lucide path. */
  icon: string;
  run: (button: HTMLButtonElement, message: Element) => void;
};

/** Adds `action`'s button to the line's row (making the row on first use). */
export function addAction(message: Element, action: Action): HTMLButtonElement {
  const doc = message.ownerDocument;
  let row = message.querySelector<HTMLElement>(`:scope > .${ROW_CLASS}`);
  if (!row) {
    row = doc.createElement('span');
    row.className = ROW_CLASS;
    row.setAttribute('data-cyextv', '');
    const position = (message as HTMLElement).style?.position ?? '';
    // Kick places its rows with a class in a cascade layer, which ours, coming later, would beat:
    // each row would keep its place in the flow and be moved down by its offset as well.
    if (!message.hasAttribute('data-index') && (position === '' || position === 'static')) message.setAttribute('data-cyextv-anchor', '');
    message.append(row);
  }
  const old = row.querySelector<HTMLButtonElement>(`[data-action="${action.id}"]`);
  if (old) return old;
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.action = action.id;
  button.title = action.label;
  button.setAttribute('aria-label', action.label);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', action.icon);
  svg.append(path);
  button.append(svg);
  button.addEventListener('click', (e) => {
    // The site's own handlers (open the card, reply) must not take this click.
    e.preventDefault();
    e.stopPropagation();
    action.run(button, message);
  });
  row.append(button);
  return button;
}

/** Takes one feature's buttons off every line (and empty rows with them). */
export function removeActions(doc: Document, id: string): void {
  doc.querySelectorAll(`.${ROW_CLASS} [data-action="${id}"]`).forEach((b) => b.remove());
  doc.querySelectorAll(`.${ROW_CLASS}`).forEach((r) => {
    if (!r.childElementCount) {
      r.parentElement?.removeAttribute('data-cyextv-anchor');
      r.remove();
    }
  });
  removeActionStyles(doc);
}
