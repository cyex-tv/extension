// Where the reply button goes: after the last word of the message, on the same line; where that line
// has no room left, beside the pin button in the top corner. The button is out of the text's flow, so
// it never wraps or changes a line's height. Measured when a line is pointed at or focused, never for
// every line that comes in.

export const REPLY_SIZE = 24;
/** Between the last word and the button. */
const GAP = 4;
/** Between the button and the pin. */
const PIN_GAP = 2;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The end of the last row of text: how far it reaches and its middle. Taller things on it (emotes) count. */
export function lastRow(rects: readonly Box[]): { left: number; right: number; middle: number } | null {
  let last: Box | null = null;
  const drawn = rects.filter((r) => r.right > r.left && r.bottom > r.top);
  for (const r of drawn) if (!last || r.bottom > last.bottom) last = r;
  if (!last) return null;
  // Field by field: a DOMRect has nothing of its own to spread.
  const row = { left: last.left, right: last.right, top: last.top, bottom: last.bottom };
  for (const r of drawn) {
    const middle = (r.top + r.bottom) / 2;
    if (middle < last.top || middle > last.bottom) continue;
    row.left = Math.min(row.left, r.left);
    row.right = Math.max(row.right, r.right);
    row.top = Math.min(row.top, r.top);
  }
  return { left: row.left, right: row.right, middle: (row.top + row.bottom) / 2 };
}

/** The button's top left corner. `corner`: where the pin is, or would be. */
export function replySpot(rects: readonly Box[], corner: Box, pinned: boolean, rtl = false): { x: number; y: number; inCorner: boolean } {
  const row = lastRow(rects);
  if (row) {
    const y = row.middle - REPLY_SIZE / 2;
    if (rtl) {
      const x = row.left - GAP - REPLY_SIZE;
      if (x >= (pinned ? corner.right + PIN_GAP : corner.left)) return { x, y, inCorner: false };
    } else {
      const x = row.right + GAP;
      if (x + REPLY_SIZE <= (pinned ? corner.left - PIN_GAP : corner.right)) return { x, y, inCorner: false };
    }
  }
  const beside = rtl ? corner.right + PIN_GAP : corner.left - PIN_GAP - REPLY_SIZE;
  return { x: pinned ? beside : corner.left, y: corner.top, inCorner: true };
}

/** What is written on the line: the message, and what stands after it (“(timed out 10m)”). */
function written(body: Element, button: Element): Box[] {
  const doc = body.ownerDocument;
  const out: Box[] = [];
  for (let el: Element | null = body; el; el = el.nextElementSibling) {
    if (el === button) continue;
    const range = doc.createRange();
    range.selectNode(el);
    out.push(...range.getClientRects());
  }
  return out;
}

/** Puts the button in its place. `edge`: the pin's distance from the line's top right corner. */
export function placeReply(line: Element, body: Element, button: HTMLElement, edge: { x: number; y: number }): void {
  const parent = button.offsetParent;
  if (!parent) return;
  const rtl = line.ownerDocument.defaultView?.getComputedStyle(line).direction === 'rtl';
  const pin = line.querySelector(':scope > button[data-cyextv-pin]')?.getBoundingClientRect();
  const box = line.getBoundingClientRect();
  const left = rtl ? box.left + edge.x : box.right - edge.x - REPLY_SIZE;
  const top = box.top + Math.max(0, Math.min((box.height - REPLY_SIZE) / 2, edge.y));
  const corner = pin?.width ? pin : { left, right: left + REPLY_SIZE, top, bottom: top + REPLY_SIZE };
  const spot = replySpot(written(body, button), corner, !!pin?.width, rtl);
  const from = parent.getBoundingClientRect();
  button.style.left = `${spot.x - from.left - parent.clientLeft}px`;
  button.style.top = `${spot.y - from.top - parent.clientTop}px`;
  button.toggleAttribute('data-corner', spot.inCorner);
}
