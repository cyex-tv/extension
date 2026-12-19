import { API_ORIGIN } from '../../env';
import { imageUrl } from '../../cosmetics/cyextv';
import { SeventvCosmetics } from '../../cosmetics/seventv';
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

export function sevenCard(raw: unknown, id: string, animated: boolean) {
  const looks = new SeventvCosmetics('twitch');
  let picture: string | null = null;
  for (const event of arr(raw)) {
    looks.handle(event);
    if (!isObject(event) || !isObject(event.body) || !isObject(event.body.object)) continue;
    const o = event.body.object;
    if (o.kind !== 'AVATAR' || !isObject(o.data)) continue;
    const { user, host } = o.data;
    if (!isObject(user) || !isObject(host) || !arr(user.connections).filter(isObject).some(c => c.platform === 'TWITCH' && c.id === id)) continue;
    const base = str(host.url)?.replace(/^\/\//, 'https://');
    if (!base || !/^https:\/\/cdn\.7tv\.app\/user\/[\w-]+\/profile-picture\/[\w-]+$/.test(base)) continue;
    const files = arr(host.files).filter(isObject);
    const file = files.find(f => f.name === '2x.webp') ?? files.find(f => f.name === '1x.webp');
    const name = file && str((!animated && file.static_name) || file.name);
    if (name && /^[12]x(_static)?\.webp$/.test(name)) picture = sevenImage(base + '/' + name);
  }
  return { picture, paint: looks.paintOf(id), badge: looks.badgeOf(id) };
}

export const HEADER_CSS = `
.viewer-card-header__banner:has(.cyextv-tools){position:relative}
.viewer-card-header__banner:has(.cyextv-tools) .viewer-card-header__display-name{min-width:0}
.viewer-card-header__banner:has(.cyextv-tools) h4{max-width:94px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.cyextv-tools{position:absolute;right:38px;top:5px;display:flex;align-items:center;gap:1px;z-index:2}
.cyextv-tools :is(button,a),.cyextv-pic-switch{display:grid;place-items:center;width:20px;height:21px;padding:0;border:0;background:transparent;color:#efeff1;font:600 11px/1 sans-serif;cursor:pointer;border-radius:3px;text-decoration:none}
.cyextv-tools :is(button,a):hover,.cyextv-pic-switch:hover{color:white;background:#ffffff30}
.cyextv-tools :is(button,a):focus-visible,.cyextv-pic-switch:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.cyextv-tools svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
.tw-avatar:has(.cyextv-picture){position:relative}
.tw-avatar .cyextv-picture{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit;pointer-events:none}
.viewer-card-header__banner .cyextv-pic-switch{position:absolute;bottom:0;left:40px;width:22px;height:18px;background:#18181be8;border:1px solid #ffffff50;z-index:3;font-size:10px}
.cyextv-streamer-avatars :is(.cyextv-picture,.cyextv-pic-switch){display:none!important}
.viewer-card-header__display-name a.cyextv-card-painted{background-image:var(--cx-art);background-size:var(--cx-size,cover);background-repeat:var(--cx-repeat,no-repeat);background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:var(--cx-ink);filter:var(--cx-shadow);font-weight:700}
.viewer-card:has([data-cyextv-cardfacts]) .viewer-card-drag-cancel:has(button img[src*="/badges/v1/"]) > div{padding:4px 9px!important}
.viewer-card .cyextv-native-badges{display:flex!important;flex-wrap:wrap;gap:3px!important;height:auto!important;margin:2px 0!important}
.viewer-card .cyextv-native-badges > div,.viewer-card .cyextv-native-badges button,.viewer-card .cyextv-native-badges button > div{width:18px!important;height:18px!important;min-width:0!important;min-height:0!important;border:0!important;padding:0!important;margin:0!important;background:transparent!important}
.viewer-card .cyextv-native-badges button img{width:17px!important;height:17px!important}
.viewer-card .cyextv-native-badges button:hover{outline:1px solid currentColor}
.viewer-card > div:has([data-a-target="usercard-whisper-button"]) button{height:25px!important;min-height:0!important;font-size:12px!important}
.viewer-card > div:has([data-a-target="usercard-whisper-button"]) button > div{height:100%!important;padding-inline:6px!important}
.viewer-card > div:has([data-a-target="usercard-whisper-button"]) button svg{width:15px;height:15px}
`;

const icons = {
  copy: 'M8 8h12v13H8z M4 16H3V3h12v1',
  edit: 'M4 16 16 4l4 4L8 20l-5 1z M14 6l4 4',
  logs: 'M5 3h14v18H5z M9 8h6M9 12h6M9 16h4',
  twitch: 'M3 3h18v12l-5 5h-5l-4 3v-3H3z M11 8v5M16 8v5',
  roles: 'M12 2 3 6v6q1 6 9 10 8-4 9-10V6z M8 12l3 3 5-6',
};

/** Preserve Twitch's name link, drag targets, native avatar and action handlers. */
export class CardHeader {
  private bar: HTMLElement;
  private selector: HTMLButtonElement;
  private pictures = new Map<string, HTMLImageElement>();
  private chosen = '';
  private loadedId = '';
  private seven: ReturnType<typeof sevenCard> | undefined;
  private closed = false;
  private painted: HTMLElement | null = null;
  private probes = new Set<HTMLImageElement>();
  private profile = '';

  constructor(private ctx: FeatureContext, readonly banner: HTMLElement, private f: Facts,
    hooks: FactsHooks, private redraw: () => void) {
    const doc = ctx.doc;
    this.bar = doc.createElement('div');
    this.bar.className = 'cyextv-tools viewer-card-drag-cancel';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'User actions');
    const tool = (label: string, glyph: keyof typeof icons, action: string | (() => void)) => {
      const item = typeof action === 'string' ? doc.createElement('a') : doc.createElement('button');
      if (typeof action === 'string' && item instanceof HTMLAnchorElement) {
        item.href = action;
        item.target = '_blank';
        item.rel = 'noopener noreferrer';
      } else if (typeof action === 'function') {
        item.setAttribute('type','button');
        item.addEventListener('click', action);
      }
      item.title = label;
      item.setAttribute('aria-label', label);
      const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');
      const path = doc.createElementNS(svg.namespaceURI,'path');
      path.setAttribute('d',icons[glyph]);
      svg.append(path);
      item.append(svg);
      this.bar.append(item);
    };
    const card = banner.closest('.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"]');
    tool('Copy name','copy',() => hooks.copy(f.login));
    if (ctx.settings.chat.usercardNotes) tool('Nickname and notes','edit',() => {
      const notes = card?.querySelector<HTMLDetailsElement>('[data-cyextv-usercard-notes]');
      if (!notes) return;
      notes.open = !notes.open;
      if (notes.open) notes.querySelector('input')?.focus();
    });
    if (ctx.settings.chat.usercardMessages) tool('Recent messages','logs',() => card?.querySelector('[data-cyextv-usercard]')?.scrollIntoView({block:'nearest'}));
    if (hooks.openSettings) tool('Account details and roles settings','roles',hooks.openSettings);
    tool('Twitch profile','twitch',`https://www.twitch.tv/${encodeURIComponent(f.login)}`);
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

  private choices() { return ['cyex.tv','7TV'].filter(s => this.pictures.has(s)).concat('Twitch'); }
  private selected() { return this.chosen || this.choices()[0]!; }
  private drawPicture() {
    const host = this.banner.querySelector('.tw-avatar');
    if (!host || !this.pictures.size) return;
    const source = this.selected();
    const picture = this.pictures.get(source);
    const old = host.querySelector('.cyextv-picture');
    if (old !== picture) {
      old?.remove();
      if (picture) host.append(picture);
    }
    this.selector.textContent = source === 'Twitch' ? 'T' : source === '7TV' ? '7' : 'cx';
    this.selector.title = `${source} picture · Switch profile picture`;
    this.selector.setAttribute('aria-label', this.selector.title);
    if (!this.selector.isConnected) this.banner.append(this.selector);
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
    if (f.seventv.state === 'ok' && f.seventv.value !== this.profile) {
      this.profile = f.seventv.value;
      const a = this.ctx.doc.createElement('a');
      a.href = this.profile;
      a.title = '7TV profile';
      a.setAttribute('aria-label', a.title);
      a.textContent = '7TV';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      this.bar.insertBefore(a, this.bar.lastChild);
    }
    const id = f.id;
    if (!id) return;
    const pics = s.card.show.avatars;
    if (fetch && id !== this.loadedId && /^\d{1,20}$/.test(id)) {
      this.loadedId = id;
      const animated = s.animations === 'on';
      if (pics && s.cosmetics.cyextv) void fetch(`${API_ORIGIN}/v1/avatars/users?platform=twitch&ids=${id}`)
        .then(raw => this.probe('cyex.tv',cyexPicture(raw,id,animated))).catch(() => {});
      if (s.cosmetics['7tv'] && (pics || s.card.show.paint || s.card.show.badges) && /^[a-z0-9_]{1,25}$/i.test(f.login)) {
        void fetch('https://7tv.io/v3/bridge/event-api',{method:'POST',body:{identifiers:[`username:${f.login}`]}}).then(raw => {
          if (this.closed) return;
          this.seven = sevenCard(raw,id,animated);
          if (pics) this.probe('7TV',this.seven.picture);
          this.redraw();
        }).catch(() => {});
      }
    }
    const live = cardPaint?.(id);
    const p = this.seven?.paint;
    const css = live?.css ?? p;
    const name = this.banner.querySelector<HTMLElement>('.viewer-card-header__display-name a');
    if (s.card.show.paint && css && name) {
      f.paint = live ? `${live.name} (${live.source})` : `${p!.name} (7TV)`;
      this.painted = name;
      name.style.setProperty('--cx-art',css.backgroundImage || 'none');
      name.style.setProperty('--cx-ink',css.backgroundImage ? 'transparent' : css.color || 'currentColor');
      name.style.setProperty('--cx-shadow',css.filter || 'none');
      name.style.setProperty('--cx-size',live?.css.backgroundSize || 'cover');
      name.style.setProperty('--cx-repeat',live?.css.backgroundRepeat || 'no-repeat');
      name.classList.add('cyextv-card-painted');
    }
    const badge = this.seven?.badge;
    if (badge && /^https:\/\/cdn\.(7tv\.app|lilb\.dev)\//.test(badge.urls[0]) && !f.badges.some(b => b.src === badge.urls[0])) {
      f.badges.push({ src: badge.urls[0], alt: badge.title });
    }
  }

  stop() {
    this.closed = true;
    this.bar.remove();
    this.selector.remove();
    for (const img of this.pictures.values()) img.remove();
    for (const img of this.probes) img.onload = img.onerror = null;
    this.painted?.classList.remove('cyextv-card-painted');
    for (const k of ['art','ink','shadow','size','repeat']) this.painted?.style.removeProperty('--cx-' + k);
  }
}
