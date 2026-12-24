// The mod tools' floating cards: a warning's reason, the chat modes, a nuke and how it is getting on.
// One at a time.
import type { FeatureContext } from '../types';

export type Panels = ReturnType<typeof floatingPanels>;

export function floatingPanels(ctx: FeatureContext) {
  let panel: { el: HTMLElement; close: () => void; from: Element | null; keep: () => boolean } | null = null;
  let onFree = () => {};

  function take(refocus = false) {
    if (!panel) return;
    const p = panel;
    panel = null;
    p.close();
    p.el.remove();
    // Escape and Cancel hand focus back to where it was, not to the page's body.
    if (refocus && p.from instanceof HTMLElement && p.from.isConnected) p.from.focus({ preventScroll: true });
  }

  function close(refocus = false) {
    if (!panel) return;
    take(refocus);
    onFree();
  }

  /** A click elsewhere or Escape: closes the card, unless it has to stay. Whether it did. */
  function dismiss(refocus = false): boolean {
    if (!panel || panel.keep()) return false;
    close(refocus);
    return true;
  }

  /**
   * A floating card above `anchor` (or the message box), below it where that has more room (a line at
   * the top of chat). Always inside the window: taller than its room, it scrolls. `keep`: whether it
   * stays when the viewer clicks elsewhere.
   */
  function open(el: HTMLElement, anchor: Element | null, closed: () => void = () => {}, keep: () => boolean = () => false) {
    const d = ctx.doc;
    const from = d.activeElement === d.body ? null : d.activeElement;
    take();
    el.classList.add('cyextv-mp');
    el.setAttribute('data-cyextv', '');
    // The site's own shortcuts stay out of our fields.
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
    });
    d.body.append(el);
    const win = d.defaultView;
    const place = () => {
      const rect = (anchor?.isConnected ? anchor : ctx.site.chatInput(d))?.getBoundingClientRect();
      const vw = win?.innerWidth ?? 1024;
      const vh = win?.innerHeight ?? 768;
      el.style.maxHeight = '';
      const above = (rect?.top ?? vh) - 14;
      const below = rect ? vh - rect.bottom - 14 : 0;
      const down = el.offsetHeight > above && below > above;
      el.style.left = `${rect ? Math.max(8, Math.min(rect.left, vw - (el.offsetWidth || 320) - 8)) : 8}px`;
      el.style.top = down ? `${rect!.bottom + 6}px` : 'auto';
      el.style.bottom = down ? 'auto' : `${Math.max(8, vh - (rect?.top ?? vh) + 6)}px`;
      el.style.maxHeight = `${Math.max(120, Math.min(vh - 16, down ? below : above))}px`;
    };
    place();
    win?.addEventListener('resize', place);
    panel = {
      el,
      from,
      keep,
      close: () => {
        win?.removeEventListener('resize', place);
        closed();
      },
    };
  }

  function button(text: string, onclick: () => void, cls = '', label?: string): HTMLButtonElement {
    const b = ctx.doc.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (cls) b.className = cls;
    if (label) {
      b.title = label;
      b.setAttribute('aria-label', label);
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onclick();
    });
    return b;
  }

  function div(cls: string, text?: string): HTMLDivElement {
    const el = ctx.doc.createElement('div');
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  return {
    open,
    close,
    dismiss,
    button,
    div,
    /** The card that is open. */
    current: () => panel?.el ?? null,
    /** Runs when a card closed and no other took its place. */
    whenFree(fn: () => void) {
      onFree = fn;
    },
  };
}
