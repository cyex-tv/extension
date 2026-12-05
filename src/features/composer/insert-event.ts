// How the content script asks the page script (src/main/insert.ts) to put text into Twitch's
// message box through its editor. A cancelable DOM event with a JSON string as `detail`; the
// page script cancels it when the text is in.
export const INSERT_EVENT = 'cyextv:insert';
export const MAX_INSERT = 2000;

/** `replace`: how many characters before the caret go first, or 'all' for the whole box (then `text` may be empty). */
export type InsertRequest = { text: string; spaced: boolean; replace: number | 'all' };

export function readInsert(detail: unknown): InsertRequest | null {
  if (typeof detail !== 'string' || detail.length > MAX_INSERT + 100) return null;
  try {
    const v: unknown = JSON.parse(detail);
    if (typeof v !== 'object' || v === null) return null;
    const { text, spaced, replace } = v as Record<string, unknown>;
    const rep = replace === 'all' ? 'all' : typeof replace === 'number' && Number.isInteger(replace) && replace > 0 && replace <= MAX_INSERT ? replace : 0;
    if (typeof text !== 'string' || text.length > MAX_INSERT || /[\r\n]/.test(text) || (text.length === 0 && rep !== 'all')) return null;
    return { text, spaced: spaced === true, replace: rep };
  } catch {
    return null;
  }
}

/** True when the page's editor took the text. */
export function askInsert(doc: Document, field: HTMLElement, text: string, spaced: boolean, replace: number | 'all' = 0): boolean {
  if (!field.hasAttribute('data-slate-editor')) return false;
  const Ev = (doc.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
  return !doc.dispatchEvent(new Ev(INSERT_EVENT, { detail: JSON.stringify({ text, spaced, replace }), cancelable: true }));
}
