// Link previews: hold the pointer on a link in chat (or Tab to it) and a card shows its title,
// a few lines, the picture and, first and largest, the host the link really goes to (a look-alike
// or a shortener can't hide it). The card is ours, in its own shadow root, built with textContent
// only; the background asks the chosen link resolver and hands back text and a data: picture.
import { resolveTheme } from '../../ui/theme';
import type { Thumbnails } from '../../settings';
import type { Feature, FeatureContext } from '../types';
import type { Piece } from './parse';
import { isShortener, refusal } from './url';
import { streamer } from '../streamer/state';

export const PREVIEW_MESSAGE = 'preview';
/** How long the pointer rests on a link before the card is asked for. */
export const HOVER_MS = 350;
const HIDE_MS = 150;
const HOST_ID = 'cyextv-link-card';
export const THUMB_PX: Record<Thumbnails, number> = { small: 96, medium: 180, large: 300 };

/** What the background answers (see src/background/preview.ts). */
export type CardData = {
  ok: true;
  url: string;
  host: string;
  via: string;
  kind: string;
  site: string;
  title: string;
  lines: Piece[][];
  image: string;
  nsfw: boolean;
  from: 'cyex' | 'chatterino';
};

const KIND_LABEL: Record<string, string> = { clip: 'Twitch clip', vod: 'Twitch video', channel: 'Twitch channel', youtube: 'YouTube', image: 'Picture' };

const CSS = `
:host { all: initial; position: fixed; z-index: 2147483000; pointer-events: auto; }
:host { --surface:#26272c; --border:#43454d; --text:#e8e8ea; --muted:#c5c6cc; --dim:#9fa1a9; --warn:#f0b35a; --font:'IBM Plex Sans','Segoe UI Variable Text','Segoe UI',system-ui,sans-serif; }
:host([data-theme='light']) { --surface:#fff; --border:#c4c6cc; --text:#1b1c20; --muted:#3b3d44; --dim:#6b6d76; --warn:#8a5a00; }
* { box-sizing: border-box; }
.card { width: max-content; min-width: 220px; max-width: 340px; padding: 10px 12px; display: grid; gap: 6px; background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 3px; box-shadow: 0 8px 24px rgba(0,0,0,.35); font: 13px/1.4 var(--font); animation: in .2s ease; }
@keyframes in { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
@media (prefers-reduced-motion: reduce) { .card { animation: fade .2s ease; } @keyframes fade { from { opacity: 0; } } }
.host { font-weight: 700; font-size: 14px; overflow-wrap: anywhere; }
.via { color: var(--warn); font-size: 12px; }
.meta { color: var(--dim); font-size: 12px; }
.title { font-weight: 600; overflow-wrap: anywhere; }
.line { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.line b { color: var(--text); font-weight: 600; }
.rule { border-top: 1px solid var(--border); }
img { display: block; max-width: 100%; height: auto; border-radius: 3px; object-fit: contain; background: rgba(127,127,127,.12); }
img.nsfw { filter: blur(14px); }
.empty { color: var(--dim); font-size: 12px; }
`;

/** The card's content, all as text nodes. */
export function cardElement(doc: Document, d: CardData, thumbs: Thumbnails): HTMLElement {
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('role', 'tooltip');
  const add = (cls: string, text: string, tag = 'div') => {
    if (!text) return null;
    const el = doc.createElement(tag);
    el.className = cls;
    el.textContent = text;
    card.append(el);
    return el;
  };
  add('host', d.host);
  if (d.via) add('via', isShortener(d.via) ? `Shortened link via ${d.via}` : `Written as ${d.via}`);
  add('meta', [KIND_LABEL[d.kind] ?? '', d.site].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '));
  add('title', d.title);
  for (const line of d.lines) {
    if (!line.length) {
      add('rule', ' ');
      continue;
    }
    const el = doc.createElement('div');
    el.className = 'line';
    for (const p of line) {
      const part = doc.createElement(p.bold ? 'b' : 'span');
      part.textContent = p.text;
      el.append(part);
    }
    card.append(el);
  }
  if (d.image.startsWith('data:image/')) {
    const img = doc.createElement('img');
    img.src = d.image;
    img.alt = '';
    img.style.maxHeight = `${THUMB_PX[thumbs]}px`;
    img.style.maxWidth = `${Math.min(316, Math.round(THUMB_PX[thumbs] * 1.78))}px`;
    if (d.nsfw) img.className = 'nsfw';
    img.addEventListener('error', () => img.remove());
    card.append(img);
  }
  add('meta', d.from === 'cyex' ? 'Preview by cyex' : 'Preview by Chatterino’s link resolver');
  return card;
}

export function linkPreviews(): Feature {
  let ctx: FeatureContext | null = null;
  let host: HTMLElement | null = null;
  let current: HTMLAnchorElement | null = null;
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let ask = 0;

  const clear = () => {
    if (showTimer) clearTimeout(showTimer);
    showTimer = null;
  };
  const hide = () => {
    clear();
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
    host?.remove();
    host = null;
    current?.removeAttribute('aria-describedby');
    current = null;
    ask++;
  };
  const hideSoon = () => {
    clear();
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, HIDE_MS);
  };

  /** A link in a chat line (ours or the site's), with an address a preview may ask about. */
  const linkOf = (target: EventTarget | null): HTMLAnchorElement | null => {
    if (!ctx || !(target instanceof Element)) return null;
    const a = target.closest<HTMLAnchorElement>('a[href]');
    if (!a || !a.closest(`${ctx.site.messageSelector}, [data-cyextv-history]`)) return null;
    return refusal(a.href) === null ? a : null;
  };

  const show = async (a: HTMLAnchorElement) => {
    if (!ctx?.send || streamer.hides('links')) return;
    const c = ctx;
    const mine = ++ask;
    let answer: unknown;
    try {
      answer = await c.send!({ type: PREVIEW_MESSAGE, url: a.href, resolver: c.settings.links.resolver });
    } catch {
      return;
    }
    if (mine !== ask || ctx !== c || current !== a || !a.isConnected) return;
    const d = answer as CardData | { ok: false };
    if (!d || d.ok !== true) return;
    host?.remove();
    const h = c.doc.createElement('div');
    h.id = HOST_ID;
    h.setAttribute('data-cyextv', '');
    h.dataset.theme = resolveTheme(c.settings.theme, c.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
    const root = h.attachShadow({ mode: 'open' });
    const style = c.doc.createElement('style');
    style.textContent = CSS;
    const card = cardElement(c.doc, d, c.settings.links.thumbnails);
    card.id = 'card';
    root.append(style, card);
    h.addEventListener('mouseenter', () => hideTimer && clearTimeout(hideTimer));
    h.addEventListener('mouseleave', hideSoon);
    (c.doc.body ?? c.doc.documentElement).append(h);
    host = h;
    a.setAttribute('aria-describedby', HOST_ID);
    // Below the link, or above it when there's no room; inside the window either way.
    const view = c.doc.defaultView;
    const r = a.getBoundingClientRect();
    const w = card.offsetWidth || 300;
    const ht = card.offsetHeight || 160;
    const vw = view?.innerWidth ?? 1000;
    const vh = view?.innerHeight ?? 800;
    const top = r.bottom + 6 + ht > vh ? Math.max(4, r.top - 6 - ht) : r.bottom + 6;
    h.style.left = `${Math.max(4, Math.min(r.left, vw - w - 4))}px`;
    h.style.top = `${top}px`;
  };

  const enter = (e: Event) => {
    const a = linkOf(e.target);
    if (!a) return;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
    if (a === current) return;
    hide();
    current = a;
    showTimer = setTimeout(() => void show(a), HOVER_MS);
  };
  const leave = (e: Event) => {
    const a = linkOf(e.target);
    if (a && a === current) hideSoon();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (host || current)) hide();
  };

  return {
    id: 'linkPreviews',
    // Streamer mode: no cards while it is on (checked on each hover, see show).
    enabled: (s) => s.links.enabled,
    start(c) {
      ctx = c;
      c.doc.addEventListener('mouseover', enter, { passive: true });
      c.doc.addEventListener('mouseout', leave, { passive: true });
      c.doc.addEventListener('focusin', enter);
      c.doc.addEventListener('focusout', leave);
      c.doc.addEventListener('keydown', key);
    },
    stop() {
      hide();
      const doc = ctx?.doc;
      if (doc) {
        doc.removeEventListener('mouseover', enter);
        doc.removeEventListener('mouseout', leave);
        doc.removeEventListener('focusin', enter);
        doc.removeEventListener('focusout', leave);
        doc.removeEventListener('keydown', key);
      }
      ctx = null;
    },
  };
}
