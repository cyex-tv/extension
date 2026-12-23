// Keyboard shortcuts: Alt+E toggles the emote menu, "/" jumps to the message box, Ctrl+H hides
// or shows near-duplicates in this tab (cyex deck's). Picking lines (Alt+Up/Down) is
// src/features/scroll/select.ts.
import { flipSimilar } from '../lines/similar';
import type { Feature, FeatureContext } from '../types';

/** How long the "near-duplicates hidden" note shows. */
export const NOTE_MS = 1500;

/** A short note over the page that says what a shortcut did (and to screen readers). */
function note(doc: Document, text: string) {
  doc.getElementById('cyextv-shortcut-note')?.remove();
  const n = doc.createElement('div');
  n.id = 'cyextv-shortcut-note';
  n.setAttribute('data-cyextv', '');
  n.setAttribute('role', 'status');
  n.textContent = text;
  n.style.cssText = 'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:2147483000;padding:6px 12px;border-radius:3px;background:rgba(20,20,22,.92);color:#fff;font:600 13px/1.4 Inter,system-ui,sans-serif;pointer-events:none';
  (doc.body ?? doc.documentElement).append(n);
  setTimeout(() => n.remove(), NOTE_MS);
}

/** Whether focus is somewhere text is typed, where "/" must stay a character. */
export function isTyping(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  const ce = el.getAttribute('contenteditable');
  return (el as HTMLElement).isContentEditable === true || ce === 'true' || ce === '' || ce === 'plaintext-only';
}

export function shortcuts(): Feature {
  let ctx: FeatureContext | null = null;
  let handler: ((e: KeyboardEvent) => void) | null = null;

  return {
    id: 'shortcuts',
    enabled: (s) => s.chat.shortcuts,
    start(c) {
      ctx = c;
      handler = (e) => {
        if (!ctx || e.isComposing) return;
        // Ctrl+H: near-duplicates, flipped for this tab. Not while typing in another text field.
        if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyH') {
          const active = ctx.doc.activeElement;
          if (isTyping(active) && active !== ctx.site.chatInput(ctx.doc)) return;
          e.preventDefault();
          e.stopPropagation();
          const flipped = flipSimilar(ctx.doc);
          const mode = ctx.settings.similar.mode;
          const hidden = mode === 'off' ? flipped : mode === 'hide' ? !flipped : false;
          note(ctx.doc, mode === 'dim' && !flipped ? 'Near-duplicates dimmed' : hidden ? 'Near-duplicates hidden' : 'Near-duplicates shown');
          return;
        }
        if (e.ctrlKey || e.metaKey) return;
        if (e.altKey && !e.shiftKey) {
          // A dead key (Mac é) is a typed character, not our shortcut.
          if (e.code !== 'KeyE' || e.key === 'Dead') return;
          // Only claim the key while the menu exists to answer it.
          if (!ctx.doc.documentElement.hasAttribute('data-cyextv-emote-menu')) return;
          e.preventDefault();
          ctx.doc.dispatchEvent(new CustomEvent('cyextv:emote-menu'));
        } else if (e.key === '/' && !e.altKey && !isTyping(ctx.doc.activeElement)) {
          const input = ctx.site.chatInput(ctx.doc);
          if (!input) return;
          e.preventDefault();
          input.focus();
        }
      };
      // Capture: it must work while focus is in the menu's own search box.
      c.doc.addEventListener('keydown', handler, true);
    },
    stop() {
      if (ctx && handler) ctx.doc.removeEventListener('keydown', handler, true);
      ctx?.doc.documentElement.removeAttribute('data-cyextv-similar-flip');
      handler = null;
      ctx = null;
    },
  };
}
