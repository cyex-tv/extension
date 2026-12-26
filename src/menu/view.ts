// The settings menu: a header, a rail (search, collapse, Home, Changelog, then the categories,
// which open into their sub-pages) and a content column that scrolls through every sub-page of
// the open category, each under a sticky head; the rail follows the sub-page in view. The same
// menu is drawn in the dialog on Twitch and Kick (inside a shadow root) and full page on the
// options page, so it never reaches for `document.querySelector`: everything it needs is in `env`.
//
// Every change is saved at once through the saver (diff saves, size limits); text fields save
// when they lose focus or on Enter. Each section can go back to its defaults, with an undo.
import { HIDDEN_EMOTES_KEY, HiddenEmotesStore } from '../features/cleanup/hide-emote';
import { listsChanged, loadLists, makeLists } from '../features/composer/lists';
import { ACCESS_GRANTED_KEY } from '../permissions';
import { NOTES_KEY, NotesStore } from '../features/people/notes';
import { groupHits, isDefault, resetSection, restoreSection, search, wantsChangelog } from '../options/model';
import { CATEGORIES, type Category, GROUPS, type Item, type Section, type SubPage, findCategory } from '../options/schema';
import { setChannel } from '../popup/model';
import { MAX_CHANNELS, STORAGE_KEY, type Settings, type Theme, load, merge } from '../settings';
import { el, icon, input as inputEl, toggle } from '../ui/dom';
import { type Patch, type Saver, createSaver } from '../ui/saver';
import { toast } from '../ui/toast';
import { DISCORD, EMOTE_BROWSER, HELP, ISSUES, PRIVACY, SOURCE, WEBSITE, X } from '../public-links';
import { CHANGELOG } from './changelog';
import { type ItemCtx, type PermissionNote, type RuleError, applyAndGiveBack, button, field, itemNode, pageLink, providers } from './items';
import { hollowMark } from './mark';
import { compatSummary } from './compat';
import type { Other } from '../features/types';

export type Route = { view: 'home' } | { view: 'changelog' } | { view: 'category'; id: string; page?: string };

export type MenuEnv = {
  doc: Document;
  /** Where focus is read: the dialog's shadow root, or the document itself. */
  root: ShadowRoot | Document;
  /** `dialog`: over a Twitch or Kick page (with a close button); `page`: the options page. */
  mode: 'dialog' | 'page';
  storage: { sync: ExtStorageArea; local: ExtStorageArea };
  version: string;
  /** The channel the page shows now (`twitch:login`), or null. */
  channel(): string | null;
  /** Opens one of the extension's pages from a site's page (through the background). */
  openPage(href: string): void;
  /** Over a site: whether what `next` needs for `key` is granted (the background knows). */
  hasPermission?: ItemCtx['hasPermission'];
  /** Over a site: the background gives back what the saved settings don't use. */
  releaseUnused?(): void;
  close?(): void;
  /** The open view changed (the options page keeps it in the address). */
  onRoute?(route: Route): void;
  /** Draw the menu in this theme. */
  onTheme(theme: Theme, corners: Settings['corners']): void;
  /** Other emote extensions on the page the menu is over (absent on the options page). */
  others?(): Other[];
};

/** At this width and under, the rail shows icons only until it is opened (and then lies over the content). */
export const NARROW = '(max-width: 640px)';

const RAIL_ICON = {
  home: 'm3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  changelog: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2',
  collapse: 'M3 3h18v18H3zM9 3v18M16 15l-3-3 3-3',
  expand: 'M3 3h18v18H3zM9 3v18M14 9l3 3-3 3',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
};

/**
 * The sub-page in view: the last one whose top has reached the top of the scroll area (a few
 * pixels early), or the last of all once the area is scrolled to its end.
 */
export function pickInView(tops: number[], scrollTop: number, clientHeight: number, scrollHeight: number): number {
  if (!tops.length) return -1;
  if (scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2) return tops.length - 1;
  let at = 0;
  tops.forEach((t, i) => {
    if (t <= scrollTop + 12) at = i;
  });
  return at;
}

const subId = (c: string, p: string) => `sp-${c}-${p}`;
/** Where the folded sub-pages are remembered (this device): a list of `category/page`. */
export const FOLDED_KEY = 'menuFolded';
const CHEVRON = 'm6 9 6 6 6-6';
const isNarrow = (doc: Document) => doc.defaultView?.matchMedia?.(NARROW).matches ?? false;
const reduced = (doc: Document) => doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export class Menu {
  readonly element: HTMLElement;
  readonly search: HTMLInputElement;
  readonly content: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly toastBox: HTMLElement;
  private readonly collapseButton: HTMLButtonElement;
  private settings!: Settings;
  private saver?: Saver;
  private readonly notes = new NotesStore();
  private readonly hidden = new HiddenEmotesStore();
  /** Quick replies, custom commands, emote aliases (this device). */
  private readonly lists = makeLists();
  private route: Route = { view: 'home' };
  private query = '';
  private collapsed: boolean;
  /** The rail was collapsed by hand in a wide window: a narrow window collapses it too, but only until there is room again. */
  private railShut = false;
  private ruleError: RuleError | null = null;
  private permissionNote: PermissionNote | null = null;
  private ready = false;
  /** The sub-page the rail marks (scroll-spy). */
  private inView: string | null = null;
  private spyFrame = 0;
  /** While a jump scrolls smoothly, the spy waits, so the rail doesn't flick through the pages passed. */
  private jumping: ReturnType<typeof setTimeout> | null = null;
  private drawnView = '';
  /** The sub-pages folded shut (`category/page`). */
  private folded = new Set<string>();
  private expanded = new Set<string>();

  constructor(private readonly env: MenuEnv) {
    const { doc } = env;
    this.collapsed = isNarrow(doc);
    const title = el('span', { className: 'menu-title', id: 'menu-title' }, 'cyex.tv');
    const head = el('header', { className: 'menu-head' }, el('span', { className: 'menu-mark' }, hollowMark(doc, 20)), title);
    if (env.mode === 'page') head.append(el('span', { className: 'menu-sub' }, 'Settings'));
    head.append(el('span', { className: 'grow' }));
    if (env.mode === 'dialog') {
      const x = el('button', { type: 'button', className: 'icon close', title: 'Close' }, icon('M18 6 6 18M6 6l12 12'));
      x.setAttribute('aria-label', 'Close settings');
      x.addEventListener('click', () => env.close?.());
      head.append(x);
    }

    this.search = inputEl({ type: 'search', className: 'input search', placeholder: 'Search settings' });
    this.search.id = 'search';
    this.search.autocomplete = 'off';
    this.search.spellcheck = false;
    this.search.setAttribute('aria-label', 'Search settings');
    this.search.addEventListener('input', () => {
      this.query = this.search.value;
      this.render();
    });
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.search.value) {
        e.preventDefault();
        e.stopPropagation();
        this.search.value = '';
        this.query = '';
        this.render();
      }
    });
    const searchButton = el('button', { type: 'button', className: 'icon search-btn', title: 'Search settings' }, icon(RAIL_ICON.search));
    searchButton.setAttribute('aria-label', 'Search settings');
    searchButton.addEventListener('click', () => this.focusSearch());
    this.collapseButton = el('button', { type: 'button', className: 'icon collapse' });
    this.collapseButton.addEventListener('click', () => this.pickCollapsed(!this.collapsed));
    this.nav = el('nav', { id: 'nav', className: 'rail-nav' });
    this.nav.setAttribute('aria-label', 'Settings');
    this.nav.addEventListener('keydown', (e) => this.railKeys(e));
    const rail = el('aside', { className: 'rail' }, el('div', { className: 'rail-top' }, this.search, searchButton, this.collapseButton), this.nav);

    this.content = el('div', { id: 'page', className: 'content', tabIndex: -1 });
    this.content.addEventListener('scroll', () => this.spySoon(), { passive: true });
    this.toastBox = el('div', { id: 'toast', className: 'toast', role: 'status' });
    this.toastBox.setAttribute('aria-live', 'polite');

    this.element = el('div', { className: 'menu' }, head, el('div', { className: 'menu-body' }, rail, this.content));
    this.element.dataset.mode = env.mode;
    // The same menu instance lives for the page's lifetime, including between dialog opens.
    doc.defaultView?.matchMedia?.(NARROW).addEventListener?.('change', (e) => {
      if (e.matches && !this.collapsed) {
        const moveFocus = rail.contains(this.env.root.activeElement);
        this.setCollapsed(true);
        if (moveFocus) this.collapseButton.focus();
      } else if (!e.matches && this.collapsed !== this.railShut) {
        const onSearch = this.env.root.activeElement === searchButton;
        this.setCollapsed(this.railShut);
        // That button is only there on a collapsed rail; the field takes its place.
        if (onSearch) this.search.focus();
      }
    });
    this.element.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.focusSearch();
      }
    });
    this.applyCollapsed();
  }

  /** The toast lives next to the menu, not in it (a dialog's transform would pin it inside). */
  get toastElement(): HTMLElement {
    return this.toastBox;
  }

  async start(route?: Route): Promise<void> {
    const { storage } = this.env;
    this.settings = await load(storage.sync);
    this.saver = createSaver({
      area: storage.sync,
      initial: this.settings,
      doc: this.env.doc,
      show: (s) => {
        this.settings = s;
        this.env.onTheme(s.theme, s.corners);
        this.render();
      },
      fail: (message) => this.toast(message),
    });
    this.env.onTheme(this.settings.theme, this.settings.corners);
    await this.notes.load(storage.local);
    this.notes.subscribe(() => this.render());
    await this.hidden.load(storage.local);
    this.hidden.subscribe(() => this.render());
    await loadLists(this.lists, storage.local);
    for (const l of [this.lists.quickReplies, this.lists.commands, this.lists.aliases] as { subscribe(fn: () => void): unknown }[]) l.subscribe(() => this.render());
    const kept = (await storage.local.get(FOLDED_KEY).catch(() => ({}) as Record<string, unknown>))[FOLDED_KEY];
    if (Array.isArray(kept)) this.folded = new Set(kept.filter((k): k is string => typeof k === 'string').slice(0, 200));
    if (route) this.route = route;
    if (route?.view === 'category') this.expanded.add(route.id);
    this.ready = true;
    this.render();
    if (route?.view === 'category' && route.page) this.jumpTo(route.id, route.page, false);
  }

  /** Another tab, the popup or the content script changed what is stored: show it. */
  storageChanged(changes: Record<string, ExtStorageChange>, area: string): void {
    // Also while the menu is still loading: a change heard then is newer than what was read.
    if (area === 'local' && NOTES_KEY in changes) this.notes.replace(changes[NOTES_KEY]?.newValue);
    if (area === 'local' && HIDDEN_EMOTES_KEY in changes) this.hidden.replace(changes[HIDDEN_EMOTES_KEY]?.newValue);
    listsChanged(this.lists, changes, area);
    // Allowed or turned on on the settings page: the note that sent people there is done.
    if (this.permissionNote?.page && ((area === 'local' && ACCESS_GRANTED_KEY in changes) || (area === 'sync' && STORAGE_KEY in changes))) {
      this.permissionNote = null;
      this.render();
    }
    if (area === 'sync' && STORAGE_KEY in changes) this.saver?.stored(changes[STORAGE_KEY]?.newValue);
  }

  get current(): Route {
    return this.route;
  }

  /** Opens a view; `page` scrolls to that sub-page. Focus moves to the view's title when asked. */
  go(route: Route, focus = false): void {
    this.route = route;
    if (route.view === 'category') this.expanded.add(route.id);
    this.query = '';
    this.search.value = '';
    this.env.onRoute?.(route);
    if (isNarrow(this.env.doc) && !this.collapsed) this.setCollapsed(true);
    this.render();
    if (route.view === 'category' && route.page) this.jumpTo(route.id, route.page, false);
    else this.content.scrollTop = 0;
    if (focus) this.content.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }

  focusSearch(): void {
    if (this.collapsed) this.pickCollapsed(false);
    this.search.focus();
    this.search.select();
  }

  /** The first thing to focus when the menu opens. */
  focusFirst(): void {
    if (this.collapsed) this.content.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    else this.search.focus();
  }

  // --- Saving --------------------------------------------------------------------------------

  private ctx(): ItemCtx {
    return {
      settings: () => this.settings,
      update: async (next) => {
        this.ruleError = null;
        this.permissionNote = null;
        // Through `merge`, so the menu can only ever store what the content scripts accept.
        return (await this.saver!.update(merge(next))).ok;
      },
      apply: (patch: Patch) => this.applyPatch(patch),
      toast: (text, undo) => this.toast(text, undo),
      notes: this.notes,
      hidden: this.hidden,
      lists: this.lists,
      ruleError: this.ruleError,
      refuse: (e) => {
        this.ruleError = e;
        this.render();
      },
      openPage: this.env.mode === 'dialog' ? (href) => this.env.openPage(href) : null,
      permissions: this.env.mode === 'page' || /^(chrome|moz)-extension:$/.test(this.env.doc.location?.protocol ?? '') ? 'request' : 'elsewhere',
      permissionNote: this.permissionNote,
      ...(this.env.others ? { others: () => this.env.others!() } : {}),
      ...(this.env.mode === 'dialog' && this.env.hasPermission ? { hasPermission: this.env.hasPermission } : {}),
      ...(this.env.mode === 'dialog' && this.env.releaseUnused ? { releaseUnused: () => this.env.releaseUnused!() } : {}),
      notePermission: (n) => {
        this.permissionNote = n;
        this.render();
      },
      doc: this.env.doc,
    };
  }

  private async applyPatch(patch: Patch): Promise<boolean> {
    this.ruleError = null;
    this.permissionNote = null;
    return (await this.saver!.apply(patch)).ok;
  }

  private toast(text: string, undo?: () => void): void {
    toast(text, undo, this.toastBox);
  }

  // --- Rail ----------------------------------------------------------------------------------

  /** Collapsed or expanded by hand; in a wide window that choice is kept. */
  private pickCollapsed(on: boolean): void {
    if (!isNarrow(this.env.doc)) this.railShut = on;
    this.setCollapsed(on);
  }

  private setCollapsed(on: boolean): void {
    this.collapsed = on;
    this.applyCollapsed();
  }

  private applyCollapsed(): void {
    this.element.toggleAttribute('data-collapsed', this.collapsed);
    const label = this.collapsed ? 'Expand side bar' : 'Collapse side bar';
    this.collapseButton.replaceChildren(icon(this.collapsed ? RAIL_ICON.expand : RAIL_ICON.collapse));
    this.collapseButton.title = label;
    this.collapseButton.setAttribute('aria-label', label);
    this.collapseButton.setAttribute('aria-expanded', String(!this.collapsed));
  }

  private railButton(label: string, iconPath: string, fk: string, onclick: () => void): HTMLButtonElement {
    const b = el('button', { type: 'button', className: 'nav-item', title: label }, icon(iconPath), el('span', { className: 'name' }, label));
    b.dataset.fk = fk;
    b.addEventListener('click', onclick);
    return b;
  }

  private renderRail(): void {
    const motion = typeof this.nav.animate === 'function' && !this.collapsed && this.env.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: no-preference)').matches;
    const previous = new Map<string, { list: HTMLElement; height: number; top: string; bottom: string }>();
    if (motion) for (const list of this.nav.querySelectorAll<HTMLElement>('.nav-subs')) {
      const { marginTop: top, marginBottom: bottom } = getComputedStyle(list);
      previous.set(list.dataset.category!, { list, height: list.getBoundingClientRect().height, top, bottom });
    }
    const transitions: [HTMLElement, { height: number; top: string; bottom: string } | undefined, boolean][] = [];
    const searching = !!this.query.trim();
    const r = this.route;
    const home = this.railButton('Home', RAIL_ICON.home, 'nav:home', () => this.go({ view: 'home' }, true));
    const log = this.railButton('Changelog', RAIL_ICON.changelog, 'nav:changelog', () => this.go({ view: 'changelog' }, true));
    if (!searching && r.view === 'home') home.setAttribute('aria-current', 'page');
    if (!searching && r.view === 'changelog') log.setAttribute('aria-current', 'page');
    const kids: HTMLElement[] = [el('div', { className: 'nav-group' }, home, log)];
    const collapse = el('button', { type: 'button', className: 'link nav-collapse', disabled: searching || !this.expanded.size }, 'Collapse all');
    collapse.setAttribute('aria-label', 'Collapse all categories');
    collapse.addEventListener('click', () => {
      this.expanded.clear();
      this.renderRail();
      this.nav.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    });
    kids[0]!.append(collapse);
    for (const g of GROUPS) {
      const cats = CATEGORIES.filter((c) => c.group === g && c.pages.length);
      if (!cats.length) continue;
      const group = el('div', { className: 'nav-group' }, el('p', { className: 'label nav-label' }, g));
      for (const c of cats) {
        const current = r.view === 'category' && r.id === c.id && !searching;
        const open = this.expanded.has(c.id) && !searching && c.pages.length > 1;
        const b = this.railButton(c.title, c.icon, `nav:${c.id}`, () => {
          if (!open || this.collapsed) return this.go({ view: 'category', id: c.id }, true);
          this.expanded.delete(c.id);
          this.renderRail();
          this.nav.querySelector<HTMLElement>(`[data-fk="nav:${c.id}"]`)?.focus({ preventScroll: true });
        });
        if (c.pages.length > 1) {
          b.setAttribute('aria-expanded', String(open));
          b.append(icon(CHEVRON));
        }
        if (current) b.setAttribute('aria-current', 'page');
        group.append(b);
        const before = previous.get(c.id);
        if (open) {
          const list = el('div', { className: 'nav-subs' });
          list.dataset.category = c.id;
          if (motion && (!before || before.list.inert || before.list.getAnimations().length)) {
            transitions.push([list, before, true]);
          }
          for (const p of c.pages) {
            const s = el('button', { type: 'button', className: 'nav-sub' }, p.title);
            s.dataset.fk = `nav:${c.id}/${p.id}`;
            s.dataset.page = p.id;
            if (current && this.inView === p.id) s.setAttribute('aria-current', 'location');
            s.addEventListener('click', () => {
              this.env.onRoute?.({ view: 'category', id: c.id, page: p.id });
              this.jumpTo(c.id, p.id, true);
              if (isNarrow(this.env.doc)) this.setCollapsed(true);
            });
            list.append(s);
          }
          group.append(list);
        } else if (before && before.height > 0) {
          before.list.inert = true;
          before.list.querySelectorAll('button').forEach(b => { b.disabled = true; });
          before.list.getAnimations().forEach(a => a.cancel());
          group.append(before.list);
          transitions.push([before.list, before, false]);
        }
      }
      kids.push(group);
    }
    this.nav.replaceChildren(...kids);
    for (const [list, from, opening] of transitions) {
      const full = list.scrollHeight;
      const { marginTop, marginBottom } = getComputedStyle(list);
      const height = from?.height ?? 0;
      // The margins fold too: a shut list takes no room at all, so nothing jumps when it goes.
      const animation = list.animate([
        { height: `${height}px`, marginTop: from?.top ?? '0px', marginBottom: from?.bottom ?? '0px', opacity: height / (full || 1), overflow: 'hidden' },
        { height: `${opening ? full : 0}px`, marginTop: opening ? marginTop : '0px', marginBottom: opening ? marginBottom : '0px', opacity: opening ? 1 : 0, overflow: 'hidden' },
      ], { duration: 200, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: opening ? 'none' : 'forwards' });
      if (!opening) animation.onfinish = () => list.remove();
    }
  }

  /** Up and Down move through the rail; Home and End go to its ends. */
  private railKeys(e: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const all = [...this.nav.querySelectorAll<HTMLButtonElement>('button:enabled')].filter(b => !this.collapsed || b.classList.contains('nav-item'));
    const at = all.indexOf(this.env.root.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    all[next]?.focus();
  }

  // --- Scroll-spy ----------------------------------------------------------------------------

  private subPages(): HTMLElement[] {
    return [...this.content.querySelectorAll<HTMLElement>('.sub-page[data-page]')];
  }

  private spySoon(): void {
    if (this.spyFrame || this.jumping) return;
    const win = this.env.doc.defaultView;
    const run = () => {
      this.spyFrame = 0;
      this.spy();
    };
    this.spyFrame = win?.requestAnimationFrame ? win.requestAnimationFrame(run) : (setTimeout(run, 16) as unknown as number);
  }

  /** Marks the sub-page in view in the rail (no redraw). */
  spy(): void {
    const pages = this.subPages();
    const c = this.content;
    const i = pickInView(
      pages.map((p) => p.offsetTop),
      c.scrollTop,
      c.clientHeight,
      c.scrollHeight,
    );
    this.mark(i >= 0 ? (pages[i]!.dataset.page ?? null) : null);
  }

  private mark(page: string | null): void {
    this.inView = page;
    for (const b of this.nav.querySelectorAll<HTMLElement>('.nav-sub')) {
      if (this.route.view === 'category' && b.dataset.fk === `nav:${this.route.id}/${page}`) b.setAttribute('aria-current', 'location');
      else b.removeAttribute('aria-current');
    }
  }

  /** Opens the page a card's or chat's button names a setting of, at that setting. */
  focusUsercard(key: string): void {
    if (key.startsWith('history.') || key === 'chat.scrollback') this.jumpTo('chat', 'history', false);
    else this.jumpTo('users', 'usercard', false);
    const row = [...this.content.querySelectorAll<HTMLElement>('[data-setting]')].find(n => n.dataset.setting === key);
    if (!row) return;
    const focus = row.querySelector<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]') ?? row;
    if (focus === row) row.tabIndex = -1;
    focus.focus({preventScroll:true});
    const center = () => {
      if (!row.isConnected) return;
      const rect = row.getBoundingClientRect();
      const view = this.content.getBoundingClientRect();
      this.content.scrollTop += rect.top - view.top - (view.height - rect.height) / 2;
    };
    center();
    row.closest('.sub-page')?.addEventListener('transitionend',center,{once:true});
  }

  jumpTo(category: string, page: string, smooth: boolean): void {
    const r = this.route;
    if (r.view !== 'category' || r.id !== category || this.query || !this.expanded.has(category)) {
      this.expanded.add(category);
      this.route = { view: 'category', id: category, page };
      this.query = '';
      this.search.value = '';
      this.render();
    }
    const target = this.content.querySelector<HTMLElement>(`#${subId(category, page)}`);
    if (!target) return;
    // Going to a folded sub-page opens it.
    if (this.folded.has(`${category}/${page}`)) this.fold(target, `${category}/${page}`, false);
    this.mark(page);
    if (this.jumping) clearTimeout(this.jumping);
    const top = target.offsetTop;
    const behavior = smooth && !reduced(this.env.doc) ? 'smooth' : 'auto';
    if (behavior === 'smooth' && typeof this.content.scrollTo === 'function') {
      this.jumping = setTimeout(() => {
        this.jumping = null;
        this.spy();
      }, 700);
      this.content.scrollTo({ top, behavior });
    } else {
      this.content.scrollTop = top;
    }
    target.querySelector<HTMLElement>('.sub-head .fold')?.focus({ preventScroll: true });
  }

  // --- Content -------------------------------------------------------------------------------

  /** Gives each focusable control a stable name, so focus survives a redraw. */
  private nameControls(root: Element, prefix: string) {
    root.querySelectorAll<HTMLElement>('button, input, select, a[href], [tabindex]').forEach((c, i) => (c.dataset.fk = `${prefix}#${i}`));
  }

  private resetButton(c: Category, s: Section): HTMLElement | null {
    if (isDefault(this.settings, s)) return null;
    const r = button('Reset', 'link', () => {
      const before = this.settings;
      void applyAndGiveBack(this.ctx(), (now) => resetSection(now, s));
      // Undo puts back this section only; changes made elsewhere since stay.
      this.toast(`${s.title} is back to the defaults.`, () => void applyAndGiveBack(this.ctx(), (now) => restoreSection(now, s, before)));
    });
    r.setAttribute('aria-label', `Reset ${s.title} to the defaults`);
    r.dataset.fk = `reset:${c.id}:${s.title}`;
    return r;
  }

  /** A section's items: switches, choices and numbers in a row share one panel; lists and the rest stand alone. */
  private stack(c: Category, s: Section, items: Item[]): HTMLElement {
    const ctx = this.ctx();
    const stack = el('div', { className: 'stack' });
    let panel: HTMLElement | null = null;
    items.forEach((item, i) => {
      const node = itemNode(ctx, item);
      // A list named like its section needs no name of its own.
      if (item.kind === 'names' && item.label === s.title) node.querySelector('.name')?.remove();
      if ('key' in item) node.dataset.setting = item.key;
      this.nameControls(node, `${c.id}:${s.title}:${'key' in item ? item.key : `${item.kind}${i}`}`);
      if (item.kind === 'toggle' || item.kind === 'choice' || item.kind === 'color' || item.kind === 'number' || item.kind === 'link' || item.kind === 'flags') {
        if (!panel) stack.append((panel = el('div', { className: 'panel' })));
        panel.append(node);
      } else {
        panel = null;
        stack.append(node);
      }
    });
    return stack;
  }

  /** `under` is the sticky head of a section with the same name: no second heading, Reset goes up there. */
  private sectionNode(c: Category, s: Section, items: Item[], title: string, under?: HTMLElement): HTMLElement {
    const sec = el('section', { className: 'section' });
    const head = under ?? el('div', { className: 'section-head' }, el('h3', { className: 'label' }, title));
    const reset = this.resetButton(c, s);
    if (reset) head.append(reset);
    if (!under) sec.append(head);
    if (s.hint) sec.append(el('p', { className: 'hint' }, s.hint));
    sec.append(this.stack(c, s, items));
    return sec;
  }

  /** Folds one sub-page shut or open, and remembers it. */
  private fold(node: HTMLElement, key: string, shut: boolean, save = true): void {
    if (shut) this.folded.add(key);
    else this.folded.delete(key);
    node.toggleAttribute('data-closed', shut);
    node.querySelector<HTMLElement>('.fold-body')!.inert = shut;
    node.querySelector('.fold')?.setAttribute('aria-expanded', String(!shut));
    if (!save) return;
    const toggle = this.content.querySelector<HTMLButtonElement>('.fold-all');
    if (toggle) toggle.textContent = this.content.querySelector('.sub-page:not([data-closed])') ? 'Collapse all' : 'Expand all';
    void this.env.storage.local.set({ [FOLDED_KEY]: [...this.folded] }).catch(() => {});
    this.spySoon();
  }

  /** One sub-page: a sticky head that folds it, then its sections. A sub-page of one section puts that section's Reset in the head. */
  private subPageNode(c: Category, p: SubPage): HTMLElement {
    const key = `${c.id}/${p.id}`;
    const h2 = el('h2', {}, p.title);
    const fold = el('button', { type: 'button', className: 'fold' }, icon(CHEVRON), h2);
    fold.dataset.fk = `fold:${key}`;
    fold.setAttribute('aria-expanded', String(!this.folded.has(key)));
    const head = el('div', { className: 'sub-head' }, fold);
    const node = el('section', { className: 'sub-page', id: subId(c.id, p.id) }, head);
    fold.addEventListener('click', () => this.fold(node, key, !this.folded.has(key)));
    node.toggleAttribute('data-closed', this.folded.has(key));
    node.dataset.page = p.id;
    node.setAttribute('aria-labelledby', (h2.id = `${subId(c.id, p.id)}-title`));
    const body = el('div', { className: 'fold-body' });
    body.inert = this.folded.has(key);
    node.append(el('div', { className: 'fold-track' }, body));
    if (p.hint) body.append(el('p', { className: 'hint' }, p.hint));
    const only = p.sections.length === 1 ? p.sections[0]! : null;
    if (only) {
      const reset = this.resetButton(c, only);
      if (reset) head.append(reset);
      if (only.hint) body.append(el('p', { className: 'hint' }, only.hint));
      body.append(this.stack(c, only, only.items));
    } else {
      for (const s of p.sections) body.append(this.sectionNode(c, s, s.items, s.title, s.title === p.title ? head : undefined));
    }
    return node;
  }

  private viewHead(title: string, hint: string): HTMLElement {
    return el('header', { className: 'view-head' }, el('h1', { tabIndex: -1 }, title), el('p', { className: 'hint' }, hint));
  }

  private categoryView(c: Category): HTMLElement[] {
    const header = this.viewHead(c.title, c.hint);
    const pages = c.pages.map((p) => this.subPageNode(c, p));
    if (pages.length > 1) {
      const anyOpen = () => pages.some(p => !p.hasAttribute('data-closed'));
      const toggle = el('button', { type: 'button', className: 'link fold-all' }, anyOpen() ? 'Collapse all' : 'Expand all');
      toggle.addEventListener('click', () => {
        const shut = anyOpen();
        pages.forEach((node, i) => this.fold(node, `${c.id}/${c.pages[i]!.id}`, shut, i === pages.length - 1));
      });
      header.prepend(toggle);
    }
    return [header, ...pages];
  }

  private searchView(): HTMLElement[] {
    const q = this.query.trim();
    const groups = groupHits(search(CATEGORIES, q));
    const news = wantsChangelog(q)
      ? [el('div', { className: 'panel' }, field('Changelog', 'What changed, newest first.', button('Open changelog', 'btn', () => this.go({ view: 'changelog' }, true))))]
      : [];
    if (news.length) this.nameControls(news[0]!, 'search:changelog');
    if (!groups.length && !news.length) return [this.viewHead('Search', ''), el('p', { className: 'empty' }, `Nothing matches “${q}”. Try a shorter word.`)];
    return [
      this.viewHead('Search', `Settings matching “${q}”.`),
      ...news,
      ...groups.map(({ category, hits }) => {
        const h2 = el('h2', {}, category.title);
        const node = el('section', { className: 'sub-page' }, el('div', { className: 'sub-head' }, h2));
        for (const h of hits) node.append(this.sectionNode(category, h.section, h.items, h.page.title === h.section.title ? h.section.title : `${h.page.title} · ${h.section.title}`));
        return node;
      }),
    ];
  }

  private homeView(): HTMLElement[] {
    const ctx = this.ctx();
    const s = this.settings;
    const here = this.env.channel();
    const channel = el('div', { className: 'panel' });
    if (here) {
      const [platform, login] = here.split(':');
      channel.append(
        toggle(`On in ${login}’s chat`, !s.disabledChannels.includes(here), (on) => {
          const next = setChannel(this.settings, here, on);
          if (next === this.settings) return void (this.toast(`cyex.tv is already off in ${MAX_CHANNELS} channels. Turn one back on first.`), this.render());
          void ctx.update(next);
        }, platform === 'kick' ? 'Kick' : 'Twitch'),
      );
    } else channel.append(el('p', { className: 'hint pad' }, 'Open this on a Twitch or Kick channel to turn cyex.tv on or off there.'));

    const ext = (href: string, text: string) => el('a', { className: 'btn', href, target: '_blank', rel: 'noreferrer' }, text);
    const backup = button('Open backup', 'btn', () => this.go({ view: 'category', id: 'extension', page: 'backup' }));
    const links = el(
      'div',
      { className: 'panel' },
      field('cyex.tv', 'Emotes, badges and your account.', ext(WEBSITE, 'Open cyex.tv')),
      field('Emote browser', 'Find emotes for your channel.', ext(EMOTE_BROWSER, 'Browse emotes')),
      field('Settings backup', 'Save your settings to a file, or load one.', backup),
    );
    const community = el(
      'div',
      { className: 'panel' },
      field('Discord', 'Talk to us, get help and share ideas.', ext(DISCORD, 'Join Discord')),
      field('X', 'News about cyex.tv.', ext(X, 'Open X')),
    );
    const about = el(
      'div',
      { className: 'panel' },
      field('Help', 'Common questions, answered.', ext(HELP, 'Open help')),
      field('Privacy', 'What happens with your data.', ext(PRIVACY, 'Read policy')),
      field('Source code', 'Free and open source.', ext(SOURCE, 'Open GitHub')),
      field('Report a problem', 'Bugs and ideas, on GitHub.', ext(ISSUES, 'Open issues')),
    );

    const latest = CHANGELOG[0];
    const news = el('div', { className: 'block' });
    if (latest) {
      news.append(
        el('div', { className: 'text' }, el('span', { className: 'name' }, `Version ${latest.version}`), el('span', { className: 'hint' }, latest.date)),
        el('ul', { className: 'changes' }, ...latest.items.slice(0, 3).map((t) => el('li', {}, t))),
        button('All changes', 'link', () => this.go({ view: 'changelog' }, true)),
      );
    }

    const compat = el(
      'div',
      { className: 'panel' },
      field('Other extensions', compatSummary(this.env.others ? this.env.others() : null, s), button('Compatibility', 'btn', () => this.go({ view: 'category', id: 'extension', page: 'compat' }))),
    );

    const setup = el('div', { className: 'panel' }, field('Setup', 'Go through the first steps again.', pageLink(ctx, 'onboarding.html', 'Run setup again')));

    const part = (title: string, hint: string | null, ...body: HTMLElement[]) => {
      const sec = el('section', { className: 'section' }, el('div', { className: 'section-head' }, el('h2', { className: 'label' }, title)));
      if (hint) sec.append(el('p', { className: 'hint' }, hint));
      sec.append(el('div', { className: 'stack' }, ...body));
      return sec;
    };
    const parts = [
      part('This channel', null, channel),
      part('Emote providers', 'For their order and badges, see Emotes and badges.', providers(ctx, false)),
      part('Compatibility', null, compat),
      part('Links', null, links),
      part('Community', null, community),
      part('Help and about', null, about),
      part('What’s new', null, news),
      part('Setup', null, setup),
    ];
    parts.forEach((p, i) => this.nameControls(p, `home:${i}`));
    return [
      this.viewHead('Home', `Version ${this.env.version}`),
      el('section', { className: 'sub-page home' }, ...parts),
      el('p', { className: 'fine' }, 'Changes save by themselves, in your browser and its sync. Not affiliated with Twitch, Kick, 7TV, BetterTTV or FrankerFaceZ.'),
    ];
  }

  private changelogView(): HTMLElement[] {
    return [
      this.viewHead('Changelog', 'What changed, newest first.'),
      ...CHANGELOG.map((e) => {
        const h2 = el('h2', {}, `Version ${e.version}`);
        return el('section', { className: 'sub-page' }, el('div', { className: 'sub-head' }, h2, el('span', { className: 'hint date' }, e.date)), el('ul', { className: 'changes block' }, ...e.items.map((t) => el('li', {}, t))));
      }),
    ];
  }

  private viewKey(): string {
    const r = this.route;
    return this.query.trim() ? `search:${this.query.trim()}` : r.view === 'category' ? `category:${r.id}` : r.view;
  }

  render(): void {
    if (!this.ready) return;
    const root = this.env.root;
    const active = root.activeElement as HTMLElement | null;
    const focused = active?.dataset?.fk;
    // A text field with typing that isn't saved yet (it saves when it loses focus) is kept as it is:
    // the rest is redrawn around it, so a change from elsewhere never wipes what is typed.
    const unsaved = (i: HTMLInputElement) => i.dataset.base !== undefined && i.value !== i.dataset.base;
    const field = active instanceof HTMLInputElement && active.type === 'text' && this.content.contains(active) ? active : null;
    // A new entry of several fields is saved once all are filled in: its row stays whole.
    const newRow = field?.closest('.rule.new') ?? null;
    const typing = field && (unsaved(field) || (newRow && [...newRow.querySelectorAll('input')].some(unsaved))) ? field : null;
    const caret = typing ? [typing.selectionStart, typing.selectionEnd] : null;
    const key = this.viewKey();
    const same = key === this.drawnView;
    const scroll = this.content.scrollTop;

    const r = this.route;
    const category = r.view === 'category' ? findCategory(r.id) : undefined;
    if (r.view === 'category' && !category) this.route = { view: 'home' };
    if (!same) this.inView = category?.pages[0]?.id ?? null;
    this.renderRail();
    const view = this.query.trim() ? this.searchView() : category ? this.categoryView(category) : this.route.view === 'changelog' ? this.changelogView() : this.homeView();
    this.content.replaceChildren(...view);
    this.drawnView = key;
    if (same) this.content.scrollTop = scroll;
    else this.content.scrollTop = 0;

    if (typing) {
      const fields = [...this.content.querySelectorAll<HTMLInputElement>('[data-fk]')];
      const there = fields.find((e) => e.dataset.fk === typing.dataset.fk && e.getAttribute('aria-label') === typing.getAttribute('aria-label'));
      // Another entry has its place now (one came or went above it): it goes with its own.
      const moved = there?.dataset.base !== typing.dataset.base && typing.dataset.base ? fields.find((e) => e.dataset.base === typing.dataset.base && e.placeholder === typing.placeholder) : null;
      const fresh = moved ?? there;
      if (fresh) {
        const freshRow = newRow && fresh.closest('.rule.new');
        if (freshRow) freshRow.replaceWith(newRow);
        else {
          typing.setAttribute('aria-label', fresh.getAttribute('aria-label') ?? '');
          fresh.replaceWith(typing);
        }
        typing.focus();
        if (caret?.[0] != null && caret[1] != null) typing.setSelectionRange(caret[0], caret[1]);
      }
    } else if (focused) [...this.element.querySelectorAll<HTMLElement>('[data-fk]')].find((e) => e.dataset.fk === focused)?.focus({ preventScroll: true });
  }
}
