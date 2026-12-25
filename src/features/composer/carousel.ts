// The pictures above the message box while Tab goes through the matches: the pick in the middle,
// under a fill that stays put, with what Tab and Shift+Tab bring beside it, round and round. A
// click on one picks it. The message box keeps the focus throughout.
import type { Emote } from '../../providers/types';
import { cdnUrl } from '../../providers/cdn';
import type { FeatureContext } from '../types';
import { type OwnEmote, ownPicture } from './own-emotes';
import { openPopover, place } from './popover';

const HOST_ID = 'cyextv-tab-preview';
const SLOT = 46;
const SLIDE_MS = 160;

export type Slide = { name: string; own?: OwnEmote; emote?: Emote };
export type Carousel = {
  /** Moves on by so many; `quick` (a held key) without the slide. */
  go(by: number, quick: boolean): void;
  /** Whether the event happened on the pictures. */
  holds(e: Event): boolean;
  close(): void;
};

/** How many are in view: always an odd number, so the pick is in the middle. */
export const inView = (matches: number): number => (matches >= 5 ? 5 : 3);

const CSS = `
.pop{position:relative;min-width:0;padding:4px 4px 5px;gap:3px;cursor:default;user-select:none;-webkit-user-select:none}
.view{position:relative;overflow:hidden;height:40px;-webkit-mask-image:linear-gradient(90deg,transparent,#000 22px,#000 calc(100% - 22px),transparent);mask-image:linear-gradient(90deg,transparent,#000 22px,#000 calc(100% - 22px),transparent)}
.view::before{content:"";position:absolute;inset:0;width:${SLOT}px;margin:0 auto;border-radius:var(--cx-r-c);background:var(--cx-pick)}
.track{position:absolute;top:0;left:-${SLOT}px;display:flex}
.slot{flex:none;width:${SLOT}px;height:40px;display:grid;place-items:center;opacity:.5;cursor:pointer}
.slot:hover{opacity:.85}
.slot[data-pick]{opacity:1;cursor:default}
.slot[data-none]{cursor:default}
.slot img{display:block;max-width:38px;height:28px;object-fit:contain}
.slot svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.name{padding:0 6px;font-size:12px;line-height:16px;font-weight:600;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media (prefers-reduced-motion:no-preference){.slot{transition:opacity .12s ease-out}}
@media (forced-colors:active){.view::before{forced-color-adjust:none;background:Highlight}}
`;

const PERSON = 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z';

export function openCarousel(ctx: FeatureContext, field: HTMLElement, list: readonly Slide[], step: (by: number) => void): Carousel {
  const { doc } = ctx;
  const n = list.length;
  const side = (inView(n) - 1) / 2;
  const pop = openPopover(doc, HOST_ID, ctx.settings.theme, 'Tab completion');
  const style = doc.createElement('style');
  style.textContent = CSS;
  pop.panel.before(style);
  pop.panel.setAttribute('role', 'group');
  const view = doc.createElement('div');
  view.className = 'view';
  view.style.width = `${inView(n) * SLOT}px`;
  const track = doc.createElement('div');
  track.className = 'track';
  view.append(track);
  const name = doc.createElement('div');
  name.className = 'name';
  name.style.width = view.style.width;
  pop.panel.append(view, name);

  /** Where the pick is on the endless strip; place `p` shows match `p mod n`. */
  let at = 0;
  const slots = new Map<number, HTMLElement>();

  const slot = (p: number): HTMLElement => {
    const s = doc.createElement('div');
    s.className = 'slot';
    // A single match has nothing beside it.
    if (n === 1 && p !== 0) {
      s.dataset.none = '';
      return s;
    }
    const item = list[((p % n) + n) % n]!;
    s.title = item.name;
    if (item.emote || item.own) {
      const img = doc.createElement('img');
      const e = item.emote;
      const from = e && (e.animated && ctx.settings.animations !== 'on' && e.stills?.length ? e.stills : e.images);
      if (from) {
        img.srcset = from.slice(0, 2).map((i) => `${cdnUrl(i.url)} ${i.scale}x`).join(', ');
        img.src = cdnUrl(from[0]!.url);
      } else img.src = ownPicture(ctx, item.own!.id);
      img.alt = '';
      img.draggable = false;
      s.append(img);
    } else {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', PERSON);
      svg.append(path);
      s.append(svg);
    }
    s.addEventListener('click', () => p !== at && step(p - at));
    return s;
  };

  /** One more on each side than is in view, so the next one has its picture before it slides in. */
  const draw = () => {
    for (const [p, s] of slots) if (Math.abs(p - at) > side + 1) (s.remove(), slots.delete(p));
    for (let p = at - side - 1; p <= at + side + 1; p++) if (!slots.has(p)) slots.set(p, slot(p));
    const order = [...slots.keys()].sort((a, b) => a - b).map((p) => slots.get(p)!);
    order.forEach((s, i) => track.children[i] !== s && track.insertBefore(s, track.children[i] ?? null));
    for (const [p, s] of slots) s.toggleAttribute('data-pick', p === at);
    name.textContent = list[((at % n) + n) % n]!.name;
  };

  draw();
  place(pop, field);
  const box = field.getBoundingClientRect();
  const width = pop.panel.offsetWidth;
  const room = doc.defaultView?.innerWidth ?? 1000;
  pop.host.style.left = `${Math.max(4, Math.min(box.left + (box.width - width) / 2, room - width - 4))}px`;
  // The box keeps the focus: the pick happens on click.
  pop.panel.addEventListener('mousedown', (e) => e.preventDefault());

  let slide: Animation | null = null;
  return {
    go(by, quick) {
      at += by;
      const win = doc.defaultView;
      const motion = !quick && n > 1 && typeof track.animate === 'function' && win?.matchMedia?.('(prefers-reduced-motion: no-preference)').matches;
      // A slide still under way goes on from where it is.
      const left = motion && slide?.playState === 'running' ? track.getBoundingClientRect().left - view.getBoundingClientRect().left + SLOT : 0;
      slide?.cancel();
      draw();
      if (motion) slide = track.animate([{ transform: `translateX(${left + by * SLOT}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    },
    holds: (e) => e.composedPath().includes(pop.host),
    close: () => pop.close(),
  };
}
