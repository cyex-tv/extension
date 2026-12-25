// Name fonts (platform ADR 0094): the font a subscriber's username shows in. A file is fetched the
// first time a name on screen needs it, once per page, and added from its bytes, so the site's
// font-src doesn't matter. Until it is there the name keeps the site's font. The files hold
// A-Z a-z 0-9 _ only and carry their own size, so nothing here changes the font size.
import type { NameFont } from './cyextv';

/** `name`: the site's own text shows. `login`: the login our name display draws instead. */
const FONT = 'data-cyextv-font';
/** The name is a box of its own (Kick's button), not inline text. */
const BOX = 'data-cyextv-font-box';
/** On a user card: the name before its message lines shows in the font too. */
const ROWS = 'data-cyextv-font-rows';
const FAMILY = '--cyextv-font';

/** Whether the fonts have every character of this name. */
export const fontFits = (name: string): boolean => /^[A-Za-z0-9_]+$/.test(name);

// Letters reach past the name's ends and above and below its line. The padding makes room that the
// paint fills (it is clipped to the text), the margin takes it back. An inline name has no line
// height of its own, so a line never grows; a box would collapse, so it keeps the site's, less a
// pixel each way: browsers round a font's height, which can put its baseline that much off.
// No breaks: Firefox would put the end of a name on a new line, for the margins taken off its room.
const shown = `:is([${FONT}="name"]:not([data-cyextv-name]),[${FONT}="login"][data-cyextv-name="login"]):not([data-cyextv-nick])`;
export const NAME_FONT_CSS = `
:is(${shown},[${ROWS}] .cyextv-uc-name){--cyextv-font-em:1em;font-family:var(${FAMILY}),sans-serif!important;font-weight:400!important;font-style:normal;font-synthesis:none;letter-spacing:0;text-transform:none;white-space:nowrap;line-height:0!important;padding-inline:calc(var(--cyextv-font-em)*.34);margin-inline:calc(var(--cyextv-font-em)*-.34)}
${shown}[data-cyextv-name]{--cyextv-font-em:var(--cyextv-name-size,13px)}
${shown}[data-cyextv-name][data-cyextv-paint]:not(button){padding-block:calc(var(--cyextv-font-em)*1.2) calc(var(--cyextv-font-em)*.5)}
${shown}[${BOX}]{line-height:inherit!important;padding-block:calc(var(--cyextv-font-em)*.3);margin-block:calc(var(--cyextv-font-em)*-.3 - 1px)}
`;

/** Shows `el` in a loaded font, or (null) in the site's again. */
export function setFont(el: HTMLElement, family: string | null, shows: 'name' | 'login' = 'name') {
  if (!family) {
    if (!el.hasAttribute(FONT)) return;
    el.removeAttribute(FONT);
    el.removeAttribute(BOX);
    el.style.removeProperty(FAMILY);
    return;
  }
  // Read once per name: a button is laid out as a box whatever its display says.
  if (!el.hasAttribute(FONT)) el.toggleAttribute(BOX, el.tagName === 'BUTTON' || el.ownerDocument.defaultView?.getComputedStyle(el).display !== 'inline');
  if (el.style.getPropertyValue(FAMILY) !== family) el.style.setProperty(FAMILY, family);
  if (el.getAttribute(FONT) !== shows) el.setAttribute(FONT, shows);
}

/** The same for the names before a user card's message lines. */
export function setRowsFont(card: HTMLElement, family: string | null) {
  card.toggleAttribute(ROWS, !!family);
  if (family) card.style.setProperty(FAMILY, family);
  else card.style.removeProperty(FAMILY);
}

/** Takes the fonts off every name on the page. */
export function clearFonts(doc: Document) {
  doc.querySelectorAll<HTMLElement>(`[${FONT}]`).forEach((n) => setFont(n, null));
  doc.querySelectorAll<HTMLElement>(`[${ROWS}]`).forEach((n) => setRowsFont(n, null));
}

/** No answer by then counts as a failure (the background can go away without one). */
export const FONT_TIMEOUT_MS = 20_000;
/** The waits before a font that didn't load is asked for again; the last one repeats. */
export const FONT_RETRY_MS = [30_000, 120_000, 600_000];

type Entry = { family: string; face?: FontFace; loading?: Promise<void> | undefined; failures: number; retryAt: number };
/** The files of a page by address, kept across Apps (a settings change) so none is fetched twice. */
const pages = new WeakMap<Document, Map<string, Entry>>();
let made = 0;

export class NameFonts {
  /** The faces this App put on the page. */
  private added = new Set<FontFace>();
  /** Fonts this App waits for, loading or until their next try. */
  private waiting = new Set<string>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private stopped = false;
  private entries: Map<string, Entry>;

  constructor(
    private doc: Document,
    private load: (url: string) => Promise<ArrayBuffer>,
    /** A font arrived, or may be asked for again: draw the names that wear it. */
    private changed: (id: string) => void,
    private now: () => number = Date.now,
  ) {
    this.entries = pages.get(doc) ?? new Map();
    pages.set(doc, this.entries);
  }

  /** The CSS family of a font, or null while it isn't here (which fetches it). */
  family(font: NameFont): string | null {
    if (this.stopped || typeof FontFace === 'undefined' || !this.doc.fonts) return null;
    let e = this.entries.get(font.url);
    if (!e) this.entries.set(font.url, (e = { family: `cyextv-name-${++made}`, failures: 0, retryAt: 0 }));
    if (e.face) {
      if (!this.added.has(e.face)) {
        this.doc.fonts.add(e.face);
        this.added.add(e.face);
      }
      return `"${e.family}"`;
    }
    if (this.waiting.has(font.url)) return null;
    this.waiting.add(font.url);
    const again = () => {
      this.waiting.delete(font.url);
      if (!this.stopped) this.changed(font.id);
    };
    const wait = e.retryAt - this.now();
    if (!e.loading && wait > 0) {
      this.later(again, wait);
      return null;
    }
    e.loading ??= this.fetch(font.url, e);
    void e.loading.then(again);
    return null;
  }

  private later(fn: () => void, ms: number) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    this.timers.add(timer);
  }

  private async fetch(url: string, e: Entry) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('timeout')), FONT_TIMEOUT_MS)));
    try {
      const face = new FontFace(e.family, await Promise.race([this.load(url), late]));
      await face.load();
      e.face = face;
    } catch {
      e.retryAt = this.now() + FONT_RETRY_MS[Math.min(e.failures++, FONT_RETRY_MS.length - 1)]!;
    }
    clearTimeout(timer);
    e.loading = undefined;
  }

  stop() {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.waiting.clear();
    for (const f of this.added) this.doc.fonts.delete(f);
    this.added.clear();
  }
}
