// Page world, Twitch only: puts text into the message box through its editor (Slate), found on
// the React props above the box. Typing through `execCommand` only changes what the box shows
// while it is empty: the editor still thinks it is empty, the placeholder stays on top of the
// text and nothing is sent. The content script asks with a cancelable event (src/features/
// composer/editor.ts); cancelling it says "done", so it knows not to type the text itself.
import { INSERT_EVENT, readInsert } from '../features/composer/insert-event';
import { fiberOf } from './react';

type Point = { path: number[]; offset: number };
type SlateLike = {
  selection: { anchor: Point; focus: Point } | null;
  insertText(text: string): void;
  select(target: unknown): void;
  start(at: number[]): Point;
  end(at: number[]): Point;
  string(at: unknown): string;
  delete(options?: unknown): void;
  deleteFragment(): void;
};
type Fiber = { memoizedProps?: unknown; return?: Fiber | null };

const isEditor = (v: unknown): v is SlateLike =>
  typeof v === 'object' && v !== null && ['insertText', 'select', 'start', 'end', 'string', 'delete', 'deleteFragment'].every((k) => typeof (v as Record<string, unknown>)[k] === 'function') && Array.isArray((v as { children?: unknown }).children);

/** The editor of the message box, from the props above it. */
export function editorOf(box: Element): SlateLike | null {
  let f = fiberOf(box) as Fiber | null;
  for (let i = 0; f && i < 40; i++, f = f.return ?? null) {
    const p = f.memoizedProps;
    const e = typeof p === 'object' && p !== null ? (p as { editor?: unknown }).editor : null;
    if (isEditor(e)) return e;
  }
  return null;
}

/**
 * Inserts at the editor's caret (its end when it has none), with a space first when `spaced` and
 * the character before isn't one. `replace` first removes that many characters before the caret,
 * or everything in the box.
 */
export function insert(editor: SlateLike, text: string, spaced: boolean, replace: number | 'all' = 0): boolean {
  try {
    if (replace === 'all') {
      editor.select({ anchor: editor.start([]), focus: editor.end([]) });
      editor.deleteFragment();
      if (!text) return true;
    }
    if (!editor.selection) editor.select(editor.end([]));
    if (typeof replace === 'number' && replace > 0) editor.delete({ distance: replace, reverse: true, unit: 'character' });
    const at = editor.selection?.focus;
    if (!at) return false;
    const prev = spaced ? editor.string({ anchor: editor.start([]), focus: at }).slice(-1) : '';
    editor.insertText(prev && !/[\s\u00a0\u200b\ufeff]/.test(prev) ? ` ${text}` : text);
    return true;
  } catch {
    return false;
  }
}

/** Listens for the content script's inserts (Twitch pages only); returns the way to stop. */
export function listenInsert(d: Document): () => void {
  const on = (e: Event) => {
    const req = readInsert((e as CustomEvent<unknown>).detail);
    const box = d.querySelector('[data-a-target="chat-input"][data-slate-editor]');
    const editor = req && box ? editorOf(box) : null;
    if (req && editor && insert(editor, req.text, req.spaced, req.replace)) e.preventDefault();
  };
  d.addEventListener(INSERT_EVENT, on);
  return () => d.removeEventListener(INSERT_EVENT, on);
}
