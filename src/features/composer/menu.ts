// The emote menu: a button by the message box and a panel with a search box, a tab for the
// site's own emotes (Twitch: the ones you can use in this channel; Kick: the channel's and
// Kick's, see src/site-emotes.ts), a tab per provider, favourites and the most used emotes.
// With the site's emotes in it, the site's own emote button can be hidden.
import { slimScroll } from '../../ui/scrollbar';
import { iconButtonCss } from '../../ui/site-tokens';
import { PROVIDER_NAME, srcset } from '../../chat/render';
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
import { OPEN_PAGE_MESSAGE } from '../../menu/button';
import { SYNC_HINT_KEY, SYNC_MESSAGE, SYNC_PAGE, isView } from '../../options/sync-messages';

export const MENU_EVENT = 'cyextv:emote-menu';
const FAV_TAB = 'fav';
/** How often the site is asked again while the answer hasn't come, and how long one is kept. */
const SITE_RETRY_MS = 4000;
const SITE_TRIES = 8;
const SITE_FRESH_MS = 5 * 60_000;
/** This long after the first ask, someone who can chat gets the site's own button back when its emotes didn't come (ms). */
const SITE_LOST_MS = 10_000;
/** On the page while ours is the only emote button. */
const SITE_ATTR = 'cyextvSiteEmotes';
/** On the site's own emote button, so the rule below finds it. */
const PICKER_ATTR = 'data-cyextv-site-picker';
const SITE_LABEL = { twitch: 'Twitch', kick: 'Kick' } as const;

/** One pick in the menu: a provider's emote, or one of the site's own (`site` is its id). */
type Item = { key: string; name: string; emote?: Emote; site?: string };
/** The panel: as wide as the message box within these, and this high where there is room above it (px). */
const MIN_WIDTH = 280;
const MAX_WIDTH = 420;
const HEIGHT = 460;
/** Less room than this above the message box: the panel may lie over the box. */
const MIN_HEIGHT = 240;
/** The widest cell of the grid, in columns, and the height an emote is drawn at in the preview (px). */
const MAX_SPAN = 4;
const BIG = 56;
/** How long an emote must stay picked before its large picture is asked for (ms). */
const BIG_DELAY_MS = 80;
const HINT = 'Point at an emote to see it larger. Right-click to favorite it.';
const MOST_USED = 30;
const MAX_RESULTS = 120;
const CHECK_MS = 1000;
/** Emotes drawn at once (more than the panel shows), and how many follow per step after that. */
const FIRST_CELLS = 120;
const MORE_CELLS = 250;
/** A row of the grid and the gap between two (px); as in the CSS below. */
const ROW = 36;
const GAP = 2;

const CSS = `
${iconButtonCss('.cyextv-em-btn')}
.cyextv-em{position:fixed;z-index:2147483000;display:flex;flex-direction:column;background:var(--cx-surface);color:var(--cx-text);border:1px solid var(--cx-border);border-radius:var(--cx-r-s);box-shadow:var(--cx-lift);font:13px/1.4 Inter,system-ui,sans-serif;overflow:hidden}
.cyextv-em *{box-sizing:border-box}
.cyextv-em-search{margin:8px 8px 0;height:30px;padding:0 8px;background:var(--cx-raised);color:var(--cx-text);border:1px solid var(--cx-field);border-radius:var(--cx-r-c);font:inherit}
.cyextv-em-search::placeholder{color:var(--cx-dim)}
.cyextv-em-search:focus{border-color:currentColor;outline:2px solid currentColor;outline-offset:-1px}
.cyextv-em-tabs{display:flex;flex-wrap:nowrap;gap:2px;padding:6px 8px;border-bottom:1px solid var(--cx-border);flex:none;overflow-x:auto}${slimScroll('.cyextv-em-tabs')}
.cyextv-em-tab{all:unset;box-sizing:border-box;flex:1 0 auto;text-align:center;padding:6px 4px;color:var(--cx-muted);cursor:pointer;border-radius:var(--cx-r-c);white-space:nowrap;font:inherit}
.cyextv-em-tab:first-child{flex:0 0 30px}
.cyextv-em-tab:hover{color:var(--cx-text);background:var(--cx-over)}
.cyextv-em-tab[aria-selected="true"]{color:var(--cx-text);background:var(--cx-pick)}
.cyextv-em-tab:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-em-tab:active,.cyextv-em-cell:active{opacity:.6}
.cyextv-em-body{flex:1;overflow-y:auto;padding:4px 8px 8px;min-height:0}${slimScroll('.cyextv-em-body')}
.cyextv-em-title{margin:10px 0 4px;color:var(--cx-dim);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.cyextv-em-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:${GAP}px;align-content:start}
.cyextv-em-cell{all:unset;box-sizing:border-box;position:relative;min-width:0;height:${ROW}px;display:flex;align-items:center;justify-content:center;border-radius:var(--cx-r-c);cursor:pointer}
.cyextv-em-cell:hover{background:var(--cx-over)}
.cyextv-em-cell:focus-visible{outline:2px solid currentColor;outline-offset:-2px;background:var(--cx-over)}
.cyextv-em-cell img{max-width:calc(100% - 4px);max-height:32px;object-fit:contain}
/* Until the picture is there; not at all when it comes at once. */
.cyextv-em-cell[data-wait]::before{content:"";position:absolute;inset:2px;border-radius:var(--cx-r-c);background:var(--cx-raised);animation:cyextv-em-wait 1ms .12s backwards}
@keyframes cyextv-em-wait{from{opacity:0}}
.cyextv-em-fav::after{content:"\\2605";position:absolute;top:-1px;right:1px;font-size:10px;color:var(--cx-text)}
.cyextv-em-empty{padding:16px 4px;color:var(--cx-dim)}
.cyextv-em-sync{display:flex;align-items:center;gap:4px;margin-top:8px;color:var(--cx-muted);font-size:12px}
.cyextv-em-sync button{all:unset;box-sizing:border-box;padding:4px 6px;border-radius:var(--cx-r-c);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cyextv-em-sync button:first-child{min-width:0;text-decoration:underline;text-underline-offset:2px}
.cyextv-em-sync button:last-child{flex:none;margin-left:auto}
.cyextv-em-sync button:hover{color:var(--cx-text);background:var(--cx-over)}
.cyextv-em-sync button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-em-view{flex:none;display:flex;align-items:center;gap:10px;height:72px;padding:0 8px;border-top:1px solid var(--cx-border);overflow:hidden}
.cyextv-em[data-short] .cyextv-em-view{display:none}
.cyextv-em-big{flex:none;width:112px;height:${BIG}px}
.cyextv-em-big img{display:block;width:100%;height:100%;object-fit:contain;object-position:0 50%}
.cyextv-em-what{flex:1;min-width:0}
.cyextv-em-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cyextv-em-from{color:var(--cx-dim);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cyextv-em-view[data-empty] .cyextv-em-big,.cyextv-em-view[data-empty] .cyextv-em-name{display:none}
.cyextv-em-view[data-empty] .cyextv-em-from{white-space:normal}
@media (forced-colors:active){.cyextv-em-tab[aria-selected="true"]{forced-color-adjust:none;background:Highlight;color:HighlightText}}
html[data-cyextv-site-emotes] [data-cyextv-site-picker]{display:none!important}
html[data-cyextv-buttons] .chat-wysiwyg-input-box>div[style*="padding-inline"]{padding-inline-end:var(--cyextv-buttons)!important}
`;

/** A smiling face: the circle, the mouth and the eyes as one path. */
const ICON = 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0zM8 14.2c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3M9 9.5v.5M15 9.5v.5';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** How many columns an emote takes: a wide one gets more, so it isn't squeezed. */
export function spanOf(images: readonly EmoteImage[] | undefined): number {
  const one = images?.[0];
  const ratio = one && one.width > 0 && one.height > 0 ? one.width / one.height : 1;
  return Math.min(MAX_SPAN, Math.max(1, Math.round(ratio)));
}

/** How many rows a grid of `columns` takes for cells this wide, placed in order as the browser does. */
export function rowsOf(spans: Iterable<number>, columns: number): number {
  let rows = 0;
  let left = 0;
  for (const span of spans) {
    // A cell wider than the grid makes the grid wider; it has a row to itself here.
    const wide = Math.min(span, columns);
    if (wide > left) {
      rows++;
      left = columns;
    }
    left -= wide;
  }
  return rows;
}

/** Where the panel goes: over the message box, on its edges, and always inside the window. */
export function panelBox(box: { left: number; right: number; top: number } | null, view: { width: number; height: number }): { left: number; top: number; width: number; height: number } {
  const at = box && box.right > box.left ? box : { left: view.width - 8 - MIN_WIDTH, right: view.width - 8, top: view.height };
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, at.right - at.left), view.width - 16);
  const above = at.top - 6 - 8;
  const height = Math.min(HEIGHT, above >= MIN_HEIGHT ? above : view.height - 16);
  const inside = (n: number, size: number, full: number) => Math.max(8, Math.min(n, full - size - 8));
  return { left: inside(at.right - width, width, view.width), top: inside(at.top - 6 - height, height, view.height), width, height };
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
  let view: HTMLElement;
  let tab = FAV_TAB;
  /** A tab was picked since the menu opened: it stays, whatever arrives later. */
  let picked = false;
  /** What the panel shows now, by key. */
  let known = new Map<string, Item>();
  /** Emotes of the grids that aren't drawn yet, top to bottom. */
  let rest: { grid: HTMLElement; list: Item[] }[] = [];
  /** How many more this draw may put in at once. */
  let room = 0;
  /** The emote in the preview. */
  let viewed: string | null = null;
  let bigTimer: ReturnType<typeof setTimeout> | null = null;
  let unplace: (() => void) | null = null;
  let storeRead = false;
  /** What had focus when the menu opened: closing it with a key goes back there. */
  let from: HTMLElement | null = null;
  let saved: Saved = null;
  let channelId: string | null = null;
  let siteSets: SiteEmoteSet[] = [];
  let siteFor: string | null = null;
  let siteAt = 0;
  /** Since when this channel's are waited for. */
  let siteSince = 0;
  let siteTries = 0;
  let siteNext = 0;
  let asking = false;
  /** Where favorites sync stands; null until the background said. */
  let syncPhase: string | null = null;
  /** The line about sync was dismissed (true until that is read). */
  let hintOff = true;
  /** The favorites the panel was drawn with. */
  let drawnFavorites = '';
  /** The pointer is over the panel: nothing moves under it. */
  let over = false;

  const field = () => ctx!.site.chatInput(ctx!.doc);

  /** Keeps the button right before the site's slot, putting it back when the site re-renders. */
  function ensureButton() {
    placeButton();
    markPicker();
    markSite();
    placePanel();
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
      makeRoom();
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

  /** Twitch leaves room for its own buttons only: with ours beside them the text would run under the first one. */
  function makeRoom() {
    const row = button?.parentElement;
    const text = row?.closest('.chat-input__textarea');
    if (!ctx || !row) return;
    // Below the box there is nothing to keep clear of.
    if (!text) return dropRoom();
    const room = Math.round(text.getBoundingClientRect().right - row.getBoundingClientRect().left);
    if (room <= 0) return;
    const root = ctx.doc.documentElement;
    root.style.setProperty('--cyextv-buttons', `${room + 4}px`);
    root.dataset.cyextvButtons = '';
  }

  function dropRoom() {
    if (!ctx) return;
    delete ctx.doc.documentElement.dataset.cyextvButtons;
    ctx.doc.documentElement.style.removeProperty('--cyextv-buttons');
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
      button.addEventListener('click', () => (panel ? close() : open(true)));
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
    // Never two side by side, not while they load either. Without the site's emotes its own button is
    // only of use to someone signed in: then it comes back.
    const lost = !siteSets.length && Date.now() - siteSince > SITE_LOST_MS && !!ctx.site.self(ctx.doc);
    if (ctx.settings.chat.emoteMenuOnly && !lost) root.dataset[SITE_ATTR] = '';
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
      siteSince = Date.now();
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
      // The tab saved last time, or the first emotes at all: not under someone who is looking at others.
      if (panel && !picked && (store.tab === siteTab() || !cells().length)) tab = startTab();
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

  const tabIds = (): string[] => [...(siteSets.length ? [siteTab()] : []), ...providers()];

  /**
   * The tab the menu opens on: the one picked last time, or your own emotes, when they have
   * something to show here; else the one with the most emotes of this channel (then the most at all).
   */
  function startTab(): string {
    const ids = tabIds();
    if (store.tab && ids.includes(store.tab)) return store.tab;
    if (!store.tab || store.tab === FAV_TAB) {
      if (items().some((i) => store.isFavorite(i.key) || store.count(i.key) > 0)) return FAV_TAB;
    }
    const count = new Map(ids.map((id) => [id, { channel: 0, all: 0 }]));
    for (const e of emotes()) {
      const n = count.get(e.provider);
      if (!n) continue;
      n.all++;
      if (ctx!.index.isChannel(e)) n.channel++;
    }
    for (const s of siteSets) {
      const n = count.get(siteTab())!;
      n.all += s.emotes.length;
      if (s.owner?.id === channelId) n.channel += s.emotes.length;
    }
    const n = (id: string) => count.get(id)!;
    return [...ids].sort((a, b) => n(b).channel - n(a).channel || n(b).all - n(a).all)[0] ?? FAV_TAB;
  }

  /** The emote's files to draw from: the unmoving ones while animations aren't on. */
  function files(e: Emote): EmoteImage[] {
    return e.animated && ctx!.settings.animations !== 'on' && e.stills?.length ? e.stills : e.images;
  }

  /** Puts an emote's small picture (the grid's) on `img`. */
  function draw(img: HTMLImageElement, it: Item) {
    if (it.emote) {
      const shown = files(it.emote);
      img.src = cdnUrl(shown[0]!.url);
      img.srcset = srcset(shown);
    } else if (siteTab() === 'kick') {
      img.src = kickEmoteUrl(it.site!);
    } else {
      const still = ctx!.settings.animations !== 'on';
      img.src = siteEmoteUrl(it.site!, 1, still);
      img.srcset = `${img.src} 1x, ${siteEmoteUrl(it.site!, 2, still)} 2x`;
    }
  }

  /** The address of an emote's picture for the preview; '' when the small one is all there is. */
  function bigUrl(it: Item): string {
    if (!it.emote) return siteTab() === 'kick' ? '' : siteEmoteUrl(it.site!, 2, ctx!.settings.animations !== 'on');
    const shown = files(it.emote);
    const need = BIG * (ctx!.doc.defaultView?.devicePixelRatio || 1);
    return cdnUrl((shown.find((i) => i.height >= need) ?? shown[shown.length - 1]!).url);
  }

  function cell(it: Item): HTMLButtonElement {
    const b = el(ctx!.doc, 'button', 'cyextv-em-cell');
    b.type = 'button';
    b.tabIndex = -1;
    b.setAttribute('aria-label', it.name);
    b.dataset.key = it.key;
    if (store.isFavorite(it.key)) b.classList.add('cyextv-em-fav');
    const span = spanOf(it.emote?.images);
    if (span > 1) b.style.gridColumn = `span ${span}`;
    const img = ctx!.doc.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    b.dataset.wait = '';
    draw(img, it);
    b.append(img);
    return b;
  }

  /** Where an emote comes from: its set and its provider. */
  function fromText(it: Item): string {
    if (it.emote) {
      const set = it.emote.event ? `Event: ${it.emote.event}` : ctx!.index.isOwn(it.emote) ? 'Personal' : ctx!.index.isChannel(it.emote) ? 'Channel' : 'Global';
      return `${set} · ${PROVIDER_LABEL[it.emote.provider]}`;
    }
    const set = siteSets.find((s) => s.emotes.some((e) => e.id === it.site));
    return `${set?.owner?.name ?? set?.title ?? 'Global'} · ${SITE_LABEL[siteTab()]}`;
  }

  /** Shows an emote large at the bottom of the panel, always in the same space; null shows the hint. */
  function preview(it: Item | null) {
    if ((it?.key ?? null) === viewed) return;
    viewed = it?.key ?? null;
    if (bigTimer) clearTimeout(bigTimer);
    bigTimer = null;
    view.toggleAttribute('data-empty', !it);
    const [big, what] = [view.children[0]!, view.children[1]!];
    what.children[0]!.textContent = it?.name ?? '';
    what.children[1]!.textContent = it ? fromText(it) : HINT;
    big.replaceChildren();
    if (!it) return;
    const img = ctx!.doc.createElement('img');
    img.alt = '';
    // The grid's picture is there at once; the sharp one takes its place when it has loaded.
    draw(img, it);
    big.append(img);
    const url = bigUrl(it);
    if (!url) return;
    bigTimer = setTimeout(() => {
      const sharp = ctx?.doc.createElement('img');
      if (!sharp) return;
      sharp.alt = '';
      sharp.addEventListener('load', () => img.isConnected && img.replaceWith(sharp));
      sharp.src = url;
    }, BIG_DELAY_MS);
  }

  function section(title: string, list: Item[]) {
    if (list.length === 0) return;
    body.append(el(ctx!.doc, 'div', 'cyextv-em-title', title));
    const grid = el(ctx!.doc, 'div', 'cyextv-em-grid');
    for (const e of list.slice(0, room)) grid.append(cell(e));
    if (list.length > room) rest.push({ grid, list: list.slice(room) });
    room = Math.max(0, room - list.length);
    body.append(grid);
  }

  /** Gives the grids still being filled the height they will have, so the scroll bar is right from the start. */
  function reserve() {
    const win = ctx!.doc.defaultView!;
    for (const { grid, list } of rest) {
      const columns = win.getComputedStyle(grid).gridTemplateColumns.match(/[\d.]+px(?=\s|$)/g)?.length;
      if (!columns) return;
      const before = [...grid.children].map((c) => spanOf(known.get((c as HTMLElement).dataset.key!)?.emote?.images));
      const rows = rowsOf([...before, ...list.map((i) => spanOf(i.emote?.images))], columns);
      grid.style.minHeight = `${rows * (ROW + GAP) - GAP}px`;
    }
  }

  /** Draws up to `most` of the emotes that are still missing. */
  function fill(most = Infinity) {
    while (rest.length && most > 0) {
      const next = rest[0]!;
      const now = next.list.splice(0, most);
      most -= now.length;
      next.grid.append(...now.map(cell));
      if (next.list.length) return;
      next.grid.style.minHeight = '';
      rest.shift();
    }
  }

  /** The missing ones, step by step, each after the page was painted. */
  function fillLater() {
    const mine = rest;
    const step = () => {
      if (!panel || rest !== mine || !rest.length) return;
      fill(MORE_CELLS);
      next();
    };
    const next = () => ctx?.doc.defaultView?.requestAnimationFrame(() => setTimeout(step));
    next();
  }

  function render() {
    if (!panel || !ctx) return;
    const doc = ctx.doc;
    const top = body.scrollTop;
    // Focus on a tab or an emote outlives the redraw.
    const active = panel.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    const onTab = !!active?.dataset.tab;
    const onKey = active?.dataset.key;
    body.replaceChildren();
    rest = [];
    // Scrolled down, or with the focus on an emote, the place to go back to may be anywhere.
    room = top > 0 || onKey ? Infinity : FIRST_CELLS;
    const all = items();
    const SITE_TAB: string = siteTab();
    const shown = tabIds();
    if (tab !== FAV_TAB && !shown.includes(tab)) tab = startTab();
    const q = searchBox.value.trim();

    tabsBar.replaceChildren();
    for (const id of [FAV_TAB, ...shown]) {
      const label = id === FAV_TAB ? 'Favorites' : id === SITE_TAB ? SITE_LABEL[siteTab()] : PROVIDER_LABEL[id as ProviderId];
      const t = el(doc, 'button', 'cyextv-em-tab', id === FAV_TAB ? '★' : id === SITE_TAB ? label : PROVIDER_NAME[id as ProviderId]);
      t.title = label;
      t.setAttribute('aria-label', label);
      t.type = 'button';
      t.setAttribute('role', 'tab');
      // Search results come from everywhere, so no tab is the picked one then.
      t.setAttribute('aria-selected', String(!q && id === tab));
      t.tabIndex = id === tab ? 0 : -1;
      t.dataset.tab = id;
      tabsBar.append(t);
    }

    const keys = (known = new Map(all.map((i) => [i.key, i])));
    const favs = store.favorites.flatMap((k) => keys.get(k) ?? []);
    if (q) {
      const found = search(q, all, (i) => store.count(i.key), MAX_RESULTS);
      if (found.length) section('Results', found);
      else body.append(el(doc, 'div', 'cyextv-em-empty', 'No emote matches.'));
      // What Enter puts in, unless another one is pointed at.
      if (!found.some((i) => i.key === viewed)) preview(found[0] ?? null);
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
      const { index } = ctx;
      section('Personal', mine.filter((i) => index.isOwn(i.emote!)));
      section('Channel', mine.filter((i) => index.isChannel(i.emote!)));
      section('Global', mine.filter((i) => !index.isOwn(i.emote!) && !index.isChannel(i.emote!)));
    }
    if (viewed && !keys.has(viewed)) preview(null);
    if (rest.length) {
      reserve();
      fillLater();
    }
    drawnFavorites = store.favorites.join(' ');
    drawHint();
    body.scrollTop = top;
    if (onTab) tabStop()?.focus();
    else if (onKey) (cells().find((c) => c.dataset.key === onKey) ?? searchBox).focus({ preventScroll: true });
  }

  /** One quiet line under the favorites while they aren't synced. */
  function drawHint() {
    if (!panel || !ctx) return;
    body.querySelector('.cyextv-em-sync')?.remove();
    const off = syncPhase === 'off' || syncPhase === 'expired';
    if (!off || hintOff || tab !== FAV_TAB || searchBox.value.trim()) return;
    const go = el(ctx.doc, 'button', '', syncPhase === 'expired' ? 'Connect again to sync favorites' : 'Sync favorites across browsers');
    go.type = 'button';
    go.addEventListener('click', () => {
      void ctx?.send?.({ type: OPEN_PAGE_MESSAGE, page: SYNC_PAGE }).catch(() => {});
      close(false);
    });
    const shut = el(ctx.doc, 'button', '', '\u00d7');
    shut.type = 'button';
    shut.title = 'Dismiss';
    shut.setAttribute('aria-label', 'Dismiss');
    shut.addEventListener('click', () => {
      hintOff = true;
      void ctx?.local?.set({ [SYNC_HINT_KEY]: false }).catch(() => {});
      searchBox.focus();
      drawHint();
    });
    const line = el(ctx.doc, 'div', 'cyextv-em-sync');
    line.append(go, shut);
    body.append(line);
  }

  /** The background reads the account's list again if the last one is old, and says where sync stands. */
  function askSync() {
    void ctx?.send?.({ type: SYNC_MESSAGE, action: 'refresh' }).then((v) => {
      if (!isView(v)) return;
      syncPhase = v.phase;
      drawHint();
    }, () => {});
  }

  /** Favorites changed elsewhere (another tab, a sync): shown without moving anything under the pointer. */
  function follow() {
    if (!panel || store.favorites.join(' ') === drawnFavorites) return;
    if (!over) return render();
    for (const c of cells()) c.classList.toggle('cyextv-em-fav', store.isFavorite(c.dataset.key!));
  }

  /** The tab the Tab key goes to: the one picked, also while a search shows none as picked. */
  const tabStop = () => tabsBar.querySelector<HTMLElement>('[tabindex="0"]');

  function show(id: string) {
    tab = id;
    picked = true;
    store.setTab(tab);
    // A tab picked during a search shows that tab, from its top.
    searchBox.value = '';
    body.scrollTop = 0;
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

  const emoteOf = (c: Element | null) => (c instanceof HTMLElement && c.dataset.key ? known.get(c.dataset.key) : undefined);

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
    // Moving between emotes needs all of them there.
    if (t.classList?.contains('cyextv-em-cell')) fill();
    const list = cells();
    if (e.key === 'Tab') {
      // Three stops, round and round: the search box, the tab picked, the emotes.
      const cell = t.classList?.contains('cyextv-em-cell') ? t : list[0];
      const stops = [searchBox, tabStop(), cell, ...body.querySelectorAll<HTMLElement>('.cyextv-em-sync button')].filter((s): s is HTMLElement => !!s);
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
        tabStop()?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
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
    // The opposite of what the tile showed, whatever a sync did to it meanwhile.
    store.setFavorite(cellEl.dataset.key, !cellEl.classList.contains('cyextv-em-fav'));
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

  /** The part of the site's chat input that holds the text and our button: the panel sits on its edges. */
  function composer(): Element | null {
    const f = field();
    if (!f || !button?.isConnected) return f ?? null;
    let box: Element | null = f;
    while (box && !box.contains(button)) box = box.parentElement;
    return box ?? f;
  }

  function placePanel() {
    if (!panel || !ctx) return;
    const win = ctx.doc.defaultView!;
    const at = panelBox(composer()?.getBoundingClientRect() ?? null, { width: win.innerWidth, height: win.innerHeight });
    panel.toggleAttribute('data-short', at.height < MIN_HEIGHT);
    for (const side of ['left', 'top', 'width', 'height'] as const) panel.style[side] = `${at[side]}px`;
  }

  // While typing, results change under a pointer that rests over them, and the browser says it is
  // over a new emote. Only a pointer that really moves takes the preview from the first result.
  let typed = false;
  let pointer = '';
  const onPoint = (e: Event) => {
    if (e.type === 'focusin') return previewAt(e);
    const { clientX, clientY } = e as MouseEvent;
    const at = `${clientX},${clientY}`;
    const moved = e.type === 'mousemove' && at !== pointer;
    pointer = at;
    if (typed && !moved) return;
    if (typed || e.type === 'mouseover') previewAt(e);
    typed = false;
  };
  const previewAt = (e: Event) => {
    const it = emoteOf((e.target as Element).closest('.cyextv-em-cell'));
    if (it) preview(it);
  };

  /** `pressed`: with our button, which then gets the focus back unless the message box had it. */
  function open(pressed = false) {
    if (!ctx || panel) return;
    const f = field();
    const doc = ctx.doc;
    const win = doc.defaultView!;
    const active = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
    from = pressed && !(active && f?.contains(active)) ? button : active;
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
    searchBox.addEventListener('input', () => {
      typed = true;
      body.scrollTop = 0;
      preview(null);
      render();
    });
    tabsBar = el(doc, 'div', 'cyextv-em-tabs');
    tabsBar.setAttribute('role', 'tablist');
    tabsBar.setAttribute('aria-label', 'Emotes from');
    body = el(doc, 'div', 'cyextv-em-body');
    body.addEventListener('scroll', () => fill(), { passive: true });
    // Loaded or failed, the placeholder goes (neither event bubbles).
    const come = (e: Event) => (e.target as Element).closest?.('[data-wait]')?.removeAttribute('data-wait');
    body.addEventListener('load', come, true);
    body.addEventListener('error', come, true);
    view = el(doc, 'div', 'cyextv-em-view');
    const what = el(doc, 'div', 'cyextv-em-what');
    what.append(el(doc, 'div', 'cyextv-em-name'), el(doc, 'div', 'cyextv-em-from', HINT));
    view.append(el(doc, 'div', 'cyextv-em-big'), what);
    view.setAttribute('data-empty', '');
    viewed = null;
    panel.append(searchBox, tabsBar, body, view);
    typed = false;
    panel.addEventListener('mouseover', onPoint);
    panel.addEventListener('mousemove', onPoint, { passive: true });
    panel.addEventListener('wheel', () => (typed = false), { passive: true });
    panel.addEventListener('focusin', onPoint);
    panel.addEventListener('keydown', onPanelKey);
    panel.addEventListener('keyup', (e) => e.stopPropagation());
    panel.addEventListener('keypress', (e) => e.stopPropagation());
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('contextmenu', onPanelContext);
    // Emote cells and tabs must not pull focus (and the caret) from the message box.
    over = false;
    panel.addEventListener('mouseenter', () => (over = true));
    panel.addEventListener('mouseleave', () => {
      over = false;
      follow();
    });
    panel.addEventListener('mousedown', (e) => {
      if (e.target !== searchBox) e.preventDefault();
    });
    picked = false;
    doc.body.append(panel);

    loadSite(true);
    tab = startTab();
    placePanel();
    win.addEventListener('resize', placePanel);
    const box = composer();
    const sized = box && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(placePanel) : null;
    if (box) sized?.observe(box);
    unplace = () => {
      win.removeEventListener('resize', placePanel);
      sized?.disconnect();
    };
    button?.setAttribute('aria-expanded', 'true');
    doc.addEventListener('mousedown', onOutside, true);
    doc.addEventListener('keydown', onDocKey, true);
    render();
    askSync();
    // Opened before what was saved last time is read: drawn again once it is.
    if (!storeRead) void store.ready.then(() => {
      if (!panel) return;
      if (!picked) tab = startTab();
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
    unplace?.();
    unplace = null;
    if (bigTimer) clearTimeout(bigTimer);
    bigTimer = null;
    panel.remove();
    panel = null;
    rest = [];
    known = new Map();
    button?.setAttribute('aria-expanded', 'false');
    const f = field();
    const back = from;
    from = null;
    if (!refocus) return;
    if (f && back && f.contains(back)) return void restoreCaret(doc, f, saved);
    if (back?.isConnected) back.focus({ preventScroll: true });
    // What had it is gone or takes none: our button, never the page itself.
    if (!back?.isConnected || doc.activeElement !== back) button?.focus({ preventScroll: true });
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
      const s = (store = storeFor(c.local));
      storeRead = false;
      void s.ready.then(() => {
        if (s === store) storeRead = true;
      });
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteMenu';
      style.textContent = CSS;
      c.doc.head.append(style);
      channelId = c.channel()?.id ?? null;
      siteSince = Date.now();
      c.doc.documentElement.dataset.cyextvEmoteMenu = '';
      ensureButton();
      timer = setInterval(() => {
        ensureButton();
        follow();
      }, CHECK_MS);
      void c.local?.get([SYNC_HINT_KEY]).then((v) => (hintOff = v[SYNC_HINT_KEY] === false), () => {});
      c.doc.addEventListener(MENU_EVENT, onEvent);
    },
    stop() {
      if (!ctx) return;
      ctx.doc.removeEventListener(MENU_EVENT, onEvent);
      delete ctx.doc.documentElement.dataset.cyextvEmoteMenu;
      delete ctx.doc.documentElement.dataset[SITE_ATTR];
      dropRoom();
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
