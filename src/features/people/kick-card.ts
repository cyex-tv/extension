// Kick's user card (`#user-identity`, a fixed panel left of chat): banner on top, the avatar
// centred and overlapping it, the name centred under it, Kick's badge row, its facts grid
// ("Joined", "Followed") and Follow / Mute. Every Kick card selector lives here. Kick's parts are
// only marked (`data-cyextv-kc`) and decorated, never moved or replaced; ours go next to them.
import { slimScroll } from '../../ui/scrollbar';
import type { CardShape } from './card-header';
import type { CardBadge, Facts, FactsHooks } from './card-facts';
import type { CardSettings } from '../tools-settings';
import { type KickUser, ago, count } from './card-data';
import { day, hm } from './card-logs';

const MARK = 'data-cyextv-kc';
const AGE = 'data-cyextv-age';
/** Kick's card on a phone-width page: a sheet that Kick sizes, scrolls and drags itself. */
const SHEET = '[data-vaul-drawer]';

export type KickParts = {
  card: HTMLElement;
  /** The rounded surface holding everything (`bg-surface-bg-default`). */
  panel: HTMLElement;
  banner: HTMLElement | null;
  avatar: HTMLElement | null;
  name: HTMLAnchorElement | null;
  badges: HTMLElement | null;
  grid: HTMLElement | null;
  actions: HTMLElement | null;
};

const first = <T extends Element = HTMLElement>(scope: ParentNode, selectors: readonly string[]): T | null => {
  for (const s of selectors) {
    try {
      for (const e of scope.querySelectorAll<T>(s)) if (!e.closest('[data-cyextv]')) return e;
    } catch {
      /* Not this browser's syntax. */
    }
  }
  return null;
};

// Most stable first; the Tailwind classes are what was seen live (2026/12/22).
const NAME = ['a[title][href*="kick.com/"]', 'a[title][href^="/"]', 'a.text-xl[title]', 'a[title]'];
const BADGE_ITEM = '[data-testid^="identity-badge-"]';
const ACTION = 'button[aria-label="Follow" i],button[aria-label="Unfollow" i],button[aria-label="Mute" i],button[aria-label="Unmute" i]';
const LABELS = /^(joined|followed|following since|subscribed|sub(?:scriber)?(?: for)?|gifted)$/i;

/** Finds Kick's parts of the card; each with a fallback, as Kick's classes change. */
export function kickParts(card: Element): KickParts {
  const root = card as HTMLElement;
  const name = first<HTMLAnchorElement>(root, NAME);
  const panel = first(root, [':scope > div > div.bg-surface-bg-default', ':scope > div > div[class*="bg-surface-bg"]', ':scope div.rounded.bg-surface-bg-default']) ??
    (name?.closest<HTMLElement>('[class*="bg-surface-bg"]') ?? null) ?? (root.firstElementChild as HTMLElement | null) ?? root;
  const close = first(panel, ['button[aria-label="Close" i]']);
  const banner = first(panel, ['[class*="aspect-[304/107]"]', '[class*="aspect-["]:has(> img)']) ??
    (first<HTMLImageElement>(panel, ['img[src*="banner" i]'])?.parentElement ?? null) ??
    (close && close.parentElement !== panel ? close.parentElement : null);
  const picture = first<HTMLImageElement>(panel, ['img[src*="/profile_image/"]']) ??
    [...panel.querySelectorAll('img')].find((i) => !!name?.title && i.alt === name.title && !banner?.contains(i)) ?? null;
  const avatar = first(panel, ['[class*="rounded-full"][class*="size-16"]:has(> img)']) ??
    (picture && picture.parentElement !== panel && !banner?.contains(picture) ? picture.parentElement : null) ??
    (picture?.parentElement && picture.parentElement !== banner ? picture.parentElement : null);
  const badge = first(panel, [BADGE_ITEM]);
  const badges = (badge?.parentElement as HTMLElement | null | undefined) ?? first<HTMLElement>(panel, ['div.flex-wrap.justify-center:has(img,svg)']);
  let grid = first(panel, ['div.grid.auto-cols-fr', 'div.grid.grid-flow-col']);
  if (!grid) {
    // A grid of label + value cells, found from a known label.
    const label = [...panel.querySelectorAll('span')].find((s) => LABELS.test(s.textContent?.trim() ?? '') && !s.closest('[data-cyextv]'));
    grid = label?.parentElement?.parentElement ?? null;
  }
  const action = first(panel, [ACTION]);
  let actions: HTMLElement | null = null;
  if (action) {
    const all = [...panel.querySelectorAll(ACTION)];
    actions = action.parentElement;
    while (actions && actions !== panel && !all.every((a) => actions!.contains(a))) actions = actions.parentElement;
    if (actions === panel) actions = action.parentElement;
  }
  return { card: root, panel, banner, avatar, name, badges, grid, actions };
}

/** The card's person's Kick slug, from the name link (`https://kick.com/{slug}`), lower case. */
export function kickSlug(parts: Pick<KickParts, 'name'>): string | null {
  const href = parts.name?.getAttribute('href') ?? '';
  let path = href;
  try {
    path = new URL(href, 'https://kick.com').pathname;
  } catch {
    return null;
  }
  const slug = path.split('/').filter(Boolean);
  return slug.length === 1 && /^[a-z0-9_-]{1,40}$/i.test(slug[0]!) ? slug[0]!.toLowerCase() : null;
}

/** Kick's facts grid: each cell's label (lower case) and its value element. */
export function nativeCells(grid: Element | null): Map<string, HTMLElement> {
  const cells = new Map<string, HTMLElement>();
  if (!grid) return cells;
  for (const cell of grid.children) {
    const spans = [...cell.querySelectorAll<HTMLElement>('span,p')].filter((s) => !s.childElementCount || s.hasAttribute(AGE));
    const label = spans[0]?.textContent?.trim().toLowerCase();
    const value = spans[1];
    if (label && value && label.length <= 30) cells.set(label, value);
  }
  return cells;
}

const cellFor = (cells: Map<string, HTMLElement>, re: RegExp) => {
  for (const [label, value] of cells) if (re.test(label)) return value;
  return null;
};
const JOINED = /^joined|^created|^account/;
const FOLLOWED = /^follow/;
const SUBBED = /^sub/;

/** The card's shape for the header layer: our toolbar on the banner, the drag moves `#user-identity`. */
export function kickShape(card: HTMLElement, parts: KickParts): CardShape {
  const banner = parts.banner ?? parts.panel;
  const name = () => (parts.name?.isConnected ? parts.name : (parts.name = first<HTMLAnchorElement>(card, NAME)));
  return {
    platform: 'kick',
    banner,
    layer: card.matches(SHEET) ? null : card,
    card: () => card,
    avatar: () => (parts.avatar?.isConnected ? parts.avatar : (parts.avatar = kickParts(card).avatar)),
    name,
    place(copy, identity) {
      const link = name();
      if (!link?.parentElement) {
        if (!identity.isConnected) banner.after(identity);
        if (!identity.contains(copy)) identity.append(copy);
        return;
      }
      // A wrapper holding just the name becomes a centred line with the copy button; else the
      // copy button leads our identity row under the name.
      const line = link.parentElement;
      const own = [...line.children].every((c) => c === link || c === copy);
      if (own) {
        line.setAttribute(MARK, 'nameline');
        if (link.nextElementSibling !== copy) link.after(copy);
        if (line.nextElementSibling !== identity) line.after(identity);
      } else if (centredColumn(line)) {
        // Name and badges stacked in one block: it wraps instead, so the copy button fits beside the name.
        line.setAttribute(MARK, 'namestack');
        if (link.nextElementSibling !== copy) link.after(copy);
        if (copy.nextElementSibling !== identity) copy.after(identity);
      } else {
        if (!identity.contains(copy)) identity.append(copy);
        if (link.nextElementSibling !== identity) link.after(identity);
      }
    },
    switchHost: () => (parts.avatar?.isConnected ? parts.avatar : null),
  };
}

/** Kick's block of centred rows (ours once marked: its direction is then changed by our styles). */
function centredColumn(el: Element): boolean {
  if (el.getAttribute(MARK) === 'namestack') return true;
  const look = el.ownerDocument.defaultView?.getComputedStyle(el);
  return look?.display === 'flex' && look.flexDirection === 'column' && look.alignItems === 'center';
}

/** Marks Kick's parts for our styles and adds the account and follow ages to its own cells. */
export function markKick(parts: KickParts, f: Facts, now: number): void {
  const mark = (el: Element | null, what: string) => {
    if (el && el.getAttribute(MARK) !== what) el.setAttribute(MARK, what);
  };
  mark(parts.card, 'card');
  if (parts.panel !== parts.card) mark(parts.panel, 'panel');
  // The card scrolls inside the room below its top, so its end is never past the window's. The
  // card, not the panel in it: Kick's header (the skin's frame) reaches past the panel's edges.
  // (Dragging keeps the whole card inside the window, so a later move never needs more.)
  const win = parts.card.ownerDocument.defaultView;
  if (win && !parts.card.matches(SHEET)) {
    const room = `${Math.max(200, Math.floor(win.innerHeight - parts.card.getBoundingClientRect().top - 8))}px`;
    if (parts.card.style.getPropertyValue('--cx-room') !== room) parts.card.style.setProperty('--cx-room', room);
  }
  mark(parts.banner, 'banner');
  mark(parts.avatar, 'avatar');
  mark(parts.badges, 'badges');
  mark(parts.grid, 'grid');
  mark(parts.actions, 'actions');
  const cells = nativeCells(parts.grid);
  f.nativeCells = [...cells.keys()];
  const user = f.kick?.state === 'ok' ? f.kick.value : null;
  const age = (value: HTMLElement | null, at: number | null) => {
    if (!value) return;
    // Kick's own date ("Apr 18, 2023") when its answer isn't here.
    const when = at ?? Date.parse(value.textContent?.trim() ?? '');
    if (!Number.isFinite(when) || when > now + 86_400_000) {
      // The card may have shown someone else before.
      if (value.hasAttribute(AGE)) value.removeAttribute('title');
      value.removeAttribute(AGE);
      return;
    }
    const text = ago(when, now);
    if (value.getAttribute(AGE) !== text) value.setAttribute(AGE, text);
    const title = `${day(when)} ${hm(when)} · ${text} ago`;
    if (value.title !== title) value.title = title;
  };
  age(cellFor(cells, JOINED), user?.createdAt ?? null);
  age(cellFor(cells, FOLLOWED), user?.followingSince ?? null);
}

/** Takes our marks and ages off Kick's card. */
export function unmarkKick(doc: Document): void {
  for (const el of doc.querySelectorAll<HTMLElement>(`[${MARK}]`)) {
    el.removeAttribute(MARK);
    el.style.removeProperty('--cx-room');
  }
  for (const el of doc.querySelectorAll<HTMLElement>(`[${AGE}]`)) {
    el.removeAttribute(AGE);
    el.removeAttribute('title');
  }
}

/** Kick's own badge pictures on the card (their keys, to leave out of ours). */
export function kickCardBadges(parts: KickParts): string[] {
  const keys: string[] = [];
  for (const img of parts.badges?.querySelectorAll<HTMLImageElement>('img[src]') ?? []) {
    if (!img.closest('[data-cyextv]')) keys.push(img.src.split('?')[0]!);
  }
  return keys;
}

const ROLE_TAGS: Record<string, string> = { broadcaster: 'Owner', moderator: 'Mod', vip: 'VIP', og: 'OG', founder: 'Founder', staff: 'Staff', verified: 'Verified' };

/** Roles for the header: from Kick's answer, else what the page script read off their line. */
export function kickRoles(f: Facts): string[] {
  const user = f.kick?.state === 'ok' ? f.kick.value : null;
  const roles: string[] = [];
  const add = (on: boolean | undefined, label: string) => { if (on && !roles.includes(label)) roles.push(label); };
  add(user?.staff, 'Staff');
  add(user?.owner, 'Owner');
  add(user?.moderator, 'Mod');
  for (const b of user?.badges ?? []) add(true, ROLE_TAGS[b.type] ?? '');
  for (const t of f.localRoles ?? []) add(true, t);
  add(user?.banned, 'Banned');
  return roles.filter(Boolean).slice(0, 6);
}

const el = <K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function btn(doc: Document, text: string, onclick: (b: HTMLButtonElement) => void, cls: string, label?: string): HTMLButtonElement {
  const b = el(doc, 'button', cls, text);
  b.type = 'button';
  if (label) {
    b.title = label;
    b.setAttribute('aria-label', label);
  }
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onclick(b);
  });
  return b;
}

const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

/**
 * (Re)draws our facts on Kick's card: what Kick's own grid doesn't show (their id with copy,
 * chat color, sub months, and account or follow age when Kick has no cell for them), our
 * providers' badges and the user's own buttons. Roles go to the header.
 */
export function fillKickFacts(root: HTMLElement, f: Facts, c: CardSettings, hooks: FactsHooks, nativeBadges: string[]): void {
  const doc = root.ownerDocument;
  const s = c.show;
  const parts: HTMLElement[] = [];
  const user: KickUser | null = f.kick?.state === 'ok' ? f.kick.value : null;
  const native = new Set(f.nativeCells ?? []);
  const has = (re: RegExp) => [...native].some((l) => re.test(l));

  const roles = kickRoles(f);
  if (s.chips && roles.length) {
    const chips = el(doc, 'div', 'cyextv-cf-chips');
    for (const r of roles) chips.append(el(doc, 'span', 'cyextv-cf-chip', r));
    parts.push(chips);
  }

  // Our providers' badges (7TV, cyex.tv and the rest); Kick's own are in its row already.
  if (s.badges) {
    const known = new Set(nativeBadges);
    const row = el(doc, 'div', 'cyextv-cf-badges');
    const seen = new Set<string>();
    for (const b of f.badges as CardBadge[]) {
      const key = b.src.split('?')[0]!;
      if (known.has(key) || seen.has(key)) continue;
      seen.add(key);
      const img = el(doc, 'img', '');
      img.src = b.src;
      img.alt = b.alt;
      img.decoding = 'async';
      row.append(img);
    }
    if (row.childNodes.length) parts.push(row);
  }

  const grid = el(doc, 'div', 'cyextv-cf-grid');
  const fact = (key: string, ...value: (Node | string)[]) => {
    const v = el(doc, 'span', 'cyextv-cf-val');
    v.append(...value);
    grid.append(el(doc, 'span', 'cyextv-cf-key', key), v);
    return v;
  };
  const copy = (what: string, value: string) => btn(doc, 'Copy', (b) => hooks.copy(value, b), 'cyextv-cf-btn cyextv-cf-mini', `Copy ${what}`);
  if (s.userId && f.id) fact('User ID', f.id, copy('user ID', f.id));
  if (s.chatColor && f.color) {
    const sw = el(doc, 'span', 'cyextv-cf-swatch');
    sw.style.background = f.color;
    fact('Chat color', sw, f.color, copy('chat color', f.color));
  }
  if (user) {
    const when = (ms: number) => `${day(ms)} ${hm(ms)} · ${ago(ms, hooks.now)} ago`;
    if (s.created && user.createdAt !== null && !has(JOINED)) fact('Created', `${day(user.createdAt)} (${ago(user.createdAt, hooks.now)})`).title = when(user.createdAt);
    if (!f.self) {
      if (s.sub && !has(SUBBED)) fact('Sub', user.subMonths ? months(user.subMonths) : 'Not subscribed');
      if (s.followAge && !has(FOLLOWED)) {
        const v = fact('Follows', user.followingSince !== null ? `since ${day(user.followingSince)} (${ago(user.followingSince, hooks.now)})` : 'Not following');
        if (user.followingSince !== null) v.title = when(user.followingSince);
      }
    }
    const gifts = user.badges.find((b) => b.type === 'sub_gifter' && b.count);
    if (s.gifter && gifts?.count) fact('Gifted', `${count(gifts.count)} sub${gifts.count === 1 ? '' : 's'}`);
  }
  if (grid.childNodes.length) parts.push(grid);

  if (f.kick?.state === 'loading') {
    const n = el(doc, 'div', 'cyextv-cf-note', 'Looking them up…');
    n.setAttribute('role', 'status');
    parts.push(n);
  }

  const buttons = el(doc, 'div', 'cyextv-cf-buttons');
  for (const b of c.buttons) buttons.append(btn(doc, b.label, () => hooks.run(b), 'cyextv-cf-btn', b.command));
  if (buttons.childNodes.length) parts.push(buttons);

  root.replaceChildren(...parts);
  root.hidden = parts.length === 0;
}

/** A Kick chat line's badges as they were then: Kick's own pictures (SVGs kept as data URLs) and our providers'. */
export function kickLineBadges(message: Element, max = 12): { src: string; label: string }[] {
  const out: { src: string; label: string }[] = [];
  const name = message.querySelector('button[title]');
  const block = name?.parentElement;
  if (!block) return out;
  for (const item of block.querySelectorAll(':scope > div > div, :scope > .cyextv-badges > img, :scope > div > .cyextv-badges > img')) {
    const img = item instanceof HTMLImageElement ? item : item.querySelector('img');
    if (img) {
      const src = img.currentSrc || img.src;
      if (src.length <= 2048 && /^https:\/\//.test(src)) out.push({ src, label: (img.alt || img.title).slice(0, 100) });
    } else {
      const svg = item.querySelector('svg');
      const markup = svg ? new XMLSerializer().serializeToString(svg) : '';
      if (markup && markup.length <= 6000 && !/<script|\son\w+=|href=["']?(?!#)/i.test(markup)) {
        out.push({ src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup), label: (item.getAttribute('aria-label') ?? svg?.getAttribute('aria-label') ?? '').slice(0, 100) });
      }
    }
    if (out.length >= max) break;
  }
  return out;
}

const FOCUS = 'rgb(83 252 24)';
const SURFACE = 'rgb(24 27 31)';
const RAISED = 'rgb(35 39 43)';
const SUBTLE = 'rgb(169 173 181)';
const LINE = 'rgb(255 255 255 / .08)';
const ROUND = `html:not([data-cyextv-corners="sharp"])`;
const SHARP = `html[data-cyextv-corners="sharp"]`;
const K = `[${MARK}="card"]`;

/** Our layer on Kick's card, in Kick's dark surfaces; rounded by default, sharp on request. */
export const KICK_CSS = `
${K}:not(${SHEET}){max-height:min(82dvh,760px,var(--cx-room,82dvh));overflow-y:auto;overscroll-behavior:contain}${slimScroll(K)}
${K} [${MARK}="banner"]:not(.absolute,.fixed){position:relative}
${K}:not(${SHEET}) [${MARK}="banner"]{cursor:grab;touch-action:none}
${K}:not(${SHEET}) [${MARK}="banner"]:active{cursor:grabbing}
${K} [${MARK}="banner"] > .cyextv-tools{top:8px;bottom:auto;right:8px;gap:2px;padding:2px;background:rgb(9 11 15 / .72);backdrop-filter:blur(6px);box-shadow:0 0 0 1px ${LINE}}
/* Kick's Close sits at the card's top right, in the banner or above it: the tools keep clear of it. */
${K}:has(button[aria-label="Close" i]:not(.cyextv-tools *)) [${MARK}="banner"] > .cyextv-tools{right:48px}
${K} .cyextv-tools :is(button,a){width:24px;height:24px;color:#fff}
${K} .cyextv-tools :is(button,a):hover{background:rgb(255 255 255 / .1)}
${K} :is(.cyextv-tools :is(button,a),.cyextv-name-copy,.cyextv-pic-switch,.cyextv-cf-btn,.cyextv-uc-btn):focus-visible{outline:2px solid ${FOCUS};outline-offset:1px}
${K} [${MARK}="avatar"]{position:relative;overflow:visible}
${K} [${MARK}="avatar"] > img:not(.cyextv-picture){border-radius:inherit}
${K} [${MARK}="avatar"] .cyextv-picture{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:9999px;pointer-events:none}
${K} [${MARK}="avatar"] .cyextv-pic-switch{position:absolute;right:-2px;bottom:-2px;width:18px;height:18px;padding:0;background:${SURFACE};border:1px solid rgb(255 255 255 / .3);border-radius:9999px;color:#fff;z-index:2;font-size:10px}
${K} [${MARK}="avatar"] .cyextv-pic-switch svg{width:11px;height:11px}
${K} [${MARK}="avatar"] .cyextv-pic-switch::after{content:"";position:absolute;inset:-5px}
${K} [${MARK}="nameline"]{display:flex;align-items:center;justify-content:center;gap:4px;min-width:0;max-width:100%}
${K} [${MARK}="nameline"] > a{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${K} [${MARK}="namestack"]{flex-flow:row wrap;justify-content:center}
${K} [${MARK}="namestack"] > :not(a,.cyextv-name-copy){flex-basis:100%}
${K} [${MARK}="namestack"] > a{max-width:min(280px,calc(100% - 26px))}
${K} .cyextv-name-copy{flex:none;width:24px;height:24px;margin-block:-2px;color:${SUBTLE}}
${K} .cyextv-name-copy:hover{color:#fff;background:rgb(255 255 255 / .1)}
${K} a.cyextv-card-painted,${K}.cyextv-log-paint .cyextv-uc-name{background-image:var(--cx-art);background-size:var(--cx-size,cover);background-repeat:var(--cx-repeat,no-repeat);background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:var(--cx-ink);filter:var(--cx-shadow)}
${K} .cyextv-identity{flex-direction:row;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px;margin:0 auto;max-width:100%}
${K} [${MARK}="panel"] > .cyextv-identity{margin-top:-10px}
${K} .cyextv-card-roles{margin:0;flex-wrap:wrap;justify-content:center;gap:4px}
${K} .cyextv-card-roles .cyextv-cf-chip{font:600 11px/18px Inter,system-ui,sans-serif;background:${RAISED};color:#fff;border:1px solid ${LINE};padding:0 7px}
${K} .cyextv-paint-hint{margin:0;max-width:140px;font:600 11px/20px Inter,system-ui,sans-serif;padding:0 8px;box-shadow:inset 0 0 0 20px rgb(0 0 0 / .3),0 0 0 1px ${LINE}}
${K} [${MARK}="badges"]{gap:4px!important}
${K} [${MARK}="badges"] :is(img,svg){max-width:22px;max-height:22px}
${K} [${MARK}="badges"] .cyextv-cf-badges{display:contents}
${K} .cyextv-cf-badges{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
${K} .cyextv-cf-badges img{width:20px;height:20px;object-fit:contain}
${K} [${MARK}="grid"] [${AGE}]::after{content:attr(${AGE});display:block;font-size:11px;line-height:14px;color:${SUBTLE};opacity:.8}
${K} [data-cyextv-cardfacts]{border-top:1px solid ${LINE};padding:8px 4px 2px;color:#fff;font:13px/1.35 Inter,system-ui,sans-serif}
${K} [data-cyextv-cardfacts] .cyextv-cf-key{color:${SUBTLE};opacity:1}
${K} [data-cyextv-cardfacts] .cyextv-cf-note{color:${SUBTLE};opacity:1}
${K} :is([data-cyextv-cardfacts],[data-cyextv-usercard],[data-cyextv-usercard-notes]) .cyextv-cf-btn,${K} .cyextv-uc-btn{border-color:${LINE};background:rgb(255 255 255 / .04)}
${K} :is(.cyextv-cf-btn,.cyextv-uc-btn):hover{background:rgb(255 255 255 / .1)}
${K} [data-cyextv-usercard]{border-top:1px solid ${LINE};padding:8px 4px;color:#fff}
${K} [data-cyextv-usercard] .cyextv-uc-time{color:${SUBTLE};opacity:1}
/* Kick's own radii: 8px on groups, 4px on the controls in them. */
${ROUND} ${K} .cyextv-tools{border-radius:8px}
${ROUND} ${K} :is(.cyextv-tools :is(button,a),.cyextv-name-copy,.cyextv-cf-btn,.cyextv-uc-btn,.cyextv-uc-count,[data-cyextv-usercard-notes] :is(input,textarea,.cyextv-nc-clear)){border-radius:4px}
${ROUND} ${K} :is(.cyextv-cf-chip,.cyextv-paint-hint){border-radius:9999px}
${SHARP} ${K} :is(.cyextv-tools,.cyextv-tools :is(button,a),.cyextv-name-copy,.cyextv-cf-btn,.cyextv-uc-btn,.cyextv-uc-count,.cyextv-cf-chip,.cyextv-paint-hint){border-radius:3px}
${SHARP} ${K} [${MARK}="avatar"] .cyextv-pic-switch{border-radius:3px}
@media (prefers-reduced-motion:no-preference){${K} :is(.cyextv-tools :is(button,a),.cyextv-name-copy,.cyextv-cf-btn,.cyextv-uc-btn){transition:background-color .12s ease,color .12s ease}}
`;
