import { slimScroll } from '../../ui/scrollbar';
import { arrangeCard, cardBody } from './card-layout';
// More on the site's user card (Twitch), as cyex deck's usercard shows it, each item with its own
// switch (Settings > Users > Usercard): Staff / Partner / Affiliate and Verified bot chips, the
// 7TV or cyex.tv paint's name, every badge on their latest line, their user id and chat color
// with copy buttons, the 7TV profile, a way to follow where Twitch's card has no button, account
// age, followers, last live, sub status with who gifted it, follow age, roles in other channels,
// and buttons of your own. What the page already shows (their latest line) is read from it; the
// rest is asked of api.ivr.fi and roles.tv, each only once switched on (and granted), and of
// 7tv.io for the profile. Text goes in with textContent only.
import { watchCard } from './card-watch';
import { badgeHover } from './badge-hover';
import { CardHeader, HEADER_CSS, LAYER_CSS, markCardActions, twitchShape } from './card-header';
import { KICK_CSS, fillKickFacts, kickCardBadges, kickParts, kickShape, kickSlug, markKick, unmarkKick } from './kick-card';
import { type CardButton, type CardSettings, ivrNeeds } from '../tools-settings';
import { expandBody, expandTyped } from '../composer/commands';
import { type LocalLists, localLists } from '../composer/lists';
import { type Sender, chatSender, sayNotSent, sendOrSay } from '../moderation/send';
import type { Feature, FeatureContext } from '../types';
import {
  type IvrUser,
  readIvrUser,
  OTHER_ROLES,
  type OtherRole,
  type RoleCounts,
  type RolePage,
  type SubStatus,
  ago,
  count,
  ivrUser,
  roleCounts,
  rolePage,
  seventvProfile,
  subAge,
  subText,
  type KickFetch,
  type KickUser,
  kickUser,
} from './card-data';
import { day, hm } from './card-logs';

const ATTR = 'data-cyextv-cardfacts';
const BORDER = 'color-mix(in srgb, currentColor 15%, transparent)';
const TWITCH_CSS = `
${HEADER_CSS}
:is([data-a-target="viewer-card"],[data-test-selector="viewer-card"],.viewer-card):has(> [${ATTR}]){
  max-height:min(76dvh,660px);overflow-y:auto;overscroll-behavior:contain;
}
`;
const CSS = `
[${ATTR}][hidden]{display:none}
[${ATTR}]{color:inherit;font-size:13px;line-height:1.3;padding:7px 10px;border-top:1px solid ${BORDER};text-align:left;display:grid;gap:4px}
[${ATTR}] .cyextv-cf-chips,[${ATTR}] .cyextv-cf-badges,[${ATTR}] .cyextv-cf-buttons{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
[${ATTR}] .cyextv-cf-chip{padding:0 6px;border:1px solid ${BORDER};border-radius:var(--cx-r-c);line-height:18px;white-space:nowrap}
[${ATTR}] .cyextv-cf-badges img{height:16px;width:auto;max-width:28px;object-fit:contain}
[${ATTR}] .cyextv-cf-grid{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 12px;align-items:baseline;font-variant-numeric:tabular-nums}
[${ATTR}] .cyextv-cf-key{opacity:.75}
[${ATTR}] .cyextv-cf-buttons{margin-top:3px;gap:6px}
[${ATTR}] .cyextv-cf-buttons .cyextv-cf-btn{font-weight:500;font-size:12px;padding:2px 6px;background:color-mix(in srgb,currentColor 5%,transparent)}
[${ATTR}] .cyextv-cf-buttons .cyextv-cf-btn:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
[${ATTR}] .cyextv-cf-badges{gap:3px}
[${ATTR}] .cyextv-cf-val .cyextv-cf-mini[aria-expanded]{text-decoration:none;border:1px solid ${BORDER};padding:1px 5px;opacity:1}
[${ATTR}] .cyextv-cf-mini[aria-expanded=true]{background:color-mix(in srgb,currentColor 12%,transparent)}
@media (forced-colors:active){[${ATTR}] .cyextv-cf-mini[aria-expanded=true]{forced-color-adjust:none;background:Highlight;color:HighlightText}}
[${ATTR}] .cyextv-cf-val .cyextv-cf-mini:not([aria-expanded]){font-size:11px;text-decoration:none}
[${ATTR}] .cyextv-cf-val{min-width:0;overflow-wrap:anywhere;display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
[${ATTR}] .cyextv-cf-swatch{display:inline-block;width:10px;height:10px;border-radius:2px;border:1px solid ${BORDER};vertical-align:middle}
[${ATTR}] .cyextv-cf-note{opacity:.6}
[${ATTR}] .cyextv-cf-btn{font:inherit;color:inherit;background:transparent;border:1px solid ${BORDER};border-radius:var(--cx-r-c);padding:3px 8px;cursor:pointer;text-decoration:none;display:inline-block}
[${ATTR}] .cyextv-cf-btn:hover{background:color-mix(in srgb, currentColor 12%,transparent)}
/* Small to look at, 24px to press: the rows are that far apart. */
[${ATTR}] .cyextv-cf-mini{position:relative}
[${ATTR}] .cyextv-cf-mini::after{content:"";position:absolute;inset:-5px 0}
[${ATTR}] .cyextv-cf-btn:active{opacity:.6;transition:none}
[${ATTR}] .cyextv-cf-btn:focus-visible{outline:2px solid currentColor;outline-offset:2px}
[${ATTR}] .cyextv-cf-mini{border:0;padding:0 2px;text-decoration:underline;opacity:.75}
[${ATTR}] [data-role]::after{content:" ▾"}
[${ATTR}] [data-role][aria-expanded=true]::after{content:" ▴"}
[${ATTR}] .cyextv-cf-list a{display:block;padding:4px 7px;border-radius:var(--cx-r-c);color:inherit}
[${ATTR}] .cyextv-cf-list a:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
[${ATTR}] .cyextv-cf-list{max-height:120px;border:1px solid ${BORDER};border-radius:var(--cx-r-c);padding:3px;overflow-y:auto;overscroll-behavior:contain}${slimScroll(`[${ATTR}] .cyextv-cf-list`)}
[${ATTR}] .cyextv-cf-off{opacity:.5;text-decoration:line-through}
`;

/** A lookup's state: not asked (switched off), on its way, an answer, nothing known, or why not. */
export type Ask<T> = { state: 'off' } | { state: 'loading' } | { state: 'ok'; value: T } | { state: 'none' } | { state: 'error'; why: 'permission' | 'failed' };

export type CardBadge = { src: string; alt: string };

/** Everything the section draws for one person. */
export type Facts = {
  native?: IvrUser | null;
  localRoles?: string[];
  earned?: string[];
  toolbar?: boolean;
  login: string;
  /** The login was only guessed (see `Site.userCard`): no buttons of your own, no nickname or notes. */
  guessed?: boolean;
  channel: string | null;
  self: boolean;
  id: string | null;
  color: string | null;
  badges: CardBadge[];
  paint: string | null;
  followMissing: boolean;
  /** Twitch's own answer about the account: true while on its way, false once here (or given up on), unset when not asked. */
  waiting?: boolean;
  seventv: Ask<string>;
  ivr: Ask<IvrUser>;
  sub: Ask<SubStatus>;
  roles: Ask<RoleCounts>;
  /** The role whose channels are open, and that page. */
  rolesOpen: { role: OtherRole; page: Ask<RolePage> } | null;
  /** Kick: the slug in their profile link, Kick's own answer for this channel, its grid's labels. */
  slug?: string | null;
  kick?: Ask<KickUser>;
  nativeCells?: string[];
};

export type FactsHooks = {
  now: number;
  /** Copies; `from` (the button pressed) says so for a moment once it's done. */
  copy: (text: string, from?: HTMLElement) => void;
  run: (b: CardButton) => void;
  openRole: (role: OtherRole) => void;
  openSettings?: (key?: string) => void;
};

const ROLE_LABEL: Record<OtherRole, string> = { mod: 'Mod', vip: 'VIP', founder: 'Founder', artist: 'Artist' };

const el = <K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function btn(doc: Document, text: string, onclick: (b: HTMLButtonElement) => void, cls = 'cyextv-cf-btn', label?: string): HTMLButtonElement {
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

/** How long a copy button says "Copied". */
export const COPIED_MS = 1600;
/** A copy button says it worked: "Copied" in its label (and its text, for a text button) for a moment. */
export function copied(b: HTMLElement): void {
  if (b.hasAttribute('data-cyextv-copied')) return;
  const label = b.getAttribute('aria-label');
  const title = b.getAttribute('title');
  const text = b.children.length === 0 ? b.textContent : null;
  b.setAttribute('data-cyextv-copied', '');
  b.setAttribute('aria-label', 'Copied');
  if (title !== null) b.title = 'Copied';
  if (text !== null) b.textContent = 'Copied';
  b.ownerDocument.defaultView?.setTimeout(() => {
    b.removeAttribute('data-cyextv-copied');
    if (label === null) b.removeAttribute('aria-label');
    else b.setAttribute('aria-label', label);
    if (title !== null) b.title = title;
    if (text !== null) b.textContent = text;
  }, COPIED_MS);
}

function link(doc: Document, text: string, href: string, label: string): HTMLAnchorElement {
  const a = el(doc, 'a', 'cyextv-cf-btn', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noreferrer noopener';
  a.title = label;
  return a;
}

const WHY: Record<'permission' | 'failed', string> = { permission: 'needs your OK in the browser', failed: 'didn’t answer' };

/** (Re)draws the section for `f` under the settings `c`. */
export function fillFacts(root: HTMLElement, f: Facts, c: CardSettings, hooks: FactsHooks): void {
  const doc = root.ownerDocument;
  const s = c.show;
  const parts: HTMLElement[] = [];
  const user = f.ivr.state === 'ok' ? f.ivr.value : f.native;
  const partner = user?.partner || f.native?.partner || f.localRoles?.includes('Partner');
  const affiliate = !partner && (user?.affiliate || f.native?.affiliate || f.localRoles?.includes('Affiliate'));

  // Chips: Staff, Partner, Affiliate, Verified bot.
  const chips = el(doc, 'div', 'cyextv-cf-chips');
  if (s.chips) for (const [on, t] of [[user?.staff || f.localRoles?.includes('Staff'), 'Staff'], [partner, 'Partner'], [affiliate, 'Affiliate']] as const) if (on) chips.append(el(doc, 'span', 'cyextv-cf-chip', t));
  if (user && s.verifiedBot && user.verifiedBot) chips.append(el(doc, 'span', 'cyextv-cf-chip', 'Verified bot'));
  if (chips.childNodes.length) parts.push(chips);

  // Every badge on their latest line here, then their global ones Twitch lists.
  if (s.badges && (f.badges.length || user?.badges.length)) {
    const row = el(doc, 'div', 'cyextv-cf-badges');
    const seen = new Set(f.earned);
    for (const b of f.badges) {
      const key = badgeKey(b.src);
      if (seen.has(key)) continue;
      seen.add(key);
      const img = el(doc, 'img', '');
      img.src = b.src;
      img.alt = b.alt;
      img.decoding = 'async';
      row.append(img);
    }
    if (!f.badges.length && !f.earned?.length && user?.badges.length) row.append(el(doc, 'span', 'cyextv-cf-note', user.badges.join(', ')));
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

  // Rows on their way have their place from the start, so nothing moves when the answer comes;
  // one that never comes says so there.
  const asking = !!f.waiting || f.ivr.state === 'loading';
  const reserved = f.waiting !== undefined || f.ivr.state !== 'off';
  // Asking api.ivr.fi can help only where Twitch's own answer left something open.
  let offer = !!f.toolbar && !!hooks.openSettings && !c.ivr && !asking;
  const blank = (key: string, waits = asking) => {
    if (waits) return fact(key, el(doc, 'span', 'cyextv-cf-note', '…'));
    if (!offer) return fact(key, el(doc, 'span', 'cyextv-cf-note', '–'));
    offer = false;
    return fact(key, btn(doc, 'Enable account details', () => hooks.openSettings?.('card.ivr'), 'cyextv-cf-btn cyextv-cf-mini',
      'Turn on “Look people up on api.ivr.fi” for creation date, followers and last stream'));
  };

  if (s.paint && f.paint && !f.toolbar) fact('Paint', f.paint);
  if (s.userId && f.id) fact('User ID', f.id, copy('user ID', f.id));
  else if (s.userId && reserved) fact('User ID', el(doc, 'span', 'cyextv-cf-note', asking ? '…' : '–'));
  const color = f.color ?? user?.chatColor ?? null;
  if (s.chatColor && color) {
    const sw = el(doc, 'span', 'cyextv-cf-swatch');
    sw.style.background = color;
    fact('Chat color', sw, color, copy('chat color', color));
  } else if (s.chatColor && reserved) {
    if (asking) blank('Chat color');
    else fact('Chat color', el(doc, 'span', 'cyextv-cf-note', user ? 'Not set' : '–'));
  }
  if (user || reserved) {
    const when = (ms: number) => `${day(ms)} ${hm(ms)}`;
    if (s.created) {
      if (user && user.createdAt !== null) fact('Created', day(user.createdAt)).title = when(user.createdAt) + ' · ' + ago(user.createdAt, hooks.now) + ' ago';
      else blank('Created');
    }
    if (s.followers) {
      if (user && user.followers !== null) fact('Followers', count(user.followers)).title = count(user.followers) + ' followers on Twitch';
      else blank('Followers');
    }
    if (s.lastLive && user && user.lastLive !== null) {
      const at = user.lastLive;
      fact(user.live ? 'Live since' : 'Last live', day(at) + ', ' + hm(at)).title =
        [user.lastTitle, when(at), ago(at,hooks.now) + ' ago'].filter(Boolean).join('\n');
    } else if (s.lastLive) {
      if (user && !asking) fact('Last live', 'No recent stream found');
      else blank('Last live');
    }
  }
  const blankRow = (key: string, state: Ask<unknown>['state']) => fact(key, el(doc, 'span', 'cyextv-cf-note', state === 'loading' ? '…' : '–'));
  const sub = f.sub.state === 'ok' ? f.sub.value : null;
  if (sub && !f.self) {
    if (s.sub) fact('Sub', subText(sub, s.gifter));
    else if (s.gifter && sub.gift) fact('Gift from', sub.gifter ?? 'someone anonymous');
    if (s.followAge) fact('Follows', sub.followedAt !== null ? `since ${day(sub.followedAt)} (${ago(sub.followedAt, hooks.now)})` : 'Not following');
  } else if (!f.self && f.sub.state !== 'off') {
    if (s.sub) blankRow('Sub', f.sub.state);
    if (s.followAge) blankRow('Follows', f.sub.state);
  }
  if (f.roles.state === 'ok') {
    const counts = f.roles.value;
    const held = OTHER_ROLES.filter((r) => counts[r] > 0);
    if (held.length)
      fact(
        'Elsewhere',
        ...held.map((r) => {
          const open = f.rolesOpen?.role === r;
          const b = btn(doc, `${ROLE_LABEL[r]} in ${count(counts[r])}`, () => hooks.openRole(r), 'cyextv-cf-btn cyextv-cf-mini', `Channels where they are ${ROLE_LABEL[r]}, from roles.tv`);
          b.setAttribute('aria-expanded', String(open));
          b.dataset.role = r;
          if (open) b.setAttribute('aria-controls', 'cyextv-role-list');
          return b;
        }),
      );
    else fact('Elsewhere', el(doc, 'span', 'cyextv-cf-note', 'No roles found'));
  } else if (f.roles.state !== 'off') blankRow('Elsewhere', f.roles.state);
  if (grid.childNodes.length) parts.push(grid);

  const open = f.rolesOpen;
  if (open) {
    const list = el(doc, 'div', 'cyextv-cf-list');
    list.id = 'cyextv-role-list';
    if (open.page.state === 'loading') list.textContent = 'Looking on roles.tv…';
    else if (open.page.state === 'ok') {
      const p = open.page.value;
      p.channels.forEach((ch) => {
        const a = el(doc, 'a', ch.active ? '' : 'cyextv-cf-off', ch.name.toLowerCase() === ch.login ? ch.name : `${ch.name} (${ch.login})`);
        a.href = 'https://www.twitch.tv/' + encodeURIComponent(ch.login);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        if (!ch.active) a.title = 'Taken away since';
        list.append(a);
      });
      if (p.total > p.channels.length) list.append(` and ${count(p.total - p.channels.length)} more`);
      if (!p.channels.length) list.textContent = 'No channels listed';
    } else list.textContent = 'roles.tv didn’t answer.';
    parts.push(list);
  }

  root.setAttribute('aria-busy', String(asking || [f.sub, f.roles].some((a) => a.state === 'loading')));

  // Lookups that couldn't be made.
  const notes: string[] = [];
  let permission = false;
  for (const [ask, host] of [
    [f.ivr, 'api.ivr.fi'],
    [f.sub, 'api.ivr.fi'],
    [f.roles, 'roles.tv'],
  ] as const) {
    if (ask.state !== 'error') continue;
    const t = `${host} ${WHY[ask.why]}.`;
    if (!notes.includes(t)) notes.push(t);
    if (ask.why === 'permission') permission = true;
  }
  if (notes.length) {
    const n = el(doc, 'div', 'cyextv-cf-note', notes.join(' '));
    n.setAttribute('role', 'status');
    if (permission && hooks.openSettings) n.append(' ', btn(doc, 'Open settings', () => hooks.openSettings?.(notes.some(t => t.includes('api.ivr.fi')) ? 'card.ivr' : 'card.roles'), 'cyextv-cf-btn cyextv-cf-mini'));
    parts.push(n);
  }

  const buttons = el(doc, 'div', 'cyextv-cf-buttons');
  if (s.userId && !f.toolbar) buttons.append(btn(doc, 'Copy name', (b) => hooks.copy(f.login, b)));
  if (!f.toolbar && hooks.openSettings && (!c.ivr || !c.roles) && !permission) {
    buttons.append(btn(doc, c.roles ? 'Account details…' : 'Enable roles…', () => hooks.openSettings?.(c.roles ? 'card.ivr' : 'card.roles'), 'cyextv-cf-btn', 'Choose account details and roles in usercard settings'));
  }
  if (!f.toolbar && s.seventvProfile && f.seventv.state === 'ok') buttons.append(link(doc, '7TV profile', f.seventv.value, `${f.login} on 7TV`));
  if (s.follow && f.followMissing && !f.self) buttons.append(link(doc, 'Follow on their page', `https://www.twitch.tv/${f.login}`, 'Twitch’s card has no follow button here; their channel page does'));
  for (const b of c.buttons) buttons.append(btn(doc, b.label, () => hooks.run(b), 'cyextv-cf-btn', b.command));
  if (buttons.childNodes.length) parts.push(buttons);

  const focus = root.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.role : undefined;
  root.replaceChildren(...parts);
  if (focus) root.querySelector<HTMLElement>('[data-role="' + focus + '"]')?.focus({preventScroll:true});
  root.hidden = parts.length === 0;
}

const DIGITS = /^\d{1,20}$/;
function badgeKey(src: string) {
  return src.split('?')[0]!.replace(/(\/badges\/v1\/[^/]+)\/[124]$/, '$1')
    .replace('cdn.lilb.dev/', 'cdn.7tv.app/').replace(/\/[1-4]x(_static)?\.webp$/, '');
}
const SAFE_SRC = /^https:\/\/[^\s"'<>\\`]{1,2000}$/;

/** `rgb(1, 2, 3)` (or a hex) as `#010203`; null for anything see-through or odd. */
export function hexColor(css: string): string | null {
  const t = css.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  const m = /^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(t);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  return `#${[m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
}

/** What their latest line on the page says: id, colour, badges, paint. */
export function fromLine(ctx: Pick<FeatureContext, 'doc' | 'site'>, login: string): Pick<Facts, 'id' | 'color' | 'badges' | 'paint' | 'localRoles'> {
  const none = { id: null, color: null, badges: [], paint: null };
  const list = ctx.site.chatList(ctx.doc);
  if (!list) return none;
  const lines = ctx.site.messages(list);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i]!;
    if (ctx.site.login(m) !== login) continue;
    const sender = ctx.site.sender(m);
    const name = ctx.site.nameElement(m);
    const badges: CardBadge[] = [];
    // Kick's own badges are on Kick's card already: only our providers' are taken there.
    for (const img of m.querySelectorAll<HTMLImageElement>(ctx.site.platform === 'kick' ? '.cyextv-badges img' : 'img.chat-badge, [data-a-target="chat-badge"] img, .cyextv-badges img')) {
      const src = img.getAttribute('src') ?? '';
      const alt = (img.getAttribute('alt') ?? '').slice(0, 80);
      if (SAFE_SRC.test(src) && !badges.some((b) => b.src === src)) badges.push({ src, alt });
      if (badges.length >= 20) break;
    }
    const paint = name?.dataset.cyextvPaintName?.slice(0, 80) ?? null;
    // A paint owns the colour then: the site's own colour is under it, else unknown.
    const color = name ? hexColor(name.style.color) : null;
    const roles = new Map([['partner','Partner'],['affiliate','Affiliate'],['staff','Staff']]);
    const localRoles = [...new Set(ctx.site.badges(m).flatMap(b => roles.get(b) ?? []))];
    return { id: sender && DIGITS.test(sender) ? sender : null, color: name?.dataset.cyextvPaint ? null : color, badges, paint, ...(localRoles.length ? { localRoles } : {}) };
  }
  return none;
}

/** How long Twitch's own answer about the account may take. */
export const PROFILE_WAIT_MS = 3000;

const FOLLOW_BUTTONS = '[data-a-target="follow-button"], [data-a-target="unfollow-button"], [data-test-selector="follow-button"], [data-test-selector="unfollow-button"], button[aria-label^="Follow" i], button[aria-label^="Unfollow" i]';

const whyOf = (e: unknown): 'permission' | 'failed' => (e instanceof Error && /no_permission/.test(e.message) ? 'permission' : 'failed');

async function ask<T>(p: () => Promise<T | null>): Promise<Ask<T>> {
  try {
    const v = await p();
    return v === null ? { state: 'none' } : { state: 'ok', value: v };
  } catch (e) {
    return { state: 'error', why: whyOf(e) };
  }
}

/** The text a card button sends: {user} is the card's person, {channel} this chat; your own commands expanded, unless they are switched off (`own`). */
export function buttonText(b: CardButton, vars: { user: string; channel: string; self: string }, lists: LocalLists, platform: 'twitch' | 'kick', own = true): string | null {
  const text = expandBody(b.command, { user: vars.user, channel: vars.channel, args: [] });
  if (!text) return null;
  const custom = own ? expandTyped(text, platform, lists.commands.list(), { user: vars.self, channel: vars.channel }) : null;
  return (custom ?? text) || null;
}

export type CardFactsDeps = {
  sender?: (ctx: FeatureContext) => Sender;
  lists?: LocalLists;
  /** Kick's same-origin fetch (the content script's own, with the viewer's cookies). */
  kickFetch?: KickFetch;
};

export function cardFacts(deps: CardFactsDeps = {}): Feature {
  let ctx: FeatureContext | null = null;
  let unwatch: (() => void) | null = null;
  let style: HTMLStyleElement | null = null;
  let frame = 0;
  let shown: { el: HTMLElement; key: string; facts: Facts; sig: string } | null = null;
  const lists = deps.lists ?? localLists;
  let header: CardHeader | null = null;
  let badgesChanged = true;
  let refreshLine = false;
  let stopBadges: (() => void) | undefined;

  const schedule = () => {
    if (frame || !ctx) return;
    const win = ctx.doc.defaultView;
    if (win) frame = win.requestAnimationFrame(sync);
    else sync();
  };

  let extras: HTMLElement | null = null;
  function render(el: HTMLElement, f: Facts, c: FeatureContext) {
    extras?.remove();
    extras = null;
    const kick = c.site.platform === 'kick' ? kickParts(cardOf(el)) : null;
    // Your buttons name the person: none where we only guess who that is.
    const card = f.guessed ? { ...c.settings.card, buttons: [] } : c.settings.card;
    if (kick) fillKickFacts(el, f, card, hooks(c, f), kickCardBadges(kick));
    else fillFacts(el, f, card, hooks(c, f));
    if (!header) return;
    header.setRoles(el.querySelector<HTMLElement>('.cyextv-cf-chips'));
    el.hidden = !el.childElementCount;
    const row = el.querySelector<HTMLElement>('.cyextv-cf-badges');
    if (!row) return;
    extras = row;
    if (el.childElementCount === 1) el.hidden = true;
    if (kick) {
      // Ours after Kick's own in its badge row; without one, under the name.
      if (kick.badges) kick.badges.append(row);
      else (kick.panel.querySelector('.cyextv-identity') ?? header.banner).after(row);
      return;
    }
    const grid = el.parentElement?.querySelector('.cyextv-native-badges');
    if (grid) grid.prepend(row);
    else (header.banner.closest('.viewer-card-header__background') ?? header.banner).after(row);
  }

  const cardOf = (el: Element) => el.closest('#user-identity,[data-vaul-drawer]') ?? el.parentElement ?? el;

  const signature = (f: Facts) => JSON.stringify([f.id, f.guessed, f.waiting, f.native, f.color, f.badges, f.earned, f.localRoles, f.toolbar, f.paint, f.followMissing, f.seventv.state, f.ivr.state, f.sub.state, f.roles.state, f.rolesOpen?.role, f.rolesOpen?.page.state, f.kick?.state, f.nativeCells]);

  /** Kick: our header layer on its card, its parts marked, its own cells given ages. */
  function decorateKick(c: FeatureContext, card: Element, f: Facts) {
    const parts = kickParts(card);
    const banner = parts.banner ?? (parts.name ? parts.panel : null);
    if (header && header.banner !== banner) { header.stop(); header = null; }
    if (banner && !header && card instanceof HTMLElement) header = new CardHeader(c, kickShape(card, parts), f, hooks(c, f), schedule);
    markKick(parts, f, c.now());
    header?.update();
    f.toolbar = !!header;
  }

  function decorate(c: FeatureContext, card: Element, f: Facts) {
    if (c.site.platform === 'kick') return decorateKick(c, card, f);
    const banner = card.querySelector<HTMLElement>('.viewer-card-header__banner');
    if (header && header.banner !== banner) { header.stop(); header = null; }
    if (banner && !header) header = new CardHeader(c, twitchShape(banner), f, hooks(c, f), schedule);
    if (badgesChanged) markCardActions(card);
    arrangeCard(card);
    header?.update();
    f.toolbar = !!header;
    if (!badgesChanged && f.earned) return;
    badgesChanged = false;
    f.earned = [];
    const detail = new Set<Element>();
    for (const section of card.querySelectorAll('.viewer-card-drag-cancel')) {
      if (!section.querySelector('img[src*="/badges/v1/"]')) continue;
      for (const action of section.querySelectorAll('a,button')) {
        if (/^(learn more|mehr erfahren|en savoir plus)$/i.test(action.textContent?.trim() ?? '')) { action.classList.add('cyextv-badge-more'); detail.add(section); }
      }
    }
    for (const img of card.querySelectorAll<HTMLImageElement>('button img[src*="/badges/v1/"]')) {
      const section = img.closest('.viewer-card-drag-cancel');
      if ((section && detail.has(section)) || section?.previousElementSibling?.matches('[data-cyextv-usercard]')) continue;
      f.earned.push(badgeKey(img.src));
      const grid = img.closest('button')?.parentElement?.parentElement?.parentElement;
      if (grid && grid !== card && card.contains(grid) && grid.closest('.viewer-card-drag-cancel')) grid.classList.add('cyextv-native-badges');
    }
  }

  function hooks(c: FeatureContext, f: Facts): FactsHooks {
    return {
      now: c.now(),
      copy: (t, from) => void c.doc.defaultView?.navigator.clipboard?.writeText(t).then(() => from && copied(from), () => {}),
      run: (b) => {
        // Only for the person the card's own name link shows now: the site can show someone else in the same card.
        const now = c.site.userCard(c.doc);
        if (now?.login !== f.login || now.guessed) return sayNotSent(c.doc, b.label);
        const text = buttonText(b, { user: f.login, channel: f.channel ?? '', self: c.site.self(c.doc) ?? '' }, lists, c.site.platform, c.settings.composer.commands);
        if (text) sendOrSay(c.doc, text, b.label, deps.sender?.(c) ?? chatSender(c.doc, c.site));
      },
      openRole: (role) => {
        if (f.rolesOpen?.role === role) f.rolesOpen = null;
        else if (f.id && c.fetch) {
          const open: Facts['rolesOpen'] = { role, page: { state: 'loading' } };
          f.rolesOpen = open;
          void ask(() => rolePage(c.fetch!, f.id!, role)).then((page) => {
            if (f.rolesOpen !== open) return;
            open.page = page;
            schedule();
          });
        }
        schedule();
      },
      ...(c.openUsercardSettings ? { openSettings: c.openUsercardSettings } : {}),
    };
  }

  /** Kick: one ask of Kick's own endpoint per card, then the 7TV profile by the Kick id. */
  function beginKick(c: FeatureContext, login: string, card: Element): Facts {
    const cs = c.settings.card;
    const channel = c.channel()?.login ?? null;
    const line = fromLine(c, login);
    const slug = kickSlug(kickParts(card)) ?? (/^[a-z0-9_-]{1,40}$/i.test(login) ? login.replace(/_/g, '-') : null);
    const kickFetch = deps.kickFetch ?? ((url: string, init: RequestInit) => fetch(url, init));
    const f: Facts = {
      login,
      channel,
      self: c.site.self(c.doc) === login,
      ...line,
      native: null,
      id: line.id,
      slug,
      followMissing: false,
      seventv: { state: 'off' },
      ivr: { state: 'off' },
      sub: { state: 'off' },
      roles: { state: 'off' },
      rolesOpen: null,
      kick: slug && channel ? { state: 'loading' } : { state: 'off' },
    };
    const current = () => shown?.facts === f && ctx === c;
    const kickAsk = f.kick?.state === 'loading' ? ask(() => kickUser(kickFetch, channel!, slug!)) : null;
    if (kickAsk)
      void kickAsk.then((r) => {
        // Failing (cross-origin, signed out answers, Kick down): Kick's own cells still show.
        f.kick = r;
        if (r.state === 'ok' && r.value.id && !f.id) f.id = r.value.id;
        if (current()) schedule();
      });
    const fetchJson = c.fetch;
    if (fetchJson && cs.show.seventvProfile)
      void (async () => {
        const r = f.id ? null : kickAsk ? await kickAsk : null;
        const id = f.id ?? (r?.state === 'ok' ? r.value.id : null);
        if (!id) return;
        f.seventv = await ask(() => seventvProfile(fetchJson, id, 'kick'));
        if (current()) schedule();
      })();
    return f;
  }

  /** Starts the lookups the settings ask for. */
  function begin(c: FeatureContext, login: string, card: Element): Facts {
    if (c.site.platform === 'kick') return beginKick(c, login, card);
    const cs = c.settings.card;
    const channel = c.channel()?.login ?? null;
    const self = c.site.self(c.doc) === login;
    const line = fromLine(c, login);
    const needs = ivrNeeds(cs);
    const link = card.querySelector<HTMLElement>('.viewer-card-header__display-name a[href]');
    let native: IvrUser | null = null;
    if (link) {
      link.dispatchEvent(new Event('cyextv-public-card',{bubbles:true}));
      const raw = link.dataset.cyextvPublic;
      delete link.dataset.cyextvPublic;
      if (raw && raw.length < 2048) {
        try {
          const data = JSON.parse(raw);
          if (data?.login === login) native = readIvrUser([data]);
        } catch { /* Ignore malformed page data. */ }
      }
    }
    const f: Facts = {
      login,
      channel,
      self,
      ...line,
      native,
      id: line.id ?? native?.id ?? null,
      followMissing: !card.querySelector(FOLLOW_BUTTONS),
      seventv: { state: 'off' },
      ivr: needs.user && c.fetch ? { state: 'loading' } : { state: 'off' },
      sub: needs.subage && c.fetch && channel && !self ? { state: 'loading' } : { state: 'off' },
      roles: cs.roles && c.fetch ? { state: 'loading' } : { state: 'off' },
      rolesOpen: null,
    };
    const fetch = c.fetch;
    if (link && (cs.show.chips || cs.show.created || cs.show.lastLive || cs.show.followers)) {
      link.addEventListener('cyextv-profile-answer', e => {
        if (!link.isConnected || shown?.facts !== f || ctx !== c || !(e instanceof CustomEvent) ||
            typeof e.detail !== 'string' || e.detail.length > 2048) return;
        try {
          const data = JSON.parse(e.detail);
          if (data?.login !== login || (f.id && data.id !== f.id)) return;
          f.native = readIvrUser([data]);
          f.waiting = false;
          f.id ??= f.native?.id ?? null;
          schedule();
        } catch { /* Ignore malformed responses. */ }
      }, {once:true});
      f.waiting = true;
      c.doc.defaultView?.setTimeout(() => {
        if (!f.waiting) return;
        f.waiting = false;
        if (shown?.facts === f && ctx === c) schedule();
      }, PROFILE_WAIT_MS);
      link.dispatchEvent(new Event('cyextv-profile-request',{bubbles:true}));
    }
    if (!fetch) return f;
    const current = () => shown?.facts === f && ctx === c;
    const done = () => current() && schedule();
    // The id: their line's, else api.ivr.fi's (when it is asked anyway).
    const userAsk = f.ivr.state === 'loading' ? ask(() => ivrUser(fetch, login)) : null;
    const idNow = async (): Promise<string | null> => {
      if (f.id) return f.id;
      const u = userAsk ? await userAsk : null;
      return u?.state === 'ok' ? u.value.id : null;
    };
    if (userAsk)
      void userAsk.then((r) => {
        f.ivr = r;
        if (r.state === 'ok' && !f.id && r.value.id) f.id = r.value.id;
        done();
      });
    if (f.sub.state === 'loading')
      void ask(() => subAge(fetch, login, channel!)).then((r) => {
        f.sub = r;
        done();
      });
    if (f.roles.state === 'loading')
      void idNow().then(async (id) => {
        f.roles = id ? await ask(() => roleCounts(fetch, id)) : { state: 'none' };
        done();
      });
    if (cs.show.seventvProfile)
      void idNow().then(async (id) => {
        if (!id) return;
        f.seventv = await ask(() => seventvProfile(fetch, id));
        done();
      });
    return f;
  }

  function sync(): void {
    frame = 0;
    const c = ctx;
    if (!c) return;
    const found = c.site.userCard(c.doc);
    // Only while a card is open: with `:has()` in it, the page works this sheet out again for every new chat line.
    if (style && !found) style.remove();
    else if (style && !style.isConnected) c.doc.head.append(style);
    if (!found) {
      header?.stop();
      header = null;
      extras?.remove();
      extras = null;
      shown = null;
      return;
    }
    const key = `${c.channel()?.id ?? ''}:${found.login}`;
    let el = found.card.querySelector<HTMLElement>(`[${ATTR}]`);
    if (shown && shown.key === key && el && shown.el === el) {
      // Their line may have arrived since: id, colour, badges.
      const f = shown.facts;
      f.guessed = !!found.guessed;
      if (refreshLine || !f.id) {
        refreshLine = false;
        const l = fromLine(c, found.login);
        if (l.id) {
          f.localRoles = l.localRoles ?? [];
          f.badges = l.badges;
        }
        f.id ??= l.id;
        f.color ??= l.color;
        f.paint ??= l.paint;
      }
      decorate(c, found.card, f);
      const sig = signature(shown.facts);
      if (sig === shown.sig && (!extras || extras.isConnected)) return;
      shown.sig = sig;
      render(el, shown.facts, c);
      return;
    }
    header?.stop();
    header = null;
    el?.remove();
    el = c.doc.createElement('div');
    el.setAttribute(ATTR, found.login);
    el.setAttribute('data-cyextv', '');
    // Ahead of our other parts of the card (mod bar, notes, messages); on Kick, under its own facts.
    const body = cardBody(found.card);
    const first = body.querySelector('[data-cyextv-modbar], [data-cyextv-usercard-notes], [data-cyextv-usercard]');
    const grid = c.site.platform === 'kick' ? kickParts(found.card).grid : null;
    if (grid?.parentElement && (!first || grid.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) grid.after(el);
    else if (first) first.before(el);
    else body.append(el);
    const reuse = shown?.key === key ? shown.facts : null;
    shown = { el, key, facts: reuse ?? ({} as Facts), sig: '' };
    if (!reuse) shown.facts = begin(c, found.login, found.card);
    shown.facts.guessed = !!found.guessed;
    badgesChanged = true;
    decorate(c, found.card, shown.facts);
    shown.sig = signature(shown.facts);
    render(el, shown.facts, c);
  }

  return {
    id: 'cardFacts',
    message(_line, info) {
      if (shown && info.login === shown.facts.login) { refreshLine = true; schedule(); }
    },
    enabled: (s) => s.card.ivr || s.card.roles || s.card.buttons.length > 0 || Object.values(s.card.show).some(Boolean),
    start(c) {
      ctx = c;
      stopBadges = badgeHover(c.doc);
      style = c.doc.createElement('style');
      style.id = 'cyextv-cardfacts';
      style.textContent = LAYER_CSS + (c.site.platform === 'kick' ? KICK_CSS : TWITCH_CSS) + CSS;
      unwatch = watchCard(c, (records, list) => {
        for (const r of records) {
          if (list && list.contains(r.target)) {
            if (shown?.facts.id && r.target instanceof Element && r.target.closest('[data-cyextv-uid]')?.getAttribute('data-cyextv-uid') === shown.facts.id) {
              refreshLine = true;
              schedule();
            }
            continue;
          }
          if (shown?.el.contains(r.target)) continue;
          if (r.target instanceof Element && r.target.closest('[data-cyextv-usercard], [data-cyextv-usercard-notes],.cyextv-tools,.cyextv-paint-hint')) continue;
          if (r.addedNodes.length || r.removedNodes.length) {
            badgesChanged = true;
            return schedule();
          }
        }
      });
      schedule();
    },
    stop() {
      stopBadges?.();
      unwatch?.();
      header?.stop();
      header = null;
      extras?.remove();
      extras = null;
      ctx?.doc.querySelectorAll('.cyextv-action-row,.cyextv-card-action,.cyextv-action-wrap').forEach(n => n.classList.remove('cyextv-action-row','cyextv-card-action','cyextv-action-wrap','cyextv-gift'));
      ctx?.doc.querySelectorAll('.cyextv-badge-more').forEach(n => n.classList.remove('cyextv-badge-more'));
      ctx?.doc.querySelectorAll('.cyextv-native-badges').forEach(n => n.classList.remove('cyextv-native-badges'));
      if (ctx) unmarkKick(ctx.doc);
      unwatch = null;
      if (frame) ctx?.doc.defaultView?.cancelAnimationFrame(frame);
      frame = 0;
      ctx?.doc.querySelectorAll(`[${ATTR}]`).forEach((n) => n.remove());
      style?.remove();
      style = null;
      shown = null;
      ctx = null;
    },
  };
}
