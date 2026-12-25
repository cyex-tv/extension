// Page world, Twitch only: puts text into the message box through its editor (Slate), found on
// the React props above the box. Typing through `execCommand` only changes what the box shows
// while it is empty: the editor still thinks it is empty, the placeholder stays on top of the
// text and nothing is sent. The content script asks with a cancelable event (src/features/
// composer/editor.ts); cancelling it says "done", so it knows not to type the text itself.
import { INSERT_EVENT, readInsert } from '../features/composer/insert-event';
import { fiberOf } from './react';

type Point = { path: number[]; offset: number };
type SlateLike = {
  children: unknown[];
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
 * Selects the `replace` characters before the caret when they start with one of Twitch's own emotes
 * (the editor makes one of a word that names it, and it counts as its name); false when they don't.
 */
function selectEmoteBack(editor: SlateLike, at: Point, replace: number): boolean {
  const [line, i] = at.path;
  if (at.path.length !== 2 || line === undefined || i === undefined || i < 2) return false;
  const nodes = (editor.children[line] as { children?: { type?: unknown; emoteName?: unknown; text?: unknown }[] } | undefined)?.children;
  const emote = nodes?.[i - 1];
  const before = nodes?.[i - 2]?.text;
  if (emote?.type !== 'emote' || typeof emote.emoteName !== 'string' || emote.emoteName.length !== replace - at.offset || typeof before !== 'string') return false;
  editor.select({ anchor: { path: [line, i - 2], offset: before.length }, focus: at });
  return true;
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
    const caret = editor.selection?.focus;
    if (typeof replace === 'number' && caret && replace > caret.offset && selectEmoteBack(editor, caret, replace)) editor.deleteFragment();
    else if (typeof replace === 'number' && replace > 0) editor.delete({ distance: replace, reverse: true, unit: 'character' });
    const at = editor.selection?.focus;
    if (!at) return false;
    const prev = spaced ? editor.string({ anchor: editor.start([]), focus: at }).slice(-1) : '';
    editor.insertText(prev && !/[\s\u00a0\u200b\ufeff]/.test(prev) ? ` ${text}` : text);
    return true;
  } catch {
    return false;
  }
}

/** The box the content script asks about. */
const boxFor = (e: Event, d: Document, selector: string): Element | null => (e.target instanceof Element ? e.target.closest(selector) : d.querySelector(selector));

/** Listens for the content script's inserts (Twitch pages only); returns the way to stop. */
export function listenInsert(d: Document): () => void {
  const on = (e: Event) => {
    const req = readInsert((e as CustomEvent<unknown>).detail);
    if (req?.emote) return;
    const box = boxFor(e, d, '[data-a-target="chat-input"][data-slate-editor]');
    const editor = req && box ? editorOf(box) : null;
    if (req && editor && insert(editor, req.text, req.spaced, req.replace)) e.preventDefault();
  };
  d.addEventListener(INSERT_EVENT, on);
  return () => d.removeEventListener(INSERT_EVENT, on);
}

// --- Kick: text into its editor (Lexical), and its own emotes as the emote its own picker puts in.

type LexicalNode = { clear?(): void; select?(): void; selectEnd?(): void; remove?(): void; getChildren?(): LexicalNode[]; getTextContent?(): string; getPreviousSibling?(): LexicalNode | null; exportJSON?(): { emoteName?: unknown } };
type LexicalPoint = { key: string; offset: number; type: 'text' | 'element'; set?(key: string, offset: number, type: 'text' | 'element'): void };
type LexicalSelection = { insertNodes(nodes: unknown[]): void; insertText(text: string): void; anchor?: LexicalPoint; focus?: LexicalPoint };
type LexicalLike = {
  update(fn: () => void, options?: { discrete?: boolean }): void;
  _nodes: Map<string, { klass: { importJSON(json: unknown): unknown } }>;
  _pendingEditorState: { _selection: LexicalSelection | null; _nodeMap: Map<string, LexicalNode> } | null;
};

const isLexical = (v: unknown): v is LexicalLike =>
  typeof v === 'object' && v !== null && typeof (v as LexicalLike).update === 'function' && (v as LexicalLike)._nodes instanceof Map;

/**
 * Selects the `replace` characters before the caret (one of Kick's emotes counts as its name);
 * false, with nothing changed, when they aren't there.
 */
function selectBack(state: NonNullable<LexicalLike['_pendingEditorState']>, sel: LexicalSelection, replace: number): boolean {
  const from = sel.anchor;
  const at = sel.focus;
  if (!from?.set || !at || at.type !== 'text' || from.key !== at.key || from.offset !== at.offset) return false;
  const more = replace - at.offset;
  if (more > 0) {
    const emote = state._nodeMap.get(at.key)?.getPreviousSibling?.();
    const name = emote?.exportJSON?.().emoteName;
    if (typeof name !== 'string' || name.length !== more) return false;
    emote?.remove?.();
  }
  from.set(at.key, Math.max(0, -more), 'text');
  return true;
}

/** Inserts the emote at the editor's caret (its end when it has none) in place of `replace` characters before it, then a space. */
export function insertKickEmote(editor: LexicalLike, emote: { id: string; name: string }, replace = 0): boolean {
  const klass = editor._nodes.get('custom-emote')?.klass;
  if (typeof klass?.importJSON !== 'function') return false;
  let done = false;
  try {
    editor.update(() => {
      const state = editor._pendingEditorState;
      if (!state) return;
      if (!state._selection) state._nodeMap.get('root')?.selectEnd?.();
      const sel = state._selection;
      if (!sel || typeof sel.insertNodes !== 'function' || (replace && !selectBack(state, sel, replace))) return;
      sel.insertNodes([klass.importJSON({ emoteId: emote.id, emoteName: emote.name, type: 'custom-emote', version: 1 })]);
      state._selection?.insertText(' ');
      done = true;
    }, { discrete: replace > 0 });
  } catch {
    return false;
  }
  return done;
}

/**
 * Puts text in at the editor's caret (its end when it has none), with a space first when `spaced` and
 * the character before isn't one. `replace` characters before the caret go first (one of Kick's
 * emotes counts as its name); when they aren't there, nothing is changed. The caret ends right after
 * the text, on the page too, before this returns.
 */
export function insertKickText(editor: LexicalLike, text: string, spaced: boolean, replace: number): boolean {
  let done = false;
  try {
    editor.update(() => {
      const state = editor._pendingEditorState;
      if (!state) return;
      if (!state._selection) state._nodeMap.get('root')?.selectEnd?.();
      const sel = state._selection;
      if (!sel || typeof sel.insertText !== 'function') return;
      const at = sel.focus;
      const node = at && state._nodeMap.get(at.key);
      if (replace && !selectBack(state, sel, replace)) return;
      let prev = '';
      if (spaced && at && node) {
        const text = (n?: LexicalNode | null) => n?.getTextContent?.() ?? '';
        prev = at.type === 'element' ? text(node.getChildren?.()[at.offset - 1]) : text(node).slice(0, at.offset) || text(node.getPreviousSibling?.());
      }
      sel.insertText(prev && !/[\s\u00a0\u200b\ufeff]$/.test(prev) ? ` ${text}` : text);
      done = true;
    }, { discrete: true });
  } catch {
    return false;
  }
  return done;
}

/**
 * Replaces everything in the box with `text`, at once. Selecting the box and typing over it doesn't
 * do: the editor draws typed text a moment later, which looks like it wasn't taken.
 */
export function setKickText(editor: LexicalLike, text: string): boolean {
  let done = false;
  try {
    editor.update(() => {
      const state = editor._pendingEditorState;
      const [line, ...rest] = state?._nodeMap.get('root')?.getChildren?.() ?? [];
      if (!state || !line?.clear || !line.select) return;
      for (const other of rest) other.remove?.();
      line.clear();
      line.select();
      if (!state._selection) return;
      if (text) state._selection.insertText(text);
      done = true;
    }, { discrete: true });
  } catch {
    return false;
  }
  return done;
}

/** Listens for the content script's inserts (Kick pages only); returns the way to stop. */
export function listenKickInsert(d: Document): () => void {
  const on = (e: Event) => {
    const req = readInsert((e as CustomEvent<unknown>).detail);
    const box = boxFor(e, d, '[data-testid="chat-input"][data-lexical-editor], #message-input[data-lexical-editor]');
    const editor = box ? (box as unknown as { __lexicalEditor?: unknown }).__lexicalEditor : null;
    if (!req || !isLexical(editor)) return;
    if (req.emote ? insertKickEmote(editor, req.emote, req.replace === 'all' ? 0 : req.replace) : req.replace === 'all' ? setKickText(editor, req.text) : insertKickText(editor, req.text, req.spaced, req.replace)) e.preventDefault();
  };
  d.addEventListener(INSERT_EVENT, on);
  return () => d.removeEventListener(INSERT_EVENT, on);
}
