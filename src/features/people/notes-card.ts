import { arrangeCard, cardBody } from './card-layout';
// Nickname and note fields on the site's user card. Drawn once per person shown, so typing is
// never interrupted by chat; saved when a field loses focus, on Enter (in the nickname) or on Esc.
import { watchCard } from './card-watch';
import { orToast } from '../../ui/not-saved';
import type { Feature, FeatureContext } from '../types';
import { NICK_MAX, NOTE_MAX, type NotePlatform, type NotesStore, notes } from './notes';

const ATTR = 'data-cyextv-usercard-notes';
const BORDER = 'color-mix(in srgb, currentColor 15%, transparent)';
const CSS = `
[${ATTR}]{padding:0 10px;border-top:1px solid ${BORDER};font-size:12px;text-align:left;color:inherit}
[${ATTR}] .cyextv-nc-head{font-weight:500;cursor:pointer;padding:6px 0;opacity:.8}
[${ATTR}] .cyextv-nc-head:hover,[${ATTR}][open] .cyextv-nc-head{opacity:1}
[${ATTR}] .cyextv-nc-fields{display:grid;gap:5px;padding-bottom:8px}
[${ATTR}] label{display:grid;gap:2px}
[${ATTR}] .cyextv-nc-label{opacity:.7}
[${ATTR}] input,[${ATTR}] textarea{width:100%;box-sizing:border-box;padding:4px 6px;border:1px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:var(--cx-r-c);background:transparent;color:inherit;font:inherit}
[${ATTR}] textarea{resize:vertical;min-height:44px}
[${ATTR}] .cyextv-nc-hint{opacity:.6}
[${ATTR}] .cyextv-nc-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
[${ATTR}] .cyextv-nc-color{display:inline-flex;align-items:center;gap:6px}
[${ATTR}] input[type="color"]{width:32px;height:22px;padding:0 2px}
[${ATTR}] .cyextv-nc-clear:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
[${ATTR}] :is(.cyextv-nc-head,input,textarea,.cyextv-nc-clear):focus-visible{outline:2px solid currentColor;outline-offset:1px}
[${ATTR}] .cyextv-nc-clear{min-height:24px;padding:2px 6px;border:1px solid ${BORDER};border-radius:var(--cx-r-c);background:transparent;color:inherit;font:inherit;cursor:pointer}
`;

/** Saves what was typed into a section and not saved yet, before it is taken off the card. */
const unsaved = new WeakMap<Element, () => void>();

export function buildNotes(doc: Document, platform: NotePlatform, login: string, store: NotesStore): HTMLElement {
  const entry = store.get(platform, login) ?? { nick: '', note: '' };
  const wrap = doc.createElement('details');
  wrap.setAttribute(ATTR, `${platform}:${login}`);
  const head = doc.createElement('summary');
  head.className = 'cyextv-nc-head';
  head.textContent = 'Nickname and notes';
  head.addEventListener('click', () => {
    if (!wrap.open) doc.defaultView?.requestAnimationFrame(() => {
      if (wrap.isConnected && wrap.open) nick.focus({ preventScroll: true });
    });
  });

  const field = <T extends HTMLInputElement | HTMLTextAreaElement>(label: string, control: T) => {
    const l = doc.createElement('label');
    const text = doc.createElement('span');
    text.className = 'cyextv-nc-label';
    text.textContent = label;
    l.append(text, control);
    return l;
  };
  const fieldFor = (label: string, control: HTMLElement) => {
    const l = doc.createElement('div');
    l.className = 'cyextv-nc-row';
    const text = doc.createElement('span');
    text.className = 'cyextv-nc-label';
    text.textContent = label;
    l.append(text, control);
    return l;
  };
  const nick = doc.createElement('input');
  nick.type = 'text';
  nick.maxLength = NICK_MAX;
  nick.value = entry.nick;
  nick.placeholder = 'Shown instead of their name';
  const note = doc.createElement('textarea');
  note.maxLength = NOTE_MAX;
  note.value = entry.note;
  note.placeholder = 'Only you see this';
  // Your own colour for their name (cyex deck's per-user colour); the clear button takes it off.
  const color = doc.createElement('input');
  color.type = 'color';
  color.value = entry.color || '#a970ff';
  color.setAttribute('aria-label', 'Name color');
  color.dataset.set = entry.color ? '1' : '';
  const clear = doc.createElement('button');
  clear.type = 'button';
  clear.className = 'cyextv-nc-clear';
  clear.textContent = 'Default';
  clear.hidden = !entry.color;
  const colorValue = () => (color.dataset.set ? color.value : '');
  /** Text typed since the last save. */
  let typed = false;
  const save = () => {
    typed = false;
    void orToast(doc, store.set(platform, login, { nick: nick.value, note: note.value, color: colorValue() }));
  };
  // The site's own keys (chat shortcuts) stay out of the fields, except Esc, which closes the
  // card as it does anywhere else on it. Saved first: a card that goes away may never fire `change`.
  const keys = (e: KeyboardEvent) => {
    // Esc while an input method is composing only drops the composition.
    if (e.key !== 'Escape' || e.isComposing) e.stopPropagation();
    else if (typed) save();
  };
  nick.addEventListener('change', save);
  note.addEventListener('change', save);
  color.addEventListener('change', () => {
    color.dataset.set = '1';
    clear.hidden = false;
    save();
  });
  clear.addEventListener('click', () => {
    color.dataset.set = '';
    clear.hidden = true;
    save();
  });
  for (const f of [nick, note] as HTMLElement[]) {
    f.addEventListener('input', () => { typed = true; });
    f.addEventListener('keydown', keys);
  }
  // Enter in the nickname saves.
  nick.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') nick.blur();
  });
  const hint = doc.createElement('div');
  hint.className = 'cyextv-nc-hint';
  hint.textContent = 'Kept on this device only.';
  const colorRow = doc.createElement('span');
  colorRow.className = 'cyextv-nc-color';
  colorRow.append(color, clear);
  const fields = doc.createElement('div');
  fields.className = 'cyextv-nc-fields';
  fields.append(field('Nickname', nick), field('Note', note), fieldFor('Name color', colorRow), hint);
  wrap.append(head, fields);
  unsaved.set(wrap, () => {
    if (typed) save();
  });
  return wrap;
}

export function usercardNotes(store: NotesStore = notes): Feature {
  let ctx: FeatureContext | null = null;
  let unwatch: (() => void) | null = null;
  let style: HTMLStyleElement | null = null;
  let frame = 0;

  function sync() {
    frame = 0;
    if (!ctx) return;
    const found = ctx.site.userCard(ctx.doc);
    if (!found) return;
    const existing = found.card.querySelector(`[${ATTR}]`);
    // A login that was only guessed could be anyone's: nothing is shown or saved under it.
    if (!found.guessed && existing?.getAttribute(ATTR) === `${ctx.site.platform}:${found.login}`) return;
    if (existing) unsaved.get(existing)?.();
    existing?.remove();
    if (found.guessed) return;
    // Above the messages section when there is one (that one is redrawn at the end).
    const el = buildNotes(ctx.doc, ctx.site.platform, found.login, store);
    const messages = found.card.querySelector('[data-cyextv-usercard]');
    if (messages) messages.before(el);
    else cardBody(found.card).append(el);
    arrangeCard(found.card);
  }
  function schedule() {
    if (frame || !ctx) return;
    const win = ctx.doc.defaultView;
    if (win) frame = win.requestAnimationFrame(sync);
    else sync();
  }

  return {
    id: 'usercardNotes',
    enabled: (s) => s.chat.usercardNotes,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-usercardNotes';
      style.textContent = CSS;
      c.doc.head.append(style);
      unwatch = watchCard(c, (records, list) => {
        for (const r of records) {
          if (list && list.contains(r.target)) continue;
          // Taken out too: a card that loses its name link is only guessed from then on.
          for (const n of [...r.addedNodes, ...r.removedNodes]) if (n instanceof Element && !n.hasAttribute(ATTR)) return schedule();
        }
      });
      schedule();
    },
    stop() {
      unwatch?.();
      unwatch = null;
      if (frame) ctx?.doc.defaultView?.cancelAnimationFrame(frame);
      frame = 0;
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((n) => n.remove());
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
