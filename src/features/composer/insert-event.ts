// How the content script asks the page script (src/main/insert.ts) to put text into Twitch's or
// Kick's message box through its editor. A cancelable DOM event on the box (Kick keeps the boxes of
// channels you left in its page) with a JSON string as `detail`; the page script cancels it when the
// text is in. On Kick the event can carry one of Kick's own emotes (`emote`) instead, which goes into
// its editor as an emote, not as its `[emote:id:name]` code.
export const INSERT_EVENT = 'cyextv:insert';
export const MAX_INSERT = 2000;

/** `replace`: how many characters before the caret go first, or 'all' for the whole box (then `text` may be empty). */
export type InsertRequest = { text: string; spaced: boolean; replace: number | 'all'; emote?: { id: string; name: string } };

export function readInsert(detail: unknown): InsertRequest | null {
  if (typeof detail !== 'string' || detail.length > MAX_INSERT + 100) return null;
  try {
    const v: unknown = JSON.parse(detail);
    if (typeof v !== 'object' || v === null) return null;
    const { text, spaced, replace, emote } = v as Record<string, unknown>;
    const rep = replace === 'all' ? 'all' : typeof replace === 'number' && Number.isInteger(replace) && replace > 0 && replace <= MAX_INSERT ? replace : 0;
    if (typeof emote === 'object' && emote !== null) {
      const { id, name } = emote as Record<string, unknown>;
      return typeof id === 'string' && /^\d{1,20}$/.test(id) && typeof name === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(name) ? { text: '', spaced: true, replace: rep === 'all' ? 0 : rep, emote: { id, name } } : null;
    }
    if (typeof text !== 'string' || text.length > MAX_INSERT || /[\r\n]/.test(text) || (text.length === 0 && rep !== 'all')) return null;
    return { text, spaced: spaced === true, replace: rep };
  } catch {
    return null;
  }
}

/** True when the page's editor (Twitch's Slate, Kick's Lexical) took the text. */
export function askInsert(doc: Document, field: HTMLElement, text: string, spaced: boolean, replace: number | 'all' = 0): boolean {
  if (!field.hasAttribute('data-slate-editor') && !field.hasAttribute('data-lexical-editor')) return false;
  const Ev = (doc.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
  return !field.dispatchEvent(new Ev(INSERT_EVENT, { detail: JSON.stringify({ text, spaced, replace }), bubbles: true, cancelable: true }));
}

/** True when Kick's editor took the emote (as an emote, with a space after it), in place of the `replace` characters before the caret. */
export function askEmote(doc: Document, field: HTMLElement, id: string, name: string, replace = 0): boolean {
  if (!field.hasAttribute('data-lexical-editor')) return false;
  const Ev = (doc.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
  return !field.dispatchEvent(new Ev(INSERT_EVENT, { detail: JSON.stringify({ emote: { id, name }, ...(replace ? { replace } : {}) }), bubbles: true, cancelable: true }));
}
