// Turning a message's text into text and emote elements. Works on text nodes only, so the
// site's own markup (native emotes, mentions, links) is never touched, and running it twice on
// the same message changes nothing the second time.
import type { Animations } from '../settings';
import type { Emote, EmoteImage } from '../providers/types';
import { cdnUrl } from '../providers/cdn';
import { newBudget, namesOf, type ModifierMode } from './modifiers';
import { placeMotion } from './motion';
import { type Find, type Token, tokenize } from './tokenize';

export const EMOTE_CLASS = 'cyextv-emote';
const PROVIDER_NAME: Record<Emote['provider'], string> = { cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };

export type RenderOptions = {
  animations: Animations;
  tooltips: boolean;
  /** Animated emotes can be frozen later (animate only when the window is focused). */
  pausable?: boolean;
  /** Frozen now: draw the first frame, keep the moving one for later. */
  paused?: boolean;
  /** Emote effects: BTTV's w! h! v! z! words and FFZ's modifier emotes, drawn with CSS transforms. */
  effects?: boolean;
  /** Emote modifiers (`Name+w`): which ones draw. Missing means off. */
  modifiers?: ModifierMode;
};

/** FFZ's modifier flags (its public emote data) and the effect each draws here. */
export const FFZ_EFFECTS: [number, string][] = [
  [1 << 1, 'h'],
  [1 << 2, 'v'],
  [1 << 3, 'w'],
  [1 << 4, 'grow'],
  [1 << 7, 'r45'],
  [1 << 8, 'r90'],
];
/** FFZ's "hidden" flag: the modifier's own picture isn't drawn. */
export const FFZ_HIDDEN = 1;

/** The effects an emote token gets: its typed ones and its FFZ modifiers'. */
export function effectsOf(token: Extract<Token, { kind: 'emote' }>): string[] {
  const out = new Set(token.effects ?? []);
  for (const o of token.overlays) {
    const flags = o.modifierFlags ?? 0;
    for (const [bit, fx] of FFZ_EFFECTS) if (flags & bit) out.add(fx);
  }
  return [...out];
}

function srcset(images: EmoteImage[]): string {
  const one = images[0]!;
  return images.filter((i) => cdnUrl(i.url)).map((i) => `${i.url} ${i.scale === 1 ? 1 : Math.round((i.width / one.width) * 10) / 10}x`).join(', ');
}

/** The largest image, for the rich tooltip. */
function biggest(emote: Emote): string {
  return emote.images.reduce((a, b) => (b.width > a.width ? b : a)).url;
}

/** Name, author and big image as data attributes, read by the rich tooltip. */
function describe(el: HTMLElement, emote: Emote) {
  el.dataset.provider = emote.provider;
  el.dataset.name = emote.name;
  el.dataset.id = emote.id;
  if (emote.owner) el.dataset.owner = emote.owner;
  if (emote.event) el.dataset.event = emote.event;
  el.dataset.big = biggest(emote);
  if (emote.unlisted) el.dataset.unlisted = '';
}

function picture(doc: Document, emote: Emote, opts: RenderOptions, overlay: boolean): HTMLImageElement {
  const img = doc.createElement('img');
  const still = emote.animated && opts.animations !== 'on' && emote.stills?.length ? emote.stills : null;
  const shown = still ?? emote.images;
  const one = shown[0]!;
  img.src = cdnUrl(one.url);
  img.srcset = srcset(shown);
  if (opts.pausable && opts.animations === 'on' && emote.animated && emote.stills?.length) {
    const first = emote.stills[0]!;
    placeMotion(img, { moving: { src: one.url, set: srcset(emote.images) }, still: { src: first.url, set: srcset(emote.stills) } }, !!opts.paused);
  }
  img.alt = emote.name;
  img.width = one.width;
  img.height = one.height;
  img.loading = 'lazy';
  img.decoding = 'async';
  if (overlay) {
    img.className = 'cyextv-over';
    describe(img, emote);
  }
  if (still && opts.animations === 'hover') {
    img.dataset.cyextvAnimated = emote.images[0]!.url;
    img.dataset.cyextvAnimatedSet = srcset(emote.images);
  }
  return img;
}

export function tooltip(emote: Emote): string {
  const by = emote.owner ? ` · by ${emote.owner}` : '';
  return `${emote.name}\n${emote.event ? `Event: ${emote.event}` : PROVIDER_NAME[emote.provider]}${by}`;
}

/** One emote token as an element: the emote, any zero-width ones on top, the typed text kept. */
export function emoteElement(doc: Document, token: Extract<Token, { kind: 'emote' }>, opts: RenderOptions): HTMLElement {
  const wrap = doc.createElement('span');
  wrap.className = EMOTE_CLASS;
  describe(wrap, token.emote);
  if (opts.tooltips) wrap.title = [token.emote, ...token.overlays].map(tooltip).join('\n\n');
  wrap.append(picture(doc, token.emote, opts, false));
  const used = [...new Set([...(token.mods ?? []), ...Object.values(token.overlayMods ?? {}).flat()])];
  if (opts.tooltips && used.length) wrap.title += `\n${namesOf(used)}`;
  if (token.mods?.length) {
    wrap.dataset.mod = token.mods.join(' ');
    // The emote's drawn width (28 px tall), for the space a wide emote takes.
    const one = token.emote.images[0]!;
    wrap.style.setProperty('--cyextv-w', `${Math.round((28 * one.width) / Math.max(1, one.height))}px`);
  }
  if (used.length) wrap.dataset.modNames = namesOf(used);
  token.overlays.forEach((o, i) => {
    const pic = picture(doc, o, opts, true);
    const codes = token.overlayMods?.[i];
    if (codes) {
      pic.dataset.modOver = '';
      if (codes.length) pic.dataset.mod = codes.join(' ');
    }
    // A modifier that only changes the emote under it shows nothing of its own.
    const flags = o.modifierFlags;
    if (opts.effects && flags !== undefined && (flags & FFZ_HIDDEN || FFZ_EFFECTS.some(([bit]) => flags & bit))) pic.hidden = true;
    wrap.append(pic);
  });
  const fx = opts.effects ? effectsOf(token) : [];
  if (fx.length) {
    wrap.dataset.fx = fx.join(' ');
    // The emote's drawn width (28 px tall), for the space a wide or zero-space emote takes.
    const one = token.emote.images[0]!;
    wrap.style.setProperty('--cyextv-w', `${Math.round((28 * one.width) / Math.max(1, one.height))}px`);
  }
  // The words as typed, for copying a message (the content script's copy handler reads it).
  wrap.dataset.text = token.text;
  return wrap;
}

/** Text nodes under `root` that may be rewritten. */
export function textNodes(root: Element, skip: string): Text[] {
  const out: Text[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue?.trim()) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`.${EMOTE_CLASS}`) || (skip && parent.closest(skip) && root.contains(parent.closest(skip)))) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** Rewrites the emotes in `body`'s text. Returns how many emotes it placed. */
export function renderEmotes(body: Element, find: Find, skip: string, opts: RenderOptions): number {
  let placed = 0;
  const doc = body.ownerDocument;
  // The cap on modified emotes counts the whole message, not each piece of text in it.
  const mode = opts.modifiers ?? 'off';
  const budget = newBudget();
  for (const node of textNodes(body, skip)) {
    const tokens = tokenize(node.nodeValue ?? '', find, { effects: opts.effects, ...(mode !== 'off' ? { modifiers: { mode, budget } } : {}) });
    if (!tokens.some((t) => t.kind === 'emote')) continue;
    const frag = doc.createDocumentFragment();
    for (const t of tokens) {
      if (t.kind === 'text') frag.append(doc.createTextNode(t.text));
      else {
        frag.append(emoteElement(doc, t, opts));
        placed++;
      }
    }
    node.replaceWith(frag);
  }
  return placed;
}

/**
 * Modifier effects use the individual transform properties (scale, rotate, translate), so the
 * ones typed together stack and the moving ones can animate without undoing the still ones.
 * Wide and tall also widen or heighten the margin, so the line makes room. Moving ones are
 * only drawn when the visitor hasn't asked for less motion.
 */
export const MODIFIER_STYLES = `
.${EMOTE_CLASS}[data-mod], .${EMOTE_CLASS} > img[data-mod] { scale: calc(var(--mw, 1) * var(--mf, 1) * var(--msm, 1)) calc(var(--mt, 1) * var(--mfv, 1) * var(--msm, 1)); transform-origin: center; }
[data-mod~="w"] { --mw: 2; } [data-mod~="t"] { --mt: 1.6; } [data-mod~="f"] { --mf: -1; } [data-mod~="fv"] { --mfv: -1; } [data-mod~="sm"] { --msm: 0.6; }
[data-mod~="g"] { opacity: 0.5; }
.${EMOTE_CLASS}[data-mod~="w"] { margin-inline: calc(var(--cyextv-w, 28px) / 2 + 0.1em); }
.${EMOTE_CLASS}[data-mod~="t"] { margin-block: calc(-0.3em + 8.4px); }
.${EMOTE_CLASS} > img.cyextv-over[data-mod-over] { align-self: end; }
@media (prefers-reduced-motion: no-preference) {
  [data-mod~="s"] { animation: cyextv-spin 2s linear infinite; }
  [data-mod~="sh"] { animation: cyextv-shake 0.5s linear infinite; }
  [data-mod~="rb"] { animation: cyextv-rainbow 3s linear infinite; }
}
@keyframes cyextv-spin { to { rotate: 360deg; } }
@keyframes cyextv-shake { 0%, 100% { translate: 0 0; } 25% { translate: 1.5px -1px; } 50% { translate: -1.5px 1px; } 75% { translate: 1px 1.5px; } }
@keyframes cyextv-rainbow { to { filter: hue-rotate(360deg); } }
`;

/** The page styles for placed emotes; sized like the sites' own (28 px tall at 1x). */
export const STYLES = `
.${EMOTE_CLASS} { display: inline-grid; vertical-align: middle; margin: -0.3em 0.1em; line-height: 0; }
.${EMOTE_CLASS} > img { grid-area: 1 / 1; max-height: 28px; width: auto; height: auto; place-self: center; }
.${EMOTE_CLASS} > img.cyextv-over { pointer-events: none; }
.cyextv-badges { display: inline; }
${MODIFIER_STYLES}
.cyextv-badges > img { display: inline-block; height: 18px; width: auto; margin: 0 3px 0 0; vertical-align: middle; border-radius: 2px; }
`;
