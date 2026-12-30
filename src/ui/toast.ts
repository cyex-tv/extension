// The short note at the bottom of the extension's pages (cyex-app toast), with an optional undo. A
// longer text (what an import left switched off) stays longer.
// The page needs `<div id="toast" class="toast" role="status" aria-live="polite"></div>`; the
// settings menu passes its own box (it may live in a shadow root, out of `document`'s reach).
import { el } from './dom';

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export function toast(text: string, undo?: () => void, box: HTMLElement | null = document.querySelector<HTMLElement>('#toast')): void {
  if (!box) return;
  const kids: Node[] = [el('span', {}, text)];
  if (undo) {
    const b = el('button', { type: 'button', className: 'link' }, 'Undo');
    b.addEventListener('click', () => {
      box.replaceChildren();
      undo();
    });
    kids.push(b);
  }
  box.replaceChildren(...kids);
  const before = timers.get(box);
  if (before) clearTimeout(before);
  timers.set(
    box,
    setTimeout(() => box.replaceChildren(), Math.max(6000, text.length * 50)),
  );
}
