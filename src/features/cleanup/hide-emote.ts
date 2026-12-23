// Hide an emote: right-click one of our emotes in chat and pick "Hide this emote". The list is
// kept on this device (storage.local), managed on the settings page (Emotes and badges), and
// applied with CSS keyed by the emote's provider and ID, so it works at once on every message on
// screen and nothing is rewritten. A hidden emote shows as its name or as nothing (a setting).
// Shift or Ctrl with the right button keeps the browser's own menu.
import { EMOTE_CDN_HOSTS, cdnUrl } from '../../providers/cdn';
import { EMOTE_CLASS } from '../../chat/render';
import { DEFAULT_ORDER } from '../../providers';
import type { ProviderId } from '../../providers/types';
import { siteLook } from '../../ui/site-tokens';
import type { Feature, FeatureContext } from '../types';
import { ALIAS_LENGTH, localLists } from '../composer/lists';
import { setAlias } from '../emotes/aliases';
import { Stored, listChange } from '../stored';
import { siteToast } from '../../ui/site-toast';

export const HIDDEN_EMOTES_KEY = 'hiddenEmotes';
export const HIDDEN_EMOTES_MAX = 200;

export type HiddenEmote = { provider: ProviderId; id: string; name: string; /** Its smallest picture, for the settings list. */ url: string };

const ID = /^[\w-]{1,64}$/;

export { EMOTE_CDN_HOSTS, cdnUrl };
export const emoteKey = (e: Pick<HiddenEmote, 'provider' | 'id'>) => `${e.provider}:${e.id}`;

/** Stored entries, checked: known providers, plain IDs, pictures only from the providers' CDNs, capped, no duplicates. */
export function readHidden(stored: unknown): HiddenEmote[] {
  if (!Array.isArray(stored)) return [];
  const seen = new Set<string>();
  const out: HiddenEmote[] = [];
  for (const v of stored) {
    if (out.length >= HIDDEN_EMOTES_MAX) break;
    if (typeof v !== 'object' || v === null) continue;
    const o = v as Record<string, unknown>;
    const provider = DEFAULT_ORDER.find((p) => p === o.provider);
    if (!provider || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.name !== 'string' || !o.name.trim()) continue;
    const url = cdnUrl(o.url);
    const entry = { provider, id: o.id, name: o.name.trim().slice(0, 60), url };
    if (seen.has(emoteKey(entry))) continue;
    seen.add(emoteKey(entry));
    out.push(entry);
  }
  return out;
}

/** The hidden emotes for this content script or page: loaded once, saved on change, listeners told. */
export class HiddenEmotesStore {
  private stored = new Stored<HiddenEmote[]>(HIDDEN_EMOTES_KEY, readHidden);

  load(local: ExtStorageArea | null): Promise<void> {
    return this.stored.load(local);
  }

  /** Takes a new stored value (another tab or the settings page changed it). */
  replace(stored: unknown): void {
    this.stored.replace(stored);
  }

  list(): HiddenEmote[] {
    return [...this.stored.value];
  }

  has(e: Pick<HiddenEmote, 'provider' | 'id'>): boolean {
    return this.stored.value.some((x) => emoteKey(x) === emoteKey(e));
  }

  /** Hides or shows one emote; rejects when it couldn't be saved (and was taken back). */
  async add(e: HiddenEmote): Promise<void> {
    if (!this.has(e)) await this.change((list) => [...list, e]);
  }

  remove(e: Pick<HiddenEmote, 'provider' | 'id'>): Promise<void> {
    return this.change((list) => list.filter((x) => emoteKey(x) !== emoteKey(e)));
  }

  private async change(fn: (list: HiddenEmote[]) => HiddenEmote[]) {
    if (!(await this.stored.update(fn))) throw new Error('hidden emotes not saved');
  }

  /** Saves the list as edited here; what another tab changed meanwhile stays. False when it couldn't be saved. */
  set(items: HiddenEmote[]): Promise<boolean> {
    return this.stored.update(listChange(this.stored.value, readHidden(items)));
  }

  /** Replaces the whole list, whatever is stored (an imported backup). */
  setAll(items: HiddenEmote[]): Promise<boolean> {
    return this.stored.update(() => items);
  }

  subscribe(fn: () => void): () => void {
    return this.stored.subscribe(fn);
  }
}

/** The one store the content script shares. */
export const hiddenEmotes = new HiddenEmotesStore();

/** The rules that hide the emotes in `list`: as their name (`text`) or not at all (`none`). */
export function hiddenEmoteCss(list: readonly HiddenEmote[], style: 'text' | 'none'): string {
  return list
    .map((e) => {
      const sel = `[data-provider="${e.provider}"][data-id="${e.id}"]`;
      const overlay = `img.cyextv-over${sel}{display:none!important}`;
      if (style === 'none') return `.${EMOTE_CLASS}${sel}{display:none!important}${overlay}`;
      return `.${EMOTE_CLASS}${sel}{display:inline!important;margin:0!important;line-height:inherit!important}.${EMOTE_CLASS}${sel}>img{display:none!important}.${EMOTE_CLASS}${sel}::after{content:attr(data-text)}${overlay}`;
    })
    .join('\n');
}

const HOST_ID = 'cyextv-emote-menu';
const MENU_CSS = `
:host { all: initial; position: fixed; z-index: 2147483000; }
:host { --surface:var(--cx-surface); --hover:var(--cx-over); --border:var(--cx-border); --text:var(--cx-text); --dim:var(--cx-dim); --font:Inter,system-ui,sans-serif; }
* { box-sizing: border-box; }
.menu { min-width: 190px; max-width: 260px; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: var(--cx-r-s); box-shadow: var(--cx-lift); font: 13px/1.4 var(--font); overflow: hidden; padding-bottom: 4px; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--border); }
.head img { height: 28px; width: auto; max-width: 56px; object-fit: contain; }
.who { display: grid; min-width: 0; }
.who b { font-weight: 600; overflow-wrap: anywhere; }
.who span { color: var(--dim); font-size: .75rem; }
button { display: block; width: calc(100% - 8px); height: 34px; margin: 4px 4px 0; padding: 0 6px; border: 0; border-radius: var(--cx-r-c); background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
button:hover { background: var(--hover); }
button:focus-visible { background: var(--hover); outline: 2px solid currentColor; outline-offset: -2px; }
button:active { opacity: .6; }
input { display: block; width: calc(100% - 16px); height: 30px; margin: 6px 8px 4px; padding: 0 8px; background: var(--hover); color: var(--text); border: 1px solid var(--cx-field); border-radius: var(--cx-r-c); font: inherit; outline: none; }
input:focus { border-color: var(--text); }
`;
const PROVIDER_NAME: Record<ProviderId, string> = { cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };

/** What a right-clicked emote element is, or null when it can't be told (no ID). */
export function emoteOf(wrap: HTMLElement): HiddenEmote | null {
  const provider = DEFAULT_ORDER.find((p) => p === wrap.dataset.provider);
  const id = wrap.dataset.id ?? '';
  const name = wrap.dataset.name ?? '';
  if (!provider || !ID.test(id) || !name) return null;
  const img = wrap.querySelector<HTMLImageElement>('img:not(.cyextv-over)');
  const src = img?.getAttribute('src') ?? '';
  return { provider, id, name, url: cdnUrl(src) };
}

export function hideEmotes(store: HiddenEmotesStore = hiddenEmotes): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let off: (() => void) | null = null;
  let menu: HTMLElement | null = null;
  let closeMenu: (() => void) | null = null;

  const draw = () => {
    if (style && ctx) style.textContent = hiddenEmoteCss(store.list(), ctx.settings.chat.hiddenEmoteStyle);
  };

  const onContext = (e: MouseEvent) => {
    if (!ctx || e.shiftKey || e.ctrlKey || e.metaKey) return;
    const target = e.target instanceof Element ? e.target : null;
    const wrap = target?.closest<HTMLElement>(`.${EMOTE_CLASS}`);
    // Only emotes in chat lines; the emote menu has its own right-click (favourites).
    if (!wrap || !wrap.closest(ctx.site.messageSelector)) return;
    const emote = emoteOf(wrap);
    if (!emote) return;
    e.preventDefault();
    e.stopPropagation();
    open(emote, e.clientX, e.clientY);
  };

  const open = (emote: HiddenEmote, x: number, y: number) => {
    if (!ctx) return;
    const doc = ctx.doc;
    closeMenu?.();
    const hidden = store.has(emote);
    const host = doc.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-cyextv', '');
    siteLook(doc, ctx.settings.theme);
    const root = host.attachShadow({ mode: 'open' });
    const css = doc.createElement('style');
    css.textContent = MENU_CSS;
    const panel = doc.createElement('div');
    panel.className = 'menu';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', emote.name);
    const head = doc.createElement('div');
    head.className = 'head';
    if (emote.url) {
      const img = doc.createElement('img');
      img.src = emote.url;
      img.alt = '';
      img.addEventListener('error', () => img.remove());
      head.append(img);
    }
    const who = doc.createElement('span');
    who.className = 'who';
    const name = doc.createElement('b');
    name.textContent = emote.name;
    const by = doc.createElement('span');
    by.textContent = PROVIDER_NAME[emote.provider];
    who.append(name, by);
    head.append(who);
    const item = doc.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.textContent = hidden ? 'Show this emote' : 'Hide this emote';
    panel.append(head, item);
    // Your own name for it (emote aliases): the item turns into a field; Enter saves, empty removes.
    if (ctx.settings.emoteFx.aliases) {
      const rename = doc.createElement('button');
      rename.type = 'button';
      rename.setAttribute('role', 'menuitem');
      const current = localLists.aliases.list().find((a) => a.provider === emote.provider && a.id === emote.id)?.alias ?? '';
      rename.textContent = current ? `Rename for me (now ${current})` : 'Rename for me';
      rename.addEventListener('click', () => {
        const field = doc.createElement('input');
        field.type = 'text';
        field.maxLength = ALIAS_LENGTH;
        field.value = current;
        field.placeholder = emote.name;
        field.setAttribute('aria-label', `Your name for ${emote.name}`);
        field.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          void setAlias(localLists, { provider: emote.provider, id: emote.id, name: emote.name }, field.value);
          done();
        });
        rename.replaceWith(field);
        field.focus();
      });
      panel.append(rename);
    }
    root.append(css, panel);
    (doc.body ?? doc.documentElement).append(host);
    menu = host;

    const view = doc.defaultView;
    const w = panel.offsetWidth || 200;
    const h = panel.offsetHeight || 80;
    const vw = view?.innerWidth ?? 1000;
    const vh = view?.innerHeight ?? 800;
    host.style.left = `${Math.max(4, Math.min(x, vw - w - 4))}px`;
    host.style.top = `${Math.max(4, Math.min(y, vh - h - 4))}px`;
    item.focus();

    const done = () => {
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener('keydown', key, true);
      doc.removeEventListener('wheel', done, true);
      view?.removeEventListener('blur', done);
      view?.removeEventListener('resize', done);
      host.remove();
      if (menu === host) menu = null;
      closeMenu = null;
    };
    const outside = (ev: Event) => {
      if (!ev.composedPath().includes(host)) done();
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        done();
      } else if (ev.key === 'Tab') done();
    };
    item.addEventListener('click', () => {
      void (hidden ? store.remove(emote) : store.add(emote)).catch(() => siteToast(doc, 'cyextv-hide-toast', 'Could not save emote preference', { ms: 3000 }));
      done();
    });
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', key, true);
    doc.addEventListener('wheel', done, true);
    view?.addEventListener('blur', done);
    view?.addEventListener('resize', done);
    closeMenu = done;
  };

  return {
    id: 'hideEmotes',
    enabled: (s) => s.chat.emoteHide,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-hideEmotes';
      (c.doc.head ?? c.doc.documentElement).append(style);
      draw();
      off = store.subscribe(draw);
      c.doc.addEventListener('contextmenu', onContext, true);
    },
    stop() {
      closeMenu?.();
      off?.();
      off = null;
      ctx?.doc.removeEventListener('contextmenu', onContext, true);
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
