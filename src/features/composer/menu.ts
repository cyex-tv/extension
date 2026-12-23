// The emote menu: a button by the message box and a panel with a search box, a tab for the
// site's own emotes (Twitch: the ones you can use in this channel; Kick: the channel's and
// Kick's, see src/site-emotes.ts), a tab per provider, favourites and the most used emotes.
// With the site's emotes in it, the site's own emote button can be hidden.
import { slimScroll } from '../../ui/scrollbar';
import { iconButtonCss } from '../../ui/site-tokens';
import type { Emote, EmoteImage, ProviderId } from '../../providers/types';
import { cdnUrl } from '../../providers/cdn';
import { PROVIDER_LABEL } from '../../popup/model';
import type { Feature, FeatureContext } from '../types';
import { firstOf } from '../../sites/index';
import { type Saved, insertAtCaret, restoreCaret, saveCaret } from './editor';
import { search } from './rank';
import { type SiteEmoteSet, visibleSets, askSiteEmotes, fetchKickEmotes, kickEmoteUrl, siteEmoteUrl } from '../../site-emotes';
import { askEmote } from './insert-event';
import { svg } from '../moderation/style';
import { type Store, emoteKey, storeFor } from './store';

export const MENU_EVENT = 'cyextv:emote-menu';
const FAV_TAB = 'fav';
/** How often the site is asked again while the answer hasn't come, and how long one is kept. */
const SITE_RETRY_MS = 4000;
const SITE_TRIES = 8;
const SITE_FRESH_MS = 5 * 60_000;
/** On the page while the site's emotes are in our menu (and its own button may go). */
const SITE_ATTR = 'cyextvSiteEmotes';
/** On the site's own emote button, so the rule below finds it. */
const PICKER_ATTR = 'data-cyextv-site-picker';
const SITE_LABEL = { twitch: 'Twitch', kick: 'Kick' } as const;
const SHORT_LABEL: Record<ProviderId, string> = { cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };

/** One pick in the menu: a provider's emote, or one of the site's own (`site` is its id). */
type Item = { key: string; name: string; emote?: Emote; site?: string };
const MOST_USED = 30;
const MAX_RESULTS = 120;
const CHECK_MS = 1000;

const CSS = `
${iconButtonCss('.cyextv-em-btn')}
.cyextv-em{position:fixed;z-index:2147483000;display:flex;flex-direction:column;background:var(--cx-surface);color:var(--cx-text);border:1px solid var(--cx-border);border-radius:var(--cx-r-s);box-shadow:var(--cx-lift);font:13px/1.4 Inter,system-ui,sans-serif;overflow:hidden}
.cyextv-em *{box-sizing:border-box}
.cyextv-em-search{margin:8px 8px 0;height:30px;padding:0 8px;background:var(--cx-raised);color:var(--cx-text);border:1px solid var(--cx-field);border-radius:var(--cx-r-c);font:inherit;outline:none}
.cyextv-em-search::placeholder{color:var(--cx-dim)}
.cyextv-em-search:focus{border-color:var(--cx-text)}
.cyextv-em-tabs{display:flex;flex-wrap:nowrap;gap:2px;padding:6px 8px;border-bottom:1px solid var(--cx-border);flex:none;overflow-x:auto}${slimScroll('.cyextv-em-tabs')}
.cyextv-em-tab{all:unset;box-sizing:border-box;flex:1 0 auto;text-align:center;padding:6px 4px;color:var(--cx-muted);cursor:pointer;border-radius:var(--cx-r-c);white-space:nowrap;font:inherit}
.cyextv-em-tab:first-child{flex:0 0 30px}
.cyextv-em-tab:hover{color:var(--cx-text);background:var(--cx-over)}
.cyextv-em-tab[aria-selected="true"]{color:var(--cx-text);background:var(--cx-pick)}
.cyextv-em-tab:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-em-tab:active,.cyextv-em-cell:active{opacity:.6}
.cyextv-em-body{flex:1;overflow-y:auto;padding:4px 8px 8px;min-height:0}${slimScroll('.cyextv-em-body')}
.cyextv-em-title{margin:10px 0 4px;color:var(--cx-dim);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.cyextv-em-grid{display:flex;flex-wrap:wrap;gap:2px}
.cyextv-em-cell{all:unset;box-sizing:border-box;position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:var(--cx-r-c);cursor:pointer}
.cyextv-em-cell:hover{background:var(--cx-over)}
.cyextv-em-cell:focus-visible{outline:2px solid currentColor;outline-offset:-2px;background:var(--cx-over)}
.cyextv-em-cell img{max-width:32px;max-height:32px;object-fit:contain}
.cyextv-em-fav::after{content:"\\2605";position:absolute;top:-1px;right:1px;font-size:10px;color:var(--cx-text)}
.cyextv-em-empty{padding:16px 4px;color:var(--cx-dim)}
html[data-cyextv-site-emotes] [data-cyextv-site-picker]{display:none!important}
`;

/** A smiling face: the circle, the mouth and the eyes as one path. */
const ICON = 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0zM8 14.2c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3M9 9.5v.5M15 9.5v.5';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function srcset(images: EmoteImage[]): string {
  const one = images[0]!;
  return images.filter((i) => cdnUrl(i.url)).map((i) => `${i.url} ${i.scale === 1 ? 1 : Math.round((i.width / one.width) * 10) / 10}x`).join(', ');
}

export function emoteMenu(): Feature {
  let ctx: FeatureContext | null = null;
  let store: Store;
  let style: HTMLStyleElement | null = null;
  let button: HTMLButtonElement | null = null;
  let alignedInput: HTMLElement | null = null;
  let alignment: ResizeObserver | null = null;
  let offset = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let panel: HTMLElement | null = null;
  let searchBox: HTMLInputElement;
  let tabsBar: HTMLElement;
  let body: HTMLElement;
  let tab = FAV_TAB;
  /** What had focus when the menu opened: closing it with a key goes back there. */
  let from: HTMLElement | null = null;
  let saved: Saved = null;
  let channelId: string | null = null;
  let siteSets: SiteEmoteSet[] = [];
  let siteFor: string | null = null;
  let siteAt = 0;
  let siteTries = 0;
  let siteNext = 0;
  let asking = false;

  const field = () => ctx!.site.chatInput(ctx!.doc);

  /** Keeps the button right before the site's slot, putting it back when the site re-renders. */
  function ensureButton() {
    placeButton();
    markPicker();
    if (!ctx || !button?.isConnected || typeof ResizeObserver === 'undefined') return;
    const input = field();
    if (input === alignedInput && alignment) return;
    alignment?.disconnect();
    alignment = null;
    alignedInput = input;
    if (!input) {
      button.style.translate = '';
      offset = 0;
      return;
    }
    // Some layouts (Twitch's, Kick's composer) offset the entire button strip. Correct a small
    // mismatch on single-line editors only, without polling layout on each tick.
    alignment = new ResizeObserver(() => {
      if (!button?.isConnected || input !== alignedInput) return;
      const box = input.getBoundingClientRect();
      const icon = button.getBoundingClientRect();
      const delta = Math.round(box.top + box.height / 2 - icon.top - icon.height / 2 + offset);
      const next = box.height > 0 && box.height <= 48 && Math.abs(delta) <= 10 ? delta : 0;
      if (next === offset) return;
      offset = next;
      button.style.translate = offset ? `0 ${offset}px` : '';
    });
    alignment.observe(input);
    alignment.observe(button);
    if (button.parentElement) alignment.observe(button.parentElement);
  }

  /** Kick's own emote button, looked for only around the message box (our button goes before it). */
  function kickPicker(): Element | null {
    if (ctx?.site.platform !== 'kick') return null;
    let scope = field()?.parentElement;
    for (let i = 0; scope && i < 4 && scope !== ctx.doc.body; i++, scope = scope.parentElement) {
      const found = firstOf(scope, ctx.site.hide.emoteButton ?? []);
      if (found) return found;
    }
    return null;
  }

  /** `el` without the wrappers that hold nothing else, so our button sits beside it, not inside. */
  function outer(el: Element): Element {
    const input = field();
    let item = el;
    for (let p = item.parentElement; p && !(input && p.contains(input)); p = item.parentElement) {
      if ([...p.children].some((c) => c !== item && !c.hasAttribute('data-cyextv'))) break;
      item = p;
    }
    return item;
  }

  function placeButton() {
    if (!ctx) return;
    const id = ctx.channel()?.id ?? null;
    if (panel && id !== channelId) close();
    channelId = id;
    loadSite();
    const picker = kickPicker();
    const slot = picker ? outer(picker) : ctx.site.inputButtonSlot(ctx.doc);
    if (!slot?.parentNode) return;
    // Kick's slot is "the element after the input", which becomes our own button once placed.
    if (slot === button || (button && button.nextElementSibling === slot && button.isConnected)) return;
    if (!button) {
      button = el(ctx.doc, 'button', 'cyextv-em-btn');
      button.type = 'button';
      button.title = 'Emotes (Alt+E)';
      button.setAttribute('aria-label', 'Emotes');
      button.setAttribute('data-cyextv', '');
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.append(svg(ctx.doc, ICON));
      // Keep the message box focused and its caret where it was.
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => toggle());
    }
    slot.parentNode.insertBefore(button, slot);
    alignedInput = null;
  }

  /** The site's own emote button: Twitch names it; Kick's is a known one, else the one after ours (never Send). */
  function markPicker() {
    if (!ctx) return;
    const next = button?.isConnected ? button.nextElementSibling : null;
    const own = ctx.site.platform === 'twitch'
      ? ctx.doc.querySelector('[data-a-target="emote-picker-button"]')
      : (kickPicker() ?? (next && next !== ctx.site.sendButton(ctx.doc) ? next : null));
    if (own && own.tagName === 'BUTTON' && !own.hasAttribute(PICKER_ATTR)) own.setAttribute(PICKER_ATTR, '');
  }

  const emotes = () => ctx!.index.all();

  function markSite() {
    if (!ctx) return;
    const root = ctx.doc.documentElement;
    if (siteSets.length && ctx.settings.chat.emoteMenuOnly) root.dataset[SITE_ATTR] = '';
    else delete root.dataset[SITE_ATTR];
  }

  /** Asks for the site's emotes of this channel: again while none came, and when they are old. */
  function loadSite(force = false) {
    if (!ctx || asking) return;
    const login = ctx.channel()?.login ?? '';
    const id = channelId;
    if (id !== siteFor) {
      siteFor = id;
      visibleSets.delete(ctx.doc);
      siteSets = [];
      siteAt = siteTries = siteNext = 0;
      markSite();
    }
    if (!id) return;
    const now = Date.now();
    if (siteAt ? !(force && now - siteAt > SITE_FRESH_MS) : siteTries >= SITE_TRIES || now < siteNext) return;
    asking = true;
    siteTries++;
    siteNext = now + SITE_RETRY_MS;
    void (ctx.site.platform === 'twitch' ? askSiteEmotes(ctx.doc, id) : fetchKickEmotes(login, ctx.doc.defaultView?.fetch?.bind(ctx.doc.defaultView))).then((sets) => {
      asking = false;
      if (!ctx || siteFor !== id || !sets?.length) return;
      siteSets = sets;
      visibleSets.set(ctx.doc,sets);
      siteAt = Date.now();
      markSite();
      render();
    });
  }

  const siteTab = () => ctx!.site.platform;
  const siteItem = (e: { id: string; name: string }): Item => ({ key: `${siteTab()}:${e.id}`, name: e.name, site: e.id });
  const item = (e: Emote): Item => ({ key: emoteKey(e), name: e.name, emote: e });
  const siteItems = () => siteSets.flatMap((s) => s.emotes.map(siteItem));
  /** Everything the menu offers: the providers' emotes, then the site's own. */
  const items = () => [...emotes().map(item), ...siteItems()];

  function providers(): ProviderId[] {
    const have = new Set(emotes().map((e) => e.provider));
    return ctx!.settings.order.filter((p) => have.has(p));
  }

  function cell(it: Item): HTMLButtonElement {
    const b = el(ctx!.doc, 'button', 'cyextv-em-cell');
    b.type = 'button';
    b.tabIndex = -1;
    b.title = it.name;
    b.dataset.key = it.key;
    if (store.isFavorite(it.key)) b.classList.add('cyextv-em-fav');
    const img = ctx!.doc.createElement('img');
    const e = it.emote;
    if (e) {
      const still = e.animated && ctx!.settings.animations !== 'on' && e.stills?.length ? e.stills : null;
      const shown = still ?? e.images;
      img.src = cdnUrl(shown[0]!.url);
      img.srcset = srcset(shown);
    } else if (it.site && siteTab() === 'kick') {
      img.src = kickEmoteUrl(it.site);
    } else if (it.site) {
      const still = ctx!.settings.animations !== 'on';
      img.src = siteEmoteUrl(it.site, 1, still);
      img.srcset = `${img.src} 1x, ${siteEmoteUrl(it.site, 2, still)} 2x`;
    }
    img.alt = it.name;
    img.loading = 'lazy';
    img.decoding = 'async';
    b.append(img);
    return b;
  }

  function section(title: string, list: Item[]) {
    if (list.length === 0) return;
    body.append(el(ctx!.doc, 'div', 'cyextv-em-title', title));
    const grid = el(ctx!.doc, 'div', 'cyextv-em-grid');
    for (const e of list) grid.append(cell(e));
    body.append(grid);
  }

  const byKey = () => new Map(items().map((i) => [i.key, i]));

  function render() {
    if (!panel || !ctx) return;
    const doc = ctx.doc;
    const top = body.scrollTop;
    // Focus on a tab or an emote outlives the redraw.
    const active = panel.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    const onTab = !!active?.dataset.tab;
    const onKey = active?.dataset.key;
    body.replaceChildren();
    const all = items();
    const SITE_TAB: string = siteTab();
    const shown: string[] = [...(siteSets.length ? [SITE_TAB] : []), ...providers()];
    if (tab !== FAV_TAB && !shown.includes(tab)) tab = FAV_TAB;
    // Nothing of your own yet and no tab ever picked: start with emotes, not with an empty page.
    if (tab === FAV_TAB && !store.tab && shown[0] && !store.favorites.length && !Object.keys(store.usage).length) tab = shown[0];

    tabsBar.replaceChildren();
    for (const id of [FAV_TAB, ...shown]) {
      const label = id === FAV_TAB ? 'Favorites' : id === SITE_TAB ? SITE_LABEL[siteTab()] : PROVIDER_LABEL[id as ProviderId];
      const t = el(doc, 'button', 'cyextv-em-tab', id === FAV_TAB ? '★' : id === SITE_TAB ? label : SHORT_LABEL[id as ProviderId]);
      t.title = label;
      t.setAttribute('aria-label', label);
      t.type = 'button';
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(id === tab));
      t.tabIndex = id === tab ? 0 : -1;
      t.dataset.tab = id;
      tabsBar.append(t);
    }

    const q = searchBox.value.trim();
    const keys = new Map(all.map((i) => [i.key, i]));
    const favs = store.favorites.flatMap((k) => keys.get(k) ?? []);
    if (q) {
      const found = search(q, all, (i) => store.count(i.key), MAX_RESULTS);
      if (found.length) section('Results', found);
      else body.append(el(doc, 'div', 'cyextv-em-empty', 'No emote matches.'));
    } else if (tab === FAV_TAB) {
      const used = Object.entries(store.usage)
        .sort((a, b) => b[1] - a[1])
        .flatMap(([k]) => keys.get(k) ?? [])
        .slice(0, MOST_USED);
      section('Favorites', favs);
      section('Most used', used);
      if (favs.length + used.length === 0) body.append(el(doc, 'div', 'cyextv-em-empty', 'Right-click an emote to favorite it. The ones you use most show up here.'));
    } else if (tab === SITE_TAB) {
      section('Favorites', favs.filter((i) => i.site));
      // This channel's own first, then the other channels you can use emotes of, then the site's.
      const owned = new Map<string, { name: string; list: Item[] }>();
      const titled = new Map<string, Item[]>();
      for (const s of siteSets) {
        if (!s.owner) titled.set(s.title ?? 'Global', [...(titled.get(s.title ?? 'Global') ?? []), ...s.emotes.map(siteItem)]);
        else {
          const g = owned.get(s.owner.id) ?? { name: s.owner.name, list: [] };
          g.list.push(...s.emotes.map(siteItem));
          owned.set(s.owner.id, g);
        }
      }
      const here = channelId ? owned.get(channelId) : undefined;
      if (here) section(here.name, here.list);
      for (const g of [...owned.values()].filter((g) => g !== here).sort((a, b) => a.name.localeCompare(b.name))) section(g.name, g.list);
      for (const [title, list] of titled) section(title, list);
    } else {
      const mine = all.filter((i) => i.emote?.provider === tab);
      section('Favorites', favs.filter((i) => i.emote?.provider === tab));
      section('Channel', mine.filter((i) => ctx!.index.isChannel(i.emote!)));
      section('Global', mine.filter((i) => !ctx!.index.isChannel(i.emote!)));
    }
    body.scrollTop = top;
    if (onTab) selectedTab()?.focus();
    else if (onKey) (cells().find((c) => c.dataset.key === onKey) ?? searchBox).focus({ preventScroll: true });
  }

  const selectedTab = () => tabsBar.querySelector<HTMLElement>('[aria-selected="true"]');

  function show(id: string) {
    tab = id;
    store.setTab(tab);
    render();
  }

  const cells = () => [...body.querySelectorAll<HTMLElement>('.cyextv-em-cell')];

  function pick(e: Item, keepOpen: boolean) {
    const f = field();
    if (!f || !ctx) return;
    restoreCaret(ctx.doc, f, saved);
    // One of Kick's own goes in as an emote; its code as text is the way out when the editor won't take it.
    if (!(e.site && siteTab() === 'kick')) insertAtCaret(ctx.doc, f, `${e.name} `);
    else if (!askEmote(ctx.doc, f, e.site, e.name)) insertAtCaret(ctx.doc, f, `[emote:${e.site}:${e.name}] `);
    store.bump(e.key);
    if (keepOpen) saved = saveCaret(ctx.doc, f);
    else close(false);
  }

  const emoteOf = (c: Element | null) => (c instanceof HTMLElement && c.dataset.key ? byKey().get(c.dataset.key) : undefined);

  /** The cell one row up or down, nearest across; falls back to a fixed step without layout. */
  function vertical(from: HTMLElement, list: HTMLElement[], dir: 1 | -1): HTMLElement | undefined {
    const r = from.getBoundingClientRect();
    if (r.width === 0) return list[list.indexOf(from) + dir * 8];
    let best: HTMLElement | undefined;
    let score = Infinity;
    for (const c of list) {
      const cr = c.getBoundingClientRect();
      const dy = (cr.top - r.top) * dir;
      if (dy < 4) continue;
      const s = dy * 1000 + Math.abs(cr.left - r.left);
      if (s < score) {
        score = s;
        best = c;
      }
    }
    return best;
  }

  function onPanelKey(e: KeyboardEvent) {
    // The site has its own shortcuts; keys typed here are ours. Alt+E goes on to the shortcut that toggles the menu.
    if (e.altKey && e.code === 'KeyE') return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    const t = e.target as HTMLElement;
    const list = cells();
    if (e.key === 'Tab') {
      // Three stops, round and round: the search box, the tab picked, the emotes.
      const cell = t.classList?.contains('cyextv-em-cell') ? t : list[0];
      const stops = [searchBox, selectedTab(), cell].filter((s): s is HTMLElement => !!s);
      const next = stops[(stops.indexOf(t) + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
      e.preventDefault();
      next?.focus();
      return;
    }
    if (t.dataset?.tab) {
      const tabs = [...tabsBar.querySelectorAll<HTMLElement>('.cyextv-em-tab')];
      const i = tabs.indexOf(t);
      const n = tabs.length;
      const to = { ArrowRight: tabs[(i + 1) % n], ArrowLeft: tabs[(i - 1 + n) % n], Home: tabs[0], End: tabs[n - 1] }[e.key];
      if (to?.dataset.tab) {
        e.preventDefault();
        show(to.dataset.tab);
        selectedTab()?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        (e.key === 'ArrowUp' ? searchBox : list[0])?.focus();
      }
      return;
    }
    if (t === searchBox) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = emoteOf(list[0] ?? null);
        if (first && searchBox.value.trim()) pick(first, e.shiftKey);
      } else if (e.key === 'ArrowDown' && list[0]) {
        e.preventDefault();
        list[0].focus();
      }
      return;
    }
    if (!t.classList?.contains('cyextv-em-cell')) return;
    const i = list.indexOf(t);
    let to: HTMLElement | undefined;
    if (e.key === 'ArrowRight') to = list[i + 1];
    else if (e.key === 'ArrowLeft') to = list[i - 1];
    else if (e.key === 'ArrowDown') to = vertical(t, list, 1);
    else if (e.key === 'ArrowUp') to = vertical(t, list, -1) ?? searchBox;
    else return;
    e.preventDefault();
    to?.focus();
    to?.scrollIntoView?.({ block: 'nearest' });
  }

  function onPanelClick(e: MouseEvent) {
    const target = e.target as Element;
    const t = target.closest<HTMLElement>('.cyextv-em-tab');
    if (t?.dataset.tab) {
      show(t.dataset.tab);
      return;
    }
    const em = emoteOf(target.closest('.cyextv-em-cell'));
    if (em) pick(em, e.shiftKey);
  }

  function onPanelContext(e: MouseEvent) {
    const cellEl = (e.target as Element).closest<HTMLElement>('.cyextv-em-cell');
    if (!cellEl?.dataset.key) return;
    e.preventDefault();
    store.toggleFavorite(cellEl.dataset.key);
    render();
  }

  const onOutside = (e: Event) => {
    const t = e.target as Node;
    if (panel && !panel.contains(t) && !button?.contains(t)) close(false);
  };

  const onDocKey = (e: KeyboardEvent) => {
    // Escape while focus is still in the message box.
    if (panel && e.key === 'Escape' && !panel.contains(e.target as Node)) close();
  };

  function open() {
    if (!ctx || panel) return;
    const f = field();
    const doc = ctx.doc;
    const win = doc.defaultView!;
    from = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
    saved = f ? saveCaret(doc, f) : null;
    panel = el(doc, 'div', 'cyextv-em');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Emotes');
    panel.dataset.site = siteTab();
    searchBox = el(doc, 'input', 'cyextv-em-search');
    searchBox.type = 'text';
    searchBox.placeholder = 'Find an emote';
    searchBox.setAttribute('aria-label', 'Find an emote');
    searchBox.autocomplete = 'off';
    searchBox.spellcheck = false;
    searchBox.addEventListener('input', render);
    tabsBar = el(doc, 'div', 'cyextv-em-tabs');
    tabsBar.setAttribute('role', 'tablist');
    tabsBar.setAttribute('aria-label', 'Emotes from');
    body = el(doc, 'div', 'cyextv-em-body');
    panel.append(searchBox, tabsBar, body);
    panel.addEventListener('keydown', onPanelKey);
    panel.addEventListener('keyup', (e) => e.stopPropagation());
    panel.addEventListener('keypress', (e) => e.stopPropagation());
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('contextmenu', onPanelContext);
    // Emote cells and tabs must not pull focus (and the caret) from the message box.
    panel.addEventListener('mousedown', (e) => {
      if (e.target !== searchBox) e.preventDefault();
    });
    tab = store.tab ?? FAV_TAB;
    doc.body.append(panel);

    loadSite(true);
    const w = Math.min(340, win.innerWidth - 16);
    const h = Math.min(400, win.innerHeight - 16);
    const anchor = (button?.isConnected ? button : f)?.getBoundingClientRect();
    const left = anchor ? anchor.right - w : win.innerWidth - w - 8;
    const above = anchor ? anchor.top - h - 6 : win.innerHeight - h - 8;
    panel.style.width = `${w}px`;
    panel.style.height = `${h}px`;
    panel.style.left = `${Math.max(8, Math.min(left, win.innerWidth - w - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(above, win.innerHeight - h - 8))}px`;
    button?.setAttribute('aria-expanded', 'true');
    doc.addEventListener('mousedown', onOutside, true);
    doc.addEventListener('keydown', onDocKey, true);
    render();
    // What was saved last time arrives a moment after the first draw.
    void store.ready.then(() => {
      if (!panel) return;
      if (searchBox.value === '') tab = store.tab ?? tab;
      render();
    });
    searchBox.focus();
  }

  /** Closes the panel; focus goes back to where it was (in the message box: at the same caret) unless `refocus` is false. */
  function close(refocus = true) {
    if (!panel || !ctx) return;
    const doc = ctx.doc;
    doc.removeEventListener('mousedown', onOutside, true);
    doc.removeEventListener('keydown', onDocKey, true);
    panel.remove();
    panel = null;
    button?.setAttribute('aria-expanded', 'false');
    const f = field();
    const back = from;
    from = null;
    if (!refocus) return;
    if (back?.isConnected && !f?.contains(back)) back.focus({ preventScroll: true });
    else if (f && back) restoreCaret(doc, f, saved);
  }

  function toggle(want?: boolean) {
    if (panel && want !== true) close();
    else if (!panel && want !== false) open();
  }

  const onEvent = (e: Event) => toggle((e as CustomEvent<{ open?: boolean } | null>).detail?.open);

  return {
    id: 'emoteMenu',
    providedBy: ['7tv', 'bttv', 'ffz'],
    enabled: (s) => s.chat.emoteMenu,
    start(c) {
      ctx = c;
      store = storeFor(c.local);
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteMenu';
      style.textContent = CSS;
      c.doc.head.append(style);
      channelId = c.channel()?.id ?? null;
      c.doc.documentElement.dataset.cyextvEmoteMenu = '';
      ensureButton();
      timer = setInterval(ensureButton, CHECK_MS);
      c.doc.addEventListener(MENU_EVENT, onEvent);
    },
    stop() {
      if (!ctx) return;
      ctx.doc.removeEventListener(MENU_EVENT, onEvent);
      delete ctx.doc.documentElement.dataset.cyextvEmoteMenu;
      delete ctx.doc.documentElement.dataset[SITE_ATTR];
      for (const el of ctx.doc.querySelectorAll(`[${PICKER_ATTR}]`)) el.removeAttribute(PICKER_ATTR);
      visibleSets.delete(ctx.doc);
      siteSets = [];
      siteFor = null;
      siteAt = siteTries = siteNext = 0;
      asking = false;
      if (timer) clearInterval(timer);
      timer = null;
      close(false);
      alignment?.disconnect();
      alignment = null;
      alignedInput = null;
      offset = 0;
      button?.remove();
      button = null;
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
