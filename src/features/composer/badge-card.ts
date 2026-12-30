// A click on a badge opens a small card beside it: the badge large, its name, where it is from,
// and the other badges its wearer shows, to flip through. The same for the site's own badges
// (instead of Twitch's badge panel) and every other provider's.
import { PROVIDER_NAME } from '../../chat/render';
import { roomBadgeOn } from '../../cosmetics/ffz-room';
import { onPressOutside } from '../../ui/outside';
import { slimScroll } from '../../ui/scrollbar';
import { beside, CSS as tipCss } from '../cleanup/rich-tooltips';
import { svg } from '../moderation/style';
import type { Feature, FeatureContext } from '../types';

const LINE_BADGE = '[data-a-target="chat-badge"] img, img.chat-badge, .cyextv-badges > img, img.cyextv-uc-badge';
const CARD_BADGE = '.cyextv-native-badges button img, .cyextv-cf-badges img';
const USER_CARD = '.viewer-card, [data-cyextv-kc="card"]';
/** Twitch wraps its badges in a button, which takes the click (and the keyboard's Enter). */
const BUTTON = '[data-a-target="chat-badge"], .cyextv-native-badges button';
const CHANNEL_CHECK_MS = 500;
const MAX = 24;
const TWITCH_ART = /^(https:\/\/static-cdn\.jtvnw\.net\/badges\/v1\/[\da-f-]{36})\/[123]$/i;
/** Who a picture is from, by its address (a user card's badges carry nothing else). */
const HOSTS: Record<string, string> = {
  'static-cdn.jtvnw.net': 'Twitch',
  'cdn.cyex.tv': PROVIDER_NAME.cyextv,
  'api.cyex.app': 'cyex deck',
  'cdn.7tv.app': PROVIDER_NAME['7tv'],
  'cdn.betterttv.net': PROVIDER_NAME.bttv,
  'cdn.frankerfacez.com': PROVIDER_NAME.ffz,
  'api.ffzap.com': 'FFZ:AP',
};
const PROVIDERS: Record<string, string> = { ...PROVIDER_NAME, cyexdeck: 'cyex deck', ffzap: 'FFZ:AP', chatsen: 'Chatsen', dankchat: 'DankChat', homies: 'Chatterino Homies', satorino: 'Satorino' };

export type BadgeFacts = { name: string; from: string; detail: string; src: string; color: string };

/** What the card says about a badge picture. */
export function badgeFacts(img: HTMLImageElement): BadgeFacts {
  img.dispatchEvent(new Event('cyextv-badge-info', { bubbles: true }));
  // Twitch's English labels end in "badge" ("Moderator badge").
  const label = img.alt.replace(/ badge$/, '').trim();
  const name = img.dataset.cyextvBadgeName || label || 'Badge';
  const info = img.dataset.cyextvBadgeInfo ?? '';
  const room = roomBadgeOn(img);
  const last = img.srcset.split(',').at(-1)?.trim().split(/\s+/)[0];
  const art = TWITCH_ART.exec(img.src)?.[1];
  let host = '';
  try {
    host = new URL(img.src).hostname;
  } catch { /* A drawn picture: no provider to name. */ }
  return {
    name,
    from: room ? 'FFZ · this channel’s badge' : (PROVIDERS[img.dataset.provider ?? ''] ?? HOSTS[host] ?? ''),
    // The label says more than the name for subscribers: "82-Month Subscriber (6.5-Year Badge)".
    detail: info || (label && label !== name ? label : ''),
    src: room?.src ?? (art ? art + '/3' : last || img.src),
    color: room?.color ?? img.style.backgroundColor,
  };
}

export const CSS = `${tipCss}
.cyextv-tip.cyextv-badge-card{pointer-events:auto;overflow:auto;overscroll-behavior:contain;width:min(300px,100vw - 16px);max-width:none;padding:13px;overflow-wrap:anywhere;z-index:2147482999}${slimScroll('.cyextv-tip.cyextv-badge-card')}
.cyextv-badge-card img{margin:0;object-fit:contain}
.cyextv-badge-card button{padding:0;color:inherit;background:none;border:0;border-radius:var(--cx-r-c);cursor:pointer;display:grid;place-items:center}
.cyextv-badge-card button:hover{background:var(--cx-over)}
.cyextv-badge-card button:active{opacity:.6}
.cyextv-badge-card button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-badge-card .cx-dismiss{position:absolute;right:5px;top:5px;width:28px;height:28px}
.cyextv-badge-card .cx-dismiss svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
/* Every badge's text lies in the same cell, so the card is as high as the longest and never resizes. */
.cyextv-badge-card .cx-badges{display:grid}
.cyextv-badge-card .cx-badge{grid-area:1/1;display:grid;grid-template-columns:64px minmax(0,1fr);gap:12px;align-items:center;min-height:64px;padding-right:22px;visibility:hidden}
.cyextv-badge-card .cx-badge[data-on]{visibility:visible}
.cyextv-badge-card .cx-badge>img{width:64px;height:64px;max-height:none;border-radius:var(--cx-r-c)}
.cyextv-badge-card .cyextv-tip-name{font-size:16px;line-height:1.3}
.cyextv-badge-card .cx-detail{margin-top:4px}
.cyextv-badge-card .cx-strip{display:flex;flex-wrap:wrap;gap:3px;border-top:1px solid var(--cx-border);padding:9px 0 0;margin-top:12px}
.cyextv-badge-card .cx-strip button:first-child{margin-left:-6px}
.cyextv-badge-card .cx-strip button{width:32px;height:32px}
.cyextv-badge-card .cx-strip img{width:20px;height:20px;border-radius:2px}
.cyextv-badge-card .cx-strip button[aria-pressed="true"]{background:var(--cx-pick)}
@media (forced-colors:active){.cyextv-badge-card .cx-strip button[aria-pressed="true"]{background:Highlight;forced-color-adjust:none}}
`;

export function badgeCard(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let card: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  let returnTo: HTMLElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let unwatch: (() => void) | null = null;

  function close() {
    if (timer) clearInterval(timer);
    timer = null;
    unwatch?.();
    unwatch = null;
    const active = card?.ownerDocument.activeElement;
    const ours = !!card && (!active || active === card.ownerDocument.body || card.contains(active));
    card?.remove();
    if (ours && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    card = anchor = returnTo = null;
  }

  /** The badge a click is on, and all its wearer shows there. */
  function at(target: EventTarget | null): { img: HTMLImageElement; all: HTMLImageElement[] } | null {
    if (!ctx || !(target instanceof Element)) return null;
    const hit = target.closest(BUTTON)?.querySelector('img') ?? target;
    if (!(hit instanceof HTMLImageElement)) return null;
    const line = hit.closest(`${ctx.site.messageSelector}, .cyextv-uc-row`);
    const scope = line ?? hit.closest(USER_CARD);
    const selector = line ? LINE_BADGE : CARD_BADGE;
    if (!scope || !hit.matches(selector)) return null;
    // The same badge can be drawn twice (ours and the site's row on a user card).
    const seen = new Set<string>();
    const all = [...scope.querySelectorAll<HTMLImageElement>(selector)].filter((i) => i === hit || i.src !== hit.src).filter((i) => !seen.has(i.src) && !!seen.add(i.src));
    return { img: hit, all: all.slice(0, MAX).includes(hit) ? all.slice(0, MAX) : [hit] };
  }

  function show(c: FeatureContext, img: HTMLImageElement, all: HTMLImageElement[], from: HTMLElement) {
    const { doc } = c;
    doc.querySelectorAll('.cyextv-hover-name,.cyextv-badge-tip').forEach((n) => n.remove());
    const panel = doc.createElement('div');
    panel.className = 'cyextv-tip cyextv-badge-card';
    panel.dataset.shown = '';
    panel.setAttribute('role', 'dialog');
    const button = (label: string, run: () => void) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = run;
      return b;
    };
    const dismiss = button('Close', close);
    dismiss.className = 'cx-dismiss';
    dismiss.append(svg(doc, 'M18 6 6 18M6 6l12 12'));
    const stage = doc.createElement('div');
    stage.className = 'cx-badges';
    const strip = doc.createElement('div');
    strip.className = 'cx-strip';
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Their badges');
    const picture = (f: BadgeFacts) => {
      const i = doc.createElement('img');
      i.referrerPolicy = 'no-referrer';
      i.src = f.src;
      i.alt = '';
      if (f.color) i.style.backgroundColor = f.color;
      return i;
    };
    const line = (cls: string, text: string) => {
      const n = doc.createElement('div');
      n.className = cls;
      n.textContent = text;
      return n;
    };
    const panes: HTMLElement[] = [];
    const picks: HTMLButtonElement[] = [];
    const pick = (n: number) => {
      panes.forEach((p, i) => p.toggleAttribute('data-on', i === n));
      picks.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
      panel.setAttribute('aria-label', picks[n]!.title);
    };
    all.forEach((one, n) => {
      const f = badgeFacts(one);
      const pane = doc.createElement('div');
      pane.className = 'cx-badge';
      const text = doc.createElement('div');
      text.append(line('cyextv-tip-name', f.name));
      if (f.from) text.append(line('cyextv-tip-by', f.from));
      if (f.detail) text.append(line('cx-detail', f.detail));
      pane.append(picture(f), text);
      panes.push(pane);
      const b = button(f.name, () => pick(n));
      b.append(picture(f));
      picks.push(b);
    });
    stage.append(...panes);
    strip.append(...picks);
    panel.append(dismiss, stage);
    if (all.length > 1) panel.append(strip);
    pick(all.indexOf(img));
    strip.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const next = step && picks[picks.indexOf(doc.activeElement as HTMLButtonElement) + step];
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.click();
    });
    anchor = img;
    returnTo = from;
    card = panel;
    doc.body.append(panel);
    beside(panel, img);
    const opened = doc.location?.pathname;
    timer = setInterval(() => { if (doc.location?.pathname !== opened) close(); }, CHANNEL_CHECK_MS);
    // A press on a badge is left to the click, which closes this card or opens the next.
    unwatch = onPressOutside(doc, (n) => panel.contains(n) || !!at(n), close);
    dismiss.focus({ preventScroll: true });
  }

  const onClick = (e: MouseEvent) => {
    if (!ctx || e.button !== 0 || card?.contains(e.target as Node)) return;
    const found = at(e.target);
    if (!found) return close();
    // Neither Twitch's badge panel nor a name click: ours only.
    e.preventDefault();
    e.stopPropagation();
    const same = anchor === found.img;
    const active = ctx.doc.activeElement;
    const from = card ? returnTo : active instanceof HTMLElement && active !== ctx.doc.body ? active : null;
    close();
    if (!same) show(ctx, found.img, found.all, from ?? found.img);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!card || e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };

  return {
    id: 'badgeCard',
    enabled: (s) => s.chat.badgeCards,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-badgeCard';
      style.textContent = `${CSS}\n:is(${c.site.messageSelector},.cyextv-uc-row) :is(.cyextv-badges>img,img.cyextv-uc-badge),.cyextv-cf-badges img,.viewer-card .cyextv-native-badges button{cursor:pointer!important}`;
      (c.doc.head ?? c.doc.documentElement).append(style);
      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.defaultView?.addEventListener('resize', close);
    },
    stop() {
      close();
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.defaultView?.removeEventListener('resize', close);
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
