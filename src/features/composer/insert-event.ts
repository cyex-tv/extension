// How the content script asks the page script (src/main/insert.ts) to put text into Twitch's
// message box through its editor. A cancelable DOM event with a JSON string as `detail`; the
// page script cancels it when the text is in.
export const INSERT_EVENT = 'cyextv:insert';
export const MAX_INSERT = 2000;

export type InsertRequest = { text: string; spaced: boolean };

export function readInsert(detail: unknown): InsertRequest | null {
  if (typeof detail !== 'string' || detail.length > MAX_INSERT + 100) return null;
  try {
    const v: unknown = JSON.parse(detail);
    if (typeof v !== 'object' || v === null) return null;
    const { text, spaced } = v as Record<string, unknown>;
    return typeof text === 'string' && text.length > 0 && text.length <= MAX_INSERT && !/[\r\n]/.test(text) ? { text, spaced: spaced === true } : null;
  } catch {
    return null;
  }
}

/** True when the page's editor took the text. */
export function askInsert(doc: Document, field: HTMLElement, text: string, spaced: boolean): boolean {
  if (!field.hasAttribute('data-slate-editor')) return false;
  const Ev = (doc.defaultView?.CustomEvent ?? CustomEvent) as typeof CustomEvent;
  return !doc.dispatchEvent(new Ev(INSERT_EVENT, { detail: JSON.stringify({ text, spaced }), cancelable: true }));
}
