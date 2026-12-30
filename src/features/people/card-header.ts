import { PLATFORM_ICON } from '../../ui/dom';
import { slimScroll } from '../../ui/scrollbar';
import { API_ORIGIN } from '../../env';
import { cardDrag } from './card-drag';
import { imageUrl } from '../../cosmetics/cyextv';
import { fontFits, setFont, setRowsFont } from '../../cosmetics/name-fonts';
import { SeventvCosmetics, paint, badge } from '../../cosmetics/seventv';
import { sevenImage } from '../../providers/cdn';
import { arr, isObject, str } from '../../providers/types';
import type { FeatureContext } from '../types';
import type { Facts, FactsHooks } from './card-facts';

export function cyexPicture(raw: unknown, id: string, animated: boolean) {
  const user = isObject(raw) && arr(raw.users).filter(isObject).find(u => u.platform_user_id === id);
  if (!user || !isObject(user.custom)) return null;
  const c = user.custom;
  const sizes = arr(c.sizes).filter(isObject).filter(s => typeof s.size === 'number')
    .sort((a, b) => Number(a.size) - Number(b.size));
  const best = sizes.find(s => Number(s.size) >= 128) ?? sizes.at(-1) ?? c;
  const own = (value: unknown) => {
    const url = str(value) ?? '';
    const slash = url.lastIndexOf('/');
    return imageUrl(url.slice(0, slash), url.slice(slash + 1));
  };
  return (animated && c.animated === true && c.animated_preferred !== false && own(best.animated_url)) || own(best.static_url);
}

export function sevenCard(raw: unknown, id: string, animated: boolean, platform: CardPlatform = 'twitch') {
  const looks = new SeventvCosmetics(platform);
  let picture: string | null = null;
  for (const event of arr(raw)) {
    looks.handle(event);
    if (!isObject(event) || !isObject(event.body) || !isObject(event.body.object)) continue;
    const o = event.body.object;
    if (o.kind !== 'AVATAR' || !isObject(o.data)) continue;
    const { user, host } = o.data;
    if (!isObject(user) || !isObject(host) || !arr(user.connections).filter(isObject).some(c => c.platform === platform.toUpperCase() && c.id === id)) continue;
    const base = str(host.url)?.replace(/^\/\//, 'https://');
    if (!base || !/^https:\/\/cdn\.7tv\.app\/user\/[\w-]+\/profile-picture\/[\w-]+$/.test(base)) continue;
    const files = arr(host.files).filter(isObject);
    const file = files.find(f => f.name === '2x.webp') ?? files.find(f => f.name === '1x.webp');
    const name = file && str((!animated && file.static_name) || file.name);
    if (name && /^[12]x(_static)?\.webp$/.test(name)) picture = sevenImage(base + '/' + name);
  }
  return { picture, paint: looks.paintOf(id), badge: looks.badgeOf(id) };
}

/** A 7TV account's picture, from its user record (`avatar_url`), on 7TV's CDN only. */
export function sevenAvatar(user: unknown): string | null {
  const url = isObject(user) ? str(user.avatar_url)?.replace(/^\/\//, 'https://') : undefined;
  return url && /^https:\/\/cdn\.7tv\.app\/[\w./-]{1,300}$/.test(url) && !url.includes('..') ? sevenImage(url) : null;
}

// The presence bridge can return just the avatar after a reload.
export async function equipped(fetch: NonNullable<FeatureContext['fetch']>, id: string, platform: CardPlatform = 'twitch') {
  const raw = await fetch(`https://7tv.io/v3/users/${platform}/` + id);
  if (!isObject(raw) || (raw.id != null && String(raw.id) !== id) || !isObject(raw.user)) return;
  // Kick has no presence bridge by login: the picture comes from the user record instead.
  const picture = platform === 'kick' ? sevenAvatar(raw.user) : null;
  if (!isObject(raw.user.style)) return picture ? { paint: null, badge: null, picture } : undefined;
  const {paint_id, badge_id} = raw.user.style;
  const ids = [paint_id, badge_id].filter((v): v is string => typeof v === 'string' && /^[a-z0-9]{10,40}$/i.test(v));
  if (!ids.length) return picture ? { paint: null, badge: null, picture } : undefined;
  const query = 'query CardCosmetics($ids: [ObjectID!]!) { cosmetics(list: $ids) { paints { id name color function repeat angle shape image_url stops { at color } gradients { function repeat angle shape image_url stops { at color } } shadows { x_offset y_offset radius color } } badges { id name tooltip host { url files { name } } } } }';
  const res = await fetch('https://7tv.io/v3/gql', {method:'POST', body:{query, variables:{ids}}});
  if (!isObject(res) || !isObject(res.data) || !isObject(res.data.cosmetics)) return;
  const cosmetics = res.data.cosmetics;
  const p = arr(cosmetics.paints).filter(isObject).find(o => o.id === paint_id);
  const b = arr(cosmetics.badges).filter(isObject).find(o => o.id === badge_id);
  return {
    paint: p && typeof paint_id === 'string' ? paint(paint_id,p) : null,
    badge: b && typeof badge_id === 'string' && isObject(b.host) && /^(https:)?\/\/cdn\.7tv\.app\/badge\/[\w-]+$/.test(str(b.host.url) ?? '') ? badge(badge_id,b) : null,
    picture,
  };
}

function sevenLogo(doc: Document) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 33 23.551');
  svg.setAttribute('aria-hidden','true');
  svg.classList.add('cyextv-seven-logo');
  const path = doc.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M2.383,0,0,4.127,1.473,6.676H11.7L3.426,21,4.9,23.551H9.66Q14.532,15.113,19.4,6.676L15.549,0ZM18.492,0l3.856,6.676h2.945l2.381-4.125L26.2,0Zm2.383,9.225L17.021,15.9l4.417,7.649H26.2L33,11.775l-1.473-2.55H26.764l-2.944,5.1Z');
  svg.append(path);
  return svg;
}

// Twitch uses both a wrapped action bar and direct buttons on compact cards.
// Don't resize unrelated controls such as badge, avatar or header buttons.
/** Twitch also ships a disabled gift control without a data target, nested in tooltip wrappers. */
export function markCardActions(card: Element) {
  const whisper = card.querySelector('[data-a-target="usercard-whisper-button"]');
  const follow = card.querySelector('[data-a-target$="follow-button"],[data-test-selector$="follow-button"]');
  // Gift can be a standalone anchor, a disabled button or an unlabelled tooltip trigger.
  for (const gift of card.querySelectorAll('button,a,[role="button"],[data-a-target*="gift" i],span:not([class]),div[class*="Button"]')) {
    if ((gift.children.length && gift.matches('span,div:not([role="button"])') && gift.querySelector('button,a,[role="button"]')) || gift.closest('[data-cyextv-usercard],[role="menu"],[role="tooltip"]')) continue;
    if (!/^gift a sub$/i.test(gift.textContent?.trim() ?? '')) continue;
    const control = gift.closest('button,a,[role="button"]') ?? gift.closest('div[class*="Button"]') ?? gift;
    if (control.classList.contains('cyextv-gift')) continue;
    control.classList.add('cyextv-card-action','cyextv-gift');
    for (let wrap = control.parentElement; wrap && wrap !== card; wrap = wrap.parentElement) {
      if (wrap.contains(whisper) || wrap.contains(follow) || wrap.querySelector('button:not(.cyextv-gift),.viewer-card-header__banner')) break;
      wrap.classList.add('cyextv-action-wrap');
    }
  }
  if (!whisper || !follow) return;
  let row: Element | undefined;
  for (let group = whisper.parentElement; group && group !== card; group = group.parentElement) {
    if (!group.contains(follow)) continue;
    if (group.querySelector('.viewer-card-header__banner,[data-cyextv-usercard],.cyextv-native-badges')) break;
    const actions = [...group.querySelectorAll('button,[role="button"],a[href]')]
      .filter(el => !el.closest('[role="menu"],[role="menuitem"]'));
    if (actions.length > 6) break;
    if (actions.length < 3) continue;
    row = group;
    for (const action of actions) {
      action.classList.add('cyextv-card-action');
      for (let wrap = action.parentElement; wrap && wrap !== group; wrap = wrap.parentElement) {
        wrap.classList.add('cyextv-action-wrap');
      }
    }
    if (actions.some(a => a !== whisper && a !== follow && a.textContent?.trim() && !a.matches('[aria-label*="more" i]'))) break;
  }
  if (!row) return;
  // Twitch can put the overflow button beside the action group and pad an outer wrapper.
  while (row.parentElement && row.parentElement !== card) {
    const parent: HTMLElement = row.parentElement;
    if (parent.children.length === 2) {
      const sibling: Element | null = row.nextElementSibling;
      const more = 'button[aria-label*="more" i],button[data-a-target*="more" i]';
      if (!sibling || sibling.querySelectorAll('button').length > 1) break;
      const button: Element | null = sibling.matches(more) ? sibling : sibling.querySelector(more);
      if (!button) break;
      button.classList.add('cyextv-card-action');
      for (let wrap: HTMLElement | null = button.parentElement; wrap && wrap !== parent; wrap = wrap.parentElement) {
        wrap.classList.add('cyextv-action-wrap');
      }
    } else if (parent.children.length !== 1) break;
    row.classList.add('cyextv-action-wrap');
    row = parent;
  }
  row.classList.remove('cyextv-action-wrap');
  row.classList.add('cyextv-action-row');
}

const ACTION = '.viewer-card :is(' + [
  '.cyextv-card-action', 'button[data-a-target="follow-button"]', 'button[data-a-target="unfollow-button"]',
  'button[data-test-selector="follow-button"]', 'button[data-test-selector="unfollow-button"]',
  'button[data-a-target="usercard-whisper-button"]',
  'button[data-a-target*="gift" i]', 'button[data-test-selector*="gift" i]',
  'button[aria-label*="gift a sub" i]', 'a[role="button"][data-a-target*="gift" i]',
  'div:has(> [data-a-target="usercard-whisper-button"]) > :is(div,span) :is(button,a[role="button"]):not([role="menuitem"])',
  'div:has(> [data-a-target="usercard-whisper-button"]) > button',
  'div:has(> div > [data-a-target="usercard-whisper-button"]):has(> div [data-a-target="follow-button"]) > div > button',
  'div:has(> div > [data-a-target="usercard-whisper-button"]) button:is([class*="ScButtonIcon"],[aria-label*="more" i])',
].join(',') + '):not([hidden],[aria-hidden="true"])';

/** Our own parts of a card's header, the same on both sites. */
export const LAYER_CSS = `
.cyextv-card-roles{display:flex;gap:3px;margin:2px 0;max-width:100%;overflow:hidden}
.cyextv-card-roles .cyextv-cf-chip{font:600 11px/16px Inter,system-ui,sans-serif;background:#18181bd9;color:#efeff1;padding:0 4px;border:1px solid #ffffff38;border-radius:var(--cx-r-c);white-space:nowrap}
.cyextv-identity{display:flex;align-items:flex-start;flex-direction:column;max-width:100%}
.cyextv-identity:empty{display:none}
.cyextv-paint-hint{display:block;margin:2px 0;max-width:155px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;border-radius:var(--cx-r-c);background-size:cover;color:white;font:600 11px/19px Inter,system-ui,sans-serif;padding:0 6px;text-shadow:0 1px 3px #000;box-shadow:inset 0 0 0 20px #0005}
.cyextv-tools svg.cyextv-seven-logo,.cyextv-pic-switch svg.cyextv-seven-logo{width:16px;height:13px;stroke:none;fill:currentColor}
.cyextv-badge-tip{position:fixed;z-index:2147482999;background:var(--cx-surface);border:1px solid var(--cx-border);box-shadow:var(--cx-lift);box-sizing:border-box;width:max-content;max-width:min(260px,100vw - 8px);border-radius:var(--cx-r-s);padding:7px 9px;color:var(--cx-muted);pointer-events:none;text-align:left;font:12px/1.45 Inter,system-ui,sans-serif;overflow:hidden;overflow-wrap:anywhere}
html[data-cyextv-badge-tip] .tw-tooltip-layer{visibility:hidden!important}
.cyextv-badge-tip strong{display:block;color:var(--cx-text);font-size:13px}
.cyextv-tools{position:absolute;right:8px;bottom:4px;display:flex;align-items:center;gap:1px;z-index:2}
.cyextv-name-copy,.cyextv-tools :is(button,a),.cyextv-pic-switch{display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;background:transparent;color:#efeff1;font:600 11px/1 sans-serif;cursor:pointer;border-radius:var(--cx-r-c);text-decoration:none}
.cyextv-name-copy{margin-block:-3px}
.cyextv-tools :is(button,a):hover,.cyextv-pic-switch:hover{color:white;background:#ffffff30}
.cyextv-tools :is(button,a):active,.cyextv-name-copy:active,.cyextv-pic-switch:active{opacity:.6}
.cyextv-tools :is(button,a):focus-visible,.cyextv-name-copy:focus-visible,.cyextv-pic-switch:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.cyextv-pic-switch svg,.cyextv-name-copy svg,.cyextv-tools svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
.cyextv-streamer-avatars :is(.cyextv-picture,.cyextv-pic-switch){display:none!important}
`;

/** Around Twitch's own card. Never on Kick: its many `:has()` rules would be worked out for every chat row. */
export const HEADER_CSS = `
.viewer-card-header__banner:has(.cyextv-tools){position:relative;box-sizing:border-box;min-height:80px!important;height:auto!important;padding-bottom:29px!important}
.viewer-card-header__background:has(.cyextv-tools),.viewer-card-header__overlay:has(.cyextv-tools){height:auto!important;min-height:80px!important}
.viewer-card-layer:has(.viewer-card){z-index:20!important}
.viewer-card-header__display-name:has(.cyextv-identity){display:flex!important;flex-direction:column!important;align-items:flex-start!important;gap:0!important;height:auto!important}
.viewer-card .cyextv-native-badges button{cursor:default}
.viewer-card .cyextv-badge-more{display:none!important}
${slimScroll(':is(.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"],.viewer-card :is(.cyextv-native-badges,:has(> .cyextv-native-badges)))')}
.viewer-card .cyextv-cf-badges{display:flex;gap:3px;flex-wrap:wrap;padding:4px 9px}
.viewer-card .cyextv-native-badges .cyextv-cf-badges{display:contents}
.viewer-card .cyextv-cf-badges img{width:17px;height:17px;object-fit:contain}
.viewer-card-header__banner:has(.cyextv-tools) .viewer-card-header__display-name{min-width:0}
/* On its own dark ground: banners can be any picture. */
.viewer-card-header__banner .cyextv-tools{padding:1px 2px;background:#0e0e10db;border-radius:var(--cx-r-c)}
.viewer-card-header__banner .cyextv-name-copy svg{filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 2px #000)}
.viewer-card-header__banner:has(.cyextv-tools) h4{margin:0!important;display:flex;align-items:center;gap:4px}
.viewer-card-header__banner:has(.cyextv-tools) h4 a{max-width:188px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.tw-avatar:has(.cyextv-picture){position:relative}
.tw-avatar .cyextv-picture{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit;pointer-events:none}
.viewer-card-header__banner .cyextv-pic-switch{position:absolute;top:46px;left:46px;width:16px!important;height:16px!important;min-width:16px!important;min-height:16px!important;aspect-ratio:1;box-sizing:border-box;padding:0!important;background:#18181be8;border:1px solid #ffffff50;z-index:3;font-size:10px}
.viewer-card-header__banner .cyextv-pic-switch svg{width:11px;height:11px}
.viewer-card-header__banner .cyextv-pic-switch::after{content:"";position:absolute;inset:-4px}
.viewer-card-header__display-name a.cyextv-card-painted,.viewer-card.cyextv-log-paint .cyextv-uc-name{background-image:var(--cx-art);background-size:var(--cx-size,cover);background-repeat:var(--cx-repeat,no-repeat);background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:var(--cx-ink);filter:var(--cx-shadow);font-weight:700}
.viewer-card:has([data-cyextv-cardfacts]) .viewer-card-drag-cancel:has(button img[src*="/badges/v1/"]) > div{padding:4px 9px!important}
.viewer-card .cyextv-native-badges{display:flex!important;flex-wrap:wrap;gap:3px!important;height:auto!important;margin:2px 0!important}
.viewer-card .cyextv-native-badges > div,.viewer-card .cyextv-native-badges button,.viewer-card .cyextv-native-badges button > div{width:18px!important;height:18px!important;min-width:0!important;min-height:0!important;border:0!important;padding:0!important;margin:0!important;background:transparent!important}
.viewer-card .cyextv-native-badges button img{width:17px!important;height:17px!important}
.viewer-card .cyextv-native-badges button:hover{outline:1px solid currentColor}
.viewer-card div:has(> [data-a-target="usercard-whisper-button"]){align-items:center!important}
.viewer-card div:has(> [data-a-target="usercard-whisper-button"]) > :is(div,span):has(button,a[role="button"]){
 display:inline-flex!important;align-items:center!important;box-sizing:border-box;height:26px!important;min-height:0!important;line-height:0!important
}
${ACTION}{
  box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;
  vertical-align:middle!important;height:26px!important;min-height:26px!important;max-height:26px!important;
  padding:0 9px!important;font-family:inherit!important;line-height:16px!important;font-size:12px!important;font-weight:600!important;
  white-space:nowrap;gap:4px
}
.viewer-card > button[data-a-target="follow-button"] + button[data-a-target="usercard-whisper-button"],
.viewer-card > button[data-a-target="unfollow-button"] + button[data-a-target="usercard-whisper-button"]{margin-inline-start:4px}
${ACTION} > :is(span,div){display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;height:100%!important;min-height:0!important;max-height:26px!important;font-size:inherit!important;padding:0!important}
.viewer-card .cyextv-gift,.viewer-card .cyextv-gift :is(span,div){font-size:12px!important;line-height:16px!important;min-height:0!important;max-height:26px!important;box-sizing:border-box!important}
.viewer-card .cyextv-gift svg{width:16px!important;height:16px!important}
.viewer-card .cyextv-action-row{box-sizing:border-box!important;height:auto!important;min-height:0!important;padding-block:4px!important;align-items:center!important;line-height:0!important}
.viewer-card .cyextv-action-wrap:only-child:has([data-a-target="usercard-whisper-button"]){display:flex!important}
.viewer-card .cyextv-action-wrap{padding-block:0!important;margin-block:0!important;display:inline-flex!important;align-items:center!important;height:26px!important;min-height:0!important;box-sizing:border-box!important}
${ACTION} :is(span,div){font-size:inherit!important;line-height:16px!important;min-height:0!important;max-height:26px!important}
${ACTION} svg{width:16px!important;height:16px!important;flex:none}
${ACTION}:is([class*="ScButtonIcon"],[aria-label*="more" i]){min-width:28px!important;padding:0!important;color:inherit!important}
${ACTION}:is([class*="ScButtonIcon"],[aria-label*="more" i]) svg{width:20px!important;height:20px!important}
`;

const icons = {
  kick: 'M3 3h6v5h2V6h2V3h6v6h-2v2h-2v2h2v2h2v6h-6v-3h-2v-2H9v5H3z',
  copy: 'M8 8h12v13H8z M4 16H3V3h12v1',
  edit: 'M4 16 16 4l4 4L8 20l-5 1z M14 6l4 4',
  logs: 'M5 3h14v18H5z M9 8h6M9 12h6M9 16h4',
  twitch: PLATFORM_ICON.twitch,
  roles: 'M12 2 3 6v6q1 6 9 10 8-4 9-10V6z M8 12l3 3 5-6',
};

export type CardPlatform = 'twitch' | 'kick';

/** Where our header layer goes on a site's card. The site keeps every native part. */
export type CardShape = {
  platform: CardPlatform;
  /** Our toolbar's host and the drag handle (Twitch's banner, Kick's banner picture). */
  banner: HTMLElement;
  /** What a drag moves; null: Twitch's draggable layer, found from the banner. */
  layer: HTMLElement | null;
  /** Where the paint variables go (the card). */
  card(): HTMLElement | null;
  /** The native profile picture's box (our pictures go on top of it). */
  avatar(): HTMLElement | null;
  /** The native name link (painted, never replaced). */
  name(): HTMLElement | null;
  /** Puts the copy button and our identity row (roles, paint swatch) by the name. */
  place(copy: HTMLElement, identity: HTMLElement): void;
  /** Where the picture switch goes. */
  switchHost(): HTMLElement | null;
};

/** Twitch's card: the banner holds the avatar, the name heading and our toolbar. */
export function twitchShape(banner: HTMLElement): CardShape {
  return {
    platform: 'twitch',
    banner,
    layer: null,
    card: () => banner.closest<HTMLElement>('.viewer-card') ?? banner.querySelector<HTMLElement>('.viewer-card-header__display-name a'),
    avatar: () => banner.querySelector<HTMLElement>('.tw-avatar'),
    name: () => banner.querySelector<HTMLElement>('.viewer-card-header__display-name a'),
    place(copy, identity) {
      const heading = banner.querySelector('.viewer-card-header__display-name h4');
      if (heading && !heading.contains(copy)) heading.append(copy);
      if (heading && heading.nextElementSibling !== identity) heading.after(identity);
      else if (!heading && !identity.isConnected) banner.append(identity);
    },
    switchHost: () => banner,
  };
}

const PROFILE = {
  twitch: { label: 'Twitch profile', glyph: 'twitch', url: (login: string) => `https://www.twitch.tv/${encodeURIComponent(login)}`, short: 'T' },
  kick: { label: 'Kick profile', glyph: 'kick', url: (login: string) => `https://kick.com/${encodeURIComponent(login)}`, short: 'K' },
} as const;

/** Preserve the site's name link, native avatar and action handlers. */
export class CardHeader {
  private bar: HTMLElement;
  private copy: HTMLElement;
  private identity: HTMLElement;
  private hint: HTMLElement;
  private roles?: HTMLElement;

  setRoles(row: HTMLElement | null) {
    this.roles?.remove();
    this.roles = row ?? undefined;
    if (!row) return;
    row.classList.add('cyextv-card-roles');
    this.identity.prepend(row);
  }
  private fallback: Awaited<ReturnType<typeof equipped>>;
  private selector: HTMLButtonElement;
  private notesTool: HTMLElement | undefined;
  private pictures = new Map<string, HTMLImageElement>();
  private chosen = '';
  private loadedId = '';
  private seven: ReturnType<typeof sevenCard> | undefined;
  private closed = false;
  private painted: HTMLElement | null = null;
  private probes = new Set<HTMLImageElement>();
  private profile = '';

  private unwatch: (() => void) | undefined;
  private hadLivePaint = false;
  private stopDrag: () => void;
  readonly banner: HTMLElement;
  constructor(private ctx: FeatureContext, private shape: CardShape, private f: Facts,
    hooks: FactsHooks, private redraw: () => void) {
    const banner = this.banner = shape.banner;
    this.stopDrag = cardDrag(banner, shape.layer);
    this.unwatch = ctx.watchCardPaint?.(ids => { if (f.id && ids.includes(f.id)) redraw(); });
    const doc = ctx.doc;
    this.bar = doc.createElement('div');
    this.bar.className = 'cyextv-tools viewer-card-drag-cancel';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'User actions');
    this.bar.setAttribute('data-cyextv', '');
    const tool = (label: string, glyph: keyof typeof icons, action: string | ((e: Event) => void)) => {
      const item = typeof action === 'string' ? doc.createElement('a') : doc.createElement('button');
      if (typeof action === 'string' && item instanceof HTMLAnchorElement) {
        item.href = action;
        item.target = '_blank';
        item.rel = 'noopener noreferrer';
      } else if (typeof action === 'function') {
        item.setAttribute('type','button');
        item.addEventListener('click', action);
      }
      // Kick finds the card's person by a titled link (`a[title]`): our links there go by label only.
      if (shape.platform !== 'kick' || item instanceof HTMLButtonElement) item.title = label;
      item.setAttribute('aria-label', label);
      const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');
      const path = doc.createElementNS(svg.namespaceURI,'path');
      path.setAttribute('d',icons[glyph]);
      if (glyph === 'twitch' || glyph === 'kick') {
        path.setAttribute('fill',glyph === 'kick' ? '#53fc18' : '#a970ff');
        path.setAttribute('stroke','none');
      }
      svg.append(path);
      item.append(svg);
      this.bar.append(item);
      return item;
    };
    const card = shape.platform === 'kick' ? shape.card() : banner.closest('.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"]');
    this.identity = doc.createElement('div');
    this.identity.className = 'cyextv-identity';
    this.identity.setAttribute('data-cyextv', '');
    this.hint = doc.createElement('span');
    this.hint.className = 'cyextv-paint-hint';
    this.copy = tool('Copy name','copy',(e) => hooks.copy(f.login, e.currentTarget as HTMLElement));
    this.copy.className = 'cyextv-name-copy';
    this.copy.setAttribute('data-cyextv', '');
    if (ctx.settings.chat.usercardNotes) this.notesTool = tool('Nickname and notes','edit',() => {
      const notes = card?.querySelector<HTMLDetailsElement>('[data-cyextv-usercard-notes]');
      if (!notes) return;
      notes.open = !notes.open;
      if (notes.open) notes.querySelector('input')?.focus();
    });
    if (ctx.settings.chat.usercardMessages) tool('Recent messages','logs',() => card?.querySelector('[data-cyextv-usercard]')?.scrollIntoView({block:'nearest'}));
    if (hooks.openSettings) tool('Account details and roles settings','roles',() => hooks.openSettings?.('card.ivr'));
    const profile = PROFILE[shape.platform];
    tool(profile.label,profile.glyph,profile.url(f.slug ?? f.login)).setAttribute('data-cyextv-profile','');
    this.selector = doc.createElement('button');
    this.selector.type = 'button';
    this.selector.className = 'cyextv-pic-switch viewer-card-drag-cancel';
    this.selector.onclick = () => {
      const choices = this.choices();
      this.chosen = choices[(choices.indexOf(this.selected()) + 1) % choices.length]!;
      this.drawPicture();
    };
    banner.append(this.bar);
  }

  private native() { return this.shape.platform === 'kick' ? 'Kick' : 'Twitch'; }
  private choices() { return ['cyex.tv','7TV'].filter(s => this.pictures.has(s)).concat(this.native()); }
  private selected() { return this.chosen || this.choices()[0]!; }
  private drawPicture() {
    const host = this.shape.avatar();
    if (!host || !this.pictures.size) return;
    const source = this.selected();
    const picture = this.pictures.get(source);
    const old = host.querySelector('.cyextv-picture');
    if (old !== picture) {
      old?.remove();
      if (picture) host.append(picture);
    }
    const native = source === this.native();
    this.selector.textContent = native ? PROFILE[this.shape.platform].short : source === '7TV' ? '7' : 'cx';
    if (native) {
      const logo = this.bar.querySelector('[data-cyextv-profile] svg');
      if (logo) this.selector.replaceChildren(logo.cloneNode(true));
    }
    if (source === '7TV') this.selector.replaceChildren(sevenLogo(this.ctx.doc));
    this.selector.title = `${source} picture · Switch profile picture`;
    this.selector.setAttribute('aria-label', this.selector.title);
    const switchHost = this.shape.switchHost();
    if (switchHost && this.selector.parentElement !== switchHost) switchHost.append(this.selector);
  }

  private probe(source: string, url: string | null) {
    if (!url || this.closed) return;
    const img = this.ctx.doc.createElement('img');
    img.referrerPolicy = 'no-referrer';
    img.className = 'cyextv-picture';
    img.alt = '';
    this.probes.add(img);
    const finish = (ok: boolean) => {
      clearTimeout(timeout);
      img.onload = img.onerror = null;
      this.probes.delete(img);
      if (!ok || this.closed) return;
      this.pictures.set(source,img);
      this.drawPicture();
    };
    const timeout = setTimeout(() => finish(false), 4000);
    img.onload = () => finish(true);
    img.onerror = () => {
      if (img.src.startsWith('https://cdn.lilb.dev/')) img.src = img.src.replace('cdn.lilb.dev','cdn.7tv.app');
      else finish(false);
    };
    img.src = url;
  }

  update() {
    const { settings: s, fetch, cardPaint } = this.ctx;
    const f = this.f;
    if (!this.banner.contains(this.bar)) this.banner.append(this.bar);
    // A guessed card has no nickname or notes section to open.
    if (f.guessed) this.notesTool?.remove();
    else if (this.notesTool && this.notesTool.parentElement !== this.bar) this.bar.prepend(this.notesTool);
    if (f.seventv.state === 'ok' && f.seventv.value !== this.profile) {
      this.profile = f.seventv.value;
      const a = this.ctx.doc.createElement('a');
      a.href = this.profile;
      a.setAttribute('aria-label', '7TV profile');
      if (this.shape.platform !== 'kick') a.title = '7TV profile';
      a.append(sevenLogo(this.ctx.doc));
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      this.bar.insertBefore(a, this.bar.lastChild);
    }
    this.shape.place(this.copy, this.identity);
    const id = f.id;
    if (!id) return;
    const pics = s.card.show.avatars;
    const platform = this.shape.platform;
    if (fetch && id !== this.loadedId && /^\d{1,20}$/.test(id)) {
      this.loadedId = id;
      const animated = s.animations === 'on';
      if (pics && s.cosmetics.cyextv) void fetch(`${API_ORIGIN}/v1/avatars/users?platform=${platform}&ids=${id}`)
        .then(raw => this.probe('cyex.tv',cyexPicture(raw,id,animated))).catch(() => {});
      if (s.cosmetics['7tv'] && (s.card.show.paint || s.card.show.badges || (platform === 'kick' && pics))) {
        void equipped(fetch,id,platform).then(looks => {
          if (this.closed || !looks || this.f.id !== id) return;
          this.fallback = looks;
          // Twitch: an empty answer clears a stale 7TV paint or badge in chat too (as before).
          if (platform === 'twitch' || looks.paint || looks.badge) this.ctx.seedSeven?.(id, looks.paint, looks.badge);
          if (pics && looks.picture) this.probe('7TV',looks.picture);
          this.redraw();
        }).catch(() => {});
      }
      if (platform === 'twitch' && s.cosmetics['7tv'] && (pics || s.card.show.paint || s.card.show.badges) && /^[a-z0-9_]{1,25}$/i.test(f.login)) {
        void fetch('https://7tv.io/v3/bridge/event-api',{method:'POST',body:{identifiers:[`username:${f.login}`]}}).then(raw => {
          if (this.closed) return;
          this.seven = sevenCard(raw,id,animated);
          if (pics) this.probe('7TV',this.seven.picture);
          this.redraw();
        }).catch(() => {});
      }
    }
    const live = cardPaint?.(id);
    const p = this.seven?.paint ?? this.fallback?.paint;
    if (live) this.hadLivePaint = true;
    const css = live?.css ?? (this.hadLivePaint ? null : p);
    const name = this.shape.name();
    if (s.card.show.paint && css && name) {
      f.paint = live ? `${live.name} (${live.source})` : `${p!.name} (7TV)`;
      const label = live?.name ?? p!.name;
      if (this.hint.textContent !== label) this.hint.textContent = label;
      this.hint.title = f.paint;
      this.hint.style.backgroundImage = css.backgroundImage || 'none';
      this.hint.style.backgroundColor = css.color || '#35353a';
      if (!this.hint.isConnected) this.identity.append(this.hint);
      this.painted = this.shape.card() ?? name;
      this.painted.classList.add('cyextv-log-paint');
      this.painted.style.setProperty('--cx-art',css.backgroundImage || 'none');
      this.painted.style.setProperty('--cx-ink',css.backgroundImage ? 'transparent' : css.color || 'currentColor');
      this.painted.style.setProperty('--cx-shadow',css.filter || 'none');
      this.painted.style.setProperty('--cx-size',live?.css.backgroundSize || 'cover');
      this.painted.style.setProperty('--cx-repeat',live?.css.backgroundRepeat || 'no-repeat');
      name.classList.add('cyextv-card-painted');
    } else if (this.painted) {
      this.clearPaint();
      f.paint = null;
    }
    const font = s.card.show.paint && fontFits(name?.textContent?.trim() ?? '') ? this.ctx.nameFont?.(id) : null;
    this.showFont(font ?? null);
    const badge = this.seven?.badge ?? this.fallback?.badge;
    if (badge && /^https:\/\/cdn\.(7tv\.app|lilb\.dev)\//.test(badge.urls[0]) && !f.badges.some(b => b.src === badge.urls[0])) {
      f.badges.push({ src: badge.urls[0], alt: badge.title });
    }
  }

  stop() {
    this.unwatch?.();
    this.stopDrag();
    this.closed = true;
    this.bar.remove();
    this.copy.remove();
    this.identity.remove();
    this.selector.remove();
    for (const img of this.pictures.values()) img.remove();
    for (const img of this.probes) img.onload = img.onerror = null;
    this.showFont(null);
    this.clearPaint();
  }

  /** The name font on the card's name and before its message lines, or (null) off again. */
  private showFont(font: string | null) {
    const name = this.shape.name();
    const card = this.shape.card();
    if (name) setFont(name, font);
    if (card && card !== name) setRowsFont(card, font);
  }

  private clearPaint() {
    this.hint.remove();
    this.shape.name()?.classList.remove('cyextv-card-painted');
    this.banner.querySelector('.cyextv-card-painted')?.classList.remove('cyextv-card-painted');
    this.painted?.classList.remove('cyextv-log-paint');
    for (const k of ['art','ink','shadow','size','repeat']) this.painted?.style.removeProperty('--cx-' + k);
    this.painted = null;
  }
}
