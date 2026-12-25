// The "Translate" button on a chat line: sends that message's words (without our emotes) to
// Google Translate through the background and shows the translation under the line, as text.
// Pressing it again hides it. Only ever for the line you pressed it on.
import { EMOTE_CLASS } from '../../chat/render';
import { ById, idOf } from '../by-id';
import { addAction, removeActions, useActionStyles } from '../actions/row';
import type { Feature, FeatureContext } from '../types';
import { languageName, readTranslation, targetLanguage, translateUrl } from './request';

const ACTION = 'translate';
const OUT_CLASS = 'cyextv-translation';
const STYLE_ID = 'cyextv-translate-style';
/** Lucide "languages". */
const ICON = 'm5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6';
const CSS = `
.${OUT_CLASS} { display: block; margin-top: 2px; padding: 3px 8px; border-radius: var(--cx-r-c); background: color-mix(in srgb, currentColor 7%, transparent); overflow-wrap: anywhere; }
/* Kick's rows run edge to edge and pad the message inside them: the box lines up with that. */
#chatroom-messages .${OUT_CLASS} { margin-inline: 8px; }
.${OUT_CLASS} small { display: block; font-size: 11px; color: color-mix(in srgb, currentColor 62%, transparent); }
`;

/** The words of a message body as shown, without our emotes or pictures (they would come back mangled). */
export function wordsOf(body: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n instanceof Element && (n.classList.contains(EMOTE_CLASS) || n.tagName === 'IMG' || n.matches('[data-a-target="emote-name"], [data-emote-id]'))) {
      out += ' ';
      return;
    }
    if (n.nodeType === 3) out += n.nodeValue ?? '';
    else n.childNodes.forEach(walk);
  };
  walk(body);
  return out.replace(/\s+/g, ' ').trim();
}

export function translate(): Feature {
  let ctx: FeatureContext | null = null;
  /** The translations shown (null: asked for), by message: a row the site makes anew (Kick) gets its own back. */
  const open = new ById<HTMLElement | null>(50);

  /** Shows a translation under its line. */
  const place = (message: Element, out: HTMLElement) => {
    const row = message.querySelector(':scope > .cyextv-actions');
    if (row) row.after(out);
    else message.append(out);
    const button = row?.querySelector(`[data-action="${ACTION}"]`);
    button?.setAttribute('aria-pressed', 'true');
    button?.removeAttribute('aria-busy');
  };

  const run = async (button: HTMLButtonElement, message: Element) => {
    if (!ctx?.fetch || button.hasAttribute('aria-busy')) return;
    const c = ctx;
    const id = idOf(c.site, message);
    const shown = message.querySelector(`:scope > .${OUT_CLASS}`);
    if (shown) {
      shown.remove();
      open.delete(id);
      button.setAttribute('aria-pressed', 'false');
      return;
    }
    const body = c.site.body(message);
    const to = targetLanguage(c.settings.translate.to, c.doc.defaultView?.navigator.languages ?? []);
    const url = body ? translateUrl(wordsOf(body), to) : null;
    const out = c.doc.createElement('span');
    out.className = OUT_CLASS;
    out.setAttribute('role', 'status');
    const note = c.doc.createElement('small');
    const text = c.doc.createElement('span');
    text.dir = 'auto';
    out.append(note, text);
    if (!url) {
      note.textContent = 'Nothing to translate in this message.';
    } else {
      button.setAttribute('aria-busy', 'true');
      open.set(id, null);
      try {
        const t = readTranslation(await c.fetch!(url));
        if (!t) note.textContent = 'Couldn’t translate this message. Try again in a moment.';
        else if (t.from && t.from.split('-')[0] === to.split('-')[0]) note.textContent = `Already in ${languageName(to)}.`;
        else {
          note.textContent = t.from ? `From ${languageName(t.from)}, by Google Translate` : 'By Google Translate';
          text.textContent = t.text;
        }
      } catch (e) {
        note.textContent = /no_permission/.test(String(e)) ? 'Translation needs its permission: switch “Translate button” off and on again in the extension’s settings.' : 'Couldn’t reach Google Translate. Try again in a moment.';
      } finally {
        button.removeAttribute('aria-busy');
      }
    }
    if (ctx !== c) return;
    open.set(id, out);
    // The row can have been made anew meanwhile.
    const now = message.isConnected ? message : id && c.site.messages(c.doc).find((m) => idOf(c.site, m) === id);
    if (now) place(now, out);
  };

  return {
    id: 'translate',
    enabled: (s) => s.translate.enabled,
    start(c) {
      ctx = c;
      useActionStyles(c.doc, c.site.messageSelector);
      if (!c.doc.getElementById(STYLE_ID)) {
        const style = c.doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (c.doc.head ?? c.doc.documentElement).append(style);
      }
    },
    message(message) {
      if (!ctx || !ctx.site.body(message)) return;
      const button = addAction(message, { id: ACTION, label: 'Translate', icon: ICON, run: (b, m) => void run(b, m) });
      const kept = open.size ? open.get(idOf(ctx.site, message)) : undefined;
      if (kept) place(message, kept);
      else if (kept === null) button.setAttribute('aria-busy', 'true');
    },
    stop() {
      const doc = ctx?.doc;
      ctx = null;
      open.clear();
      if (!doc) return;
      doc.querySelectorAll(`.${OUT_CLASS}`).forEach((n) => n.remove());
      removeActions(doc, ACTION);
      doc.getElementById(STYLE_ID)?.remove();
    },
  };
}
