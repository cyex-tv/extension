// Turning a message's text into text and emote elements. Works on text nodes only, so the
// site's own markup (native emotes, mentions, links) is never touched, and running it twice on
// the same message changes nothing the second time.
import type { Animations } from '../settings';
import type { Emote, EmoteImage } from '../providers/types';
import { cdnUrl } from '../providers/cdn';
import { newBudget, namesOf, type ModifierMode } from './modifiers';
import { placeMotion } from './motion';
import { swap, unswap } from './text';
import { type Find, type Token, tokenize } from './tokenize';

export const EMOTE_CLASS = 'cyextv-emote';

/** An element's text as typed: drawn emotes count as their names, the site's own pictures as `words` says. */
export function textOf(body: Node, words = (img: HTMLImageElement): string => img.alt): string {
  let out = '';
  const walk = (n: Node) => {
    if (n instanceof Element && (n.classList.contains(EMOTE_CLASS) || n.classList.contains('cyextv-zw'))) out += (n as HTMLElement).dataset.text ?? '';
    else if (n instanceof HTMLImageElement) out += words(n);
    else if (n.nodeType === 3) out += n.nodeValue ?? '';
    else n.childNodes.forEach(walk);
  };
  walk(body);
  return out;
}
/** The providers in short, as cards and tooltips name them. */
export const PROVIDER_NAME: Record<Emote['provider'], string> = { cyextv: 'cyex.tv', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };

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

/**
 * The effects an emote token gets: its typed ones and its FFZ modifiers'. None that widens, grows or
 * turns it where a code of the emote, or of one on top of it, does so: the line has room for one of them.
 */
export function effectsOf(token: Extract<Token, { kind: 'emote' }>): string[] {
  const out = new Set(token.effects ?? []);
  for (const o of token.overlays) {
    const flags = o.modifierFlags ?? 0;
    for (const [bit, fx] of FFZ_EFFECTS) if (flags & bit) out.add(fx);
  }
  const codes = [...(token.mods ?? []), ...Object.values(token.overlayMods ?? {}).flat()];
  if (codes.some((c) => c === 'w' || c === 't' || c === 's')) for (const fx of ['w', 'grow', 'r45', 'r90']) out.delete(fx);
  return [...out];
}

/** Notes how wide the widest picture of a stack is drawn (28 px tall), for the room its effects take. */
function noteWidth(wrap: HTMLElement, emote: Emote) {
  const one = emote.images[0]!;
  const width = Math.round((28 * one.width) / Math.max(1, one.height));
  if (width > (parseInt(wrap.style.getPropertyValue('--cyextv-w'), 10) || 0)) wrap.style.setProperty('--cyextv-w', `${width}px`);
}

export function srcset(images: EmoteImage[]): string {
  const one = images[0]!;
  return images.flatMap((i) => {
    const url = cdnUrl(i.url);
    return url ? [`${url} ${i.scale === 1 ? 1 : Math.round((i.width / one.width) * 10) / 10}x`] : [];
  }).join(', ');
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
  // Its drawn 1x height (capped like the styles below), for an emote size above 100% (lines.ts).
  img.style.setProperty('--cyextv-h', `${Math.min(28, one.height)}px`);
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

type Stack = Exclude<Token, { kind: 'text' }>;

function previousBase(node: Node, body: Element): HTMLElement | null {
  let cursor: Node | null = node;
  while (cursor && cursor !== body) {
    const prev: Node | null = cursor.previousSibling;
    if (!prev) {
      cursor = cursor.parentNode;
      continue;
    }
    if (prev.nodeType === 3 && !prev.textContent?.trim()) {
      cursor = prev;
      continue;
    }
    if (!(prev instanceof HTMLElement)) return null;
    let el = prev;
    while (true) {
      if (el.matches('a, [role="link"], [class*="mention" i], [class*="badge" i], [data-a-target*="mention"]')) return null;
      if (el.matches('.cyextv-emote,.cyextv-zw')) return el;
      if (el instanceof HTMLImageElement) return el;
      if (el.childElementCount !== 1 || !(el.firstElementChild instanceof HTMLElement)) return null;
      if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) return null;
      el = el.firstElementChild;
    }
  }
  return null;
}

// Defer layout reads until the chat write finishes. Keep an image owned by Twitch
// or another extension exactly where its renderer put it.
const external = new WeakMap<Element, Map<HTMLElement, HTMLImageElement>>();

function alignOverlay(base: HTMLImageElement, wrap: HTMLElement) {
  const measure = () => {
    if (!wrap.isConnected || !base.isConnected) return;
    const a = base.getBoundingClientRect();
    const b = wrap.getBoundingClientRect();
    if (!a.width || !a.height) return;
    wrap.style.setProperty('--zw-x', `${a.left + a.width / 2 - b.left}px`);
    wrap.style.setProperty('--zw-y', `${a.top + a.height / 2 - b.top}px`);
  };
  if (!base.complete) base.addEventListener('load', measure, { once: true });
  base.ownerDocument.defaultView?.requestAnimationFrame?.(measure);
}

function stackOn(body: Element, base: HTMLElement, t: Extract<Token, { kind: 'emote' }>, spaces: string, opts: RenderOptions): HTMLElement | null {
  const native = base instanceof HTMLImageElement;
  const wrap = native ? base.ownerDocument.createElement('span') : base;
  if (native) {
    wrap.className = 'cyextv-zw cyextv-external';
    wrap.textContent = '\u2060';
    let anchors = external.get(body);
    if (!anchors) external.set(body, anchors = new Map());
    anchors.set(wrap, base);
    alignOverlay(base, wrap);
  }
  wrap.dataset.text = (wrap.dataset.text ?? '') + spaces + t.text;
  const overlays = [t.emote, ...t.overlays];
  if (!native && opts.tooltips) wrap.title = [wrap.title, ...overlays.map(tooltip)].filter(Boolean).join('\n\n');
  overlays.forEach((o, i) => overlay(wrap, o, i === 0 ? t.mods : t.overlayMods?.[i - 1], opts));
  return native ? wrap : null;
}

/**
 * A stack's codes and effects draw what lies on it too. So a picture on top isn't stretched the way
 * its stack is, and doesn't spin in one that is stretched: by code, what in the stack leaves it out.
 */
const CLASH: Record<string, string[]> = { w: ['w', 'grow', 'r45', 'r90'], t: ['t', 'grow'], s: ['w', 't', 'grow'] };

function overlay(wrap: HTMLElement, o: Emote, codes: string[] | undefined, opts: RenderOptions) {
  const pic = picture(wrap.ownerDocument, o, opts, true);
  noteWidth(wrap, o);
  if (codes) {
    const { mod = '', fx = '', modOn } = wrap.dataset;
    const stack = `${mod} ${fx}`.split(' ');
    // Beside an emote of the site's no room can be made for a wide one.
    const native = wrap.classList.contains('cyextv-external');
    codes = codes.filter((c) => !CLASH[c]?.some((s) => stack.includes(s)) && !(c === 'w' && native));
    pic.dataset.modOver = '';
    if (codes.length) {
      pic.dataset.mod = codes.join(' ');
      wrap.dataset.modOn = [modOn, ...codes].filter(Boolean).join(' ');
    }
  }
  // A modifier that only changes the emote under it shows nothing of its own.
  const flags = o.modifierFlags;
  if (opts.effects && flags !== undefined && (flags & FFZ_HIDDEN || FFZ_EFFECTS.some(([bit]) => flags & bit))) pic.hidden = true;
  wrap.append(pic);
}

/** One emote token as an element: the emote, any zero-width ones on top, the typed text kept. */
export function emoteElement(doc: Document, token: Stack, opts: RenderOptions): HTMLElement {
  const wrap = doc.createElement('span');
  if (token.kind === 'emoji') {
    wrap.className = 'cyextv-zw';
    wrap.dataset.text = token.text;
    const glyph = doc.createElement('span');
    glyph.textContent = token.glyph;
    wrap.append(glyph);
    if (opts.tooltips) wrap.title = token.overlays.map(tooltip).join('\n\n');
    token.overlays.forEach((o, i) => overlay(wrap, o, token.overlayMods?.[i], opts));
    return wrap;
  }
  wrap.className = EMOTE_CLASS;
  describe(wrap, token.emote);
  if (opts.tooltips) wrap.title = [token.emote, ...token.overlays].map(tooltip).join('\n\n');
  wrap.append(picture(doc, token.emote, opts, false));
  const used = [...new Set([...(token.mods ?? []), ...Object.values(token.overlayMods ?? {}).flat()])];
  if (opts.tooltips && used.length) wrap.title += `\n${namesOf(used)}`;
  if (token.mods?.length) {
    wrap.dataset.mod = token.mods.join(' ');
    noteWidth(wrap, token.emote);
  }
  if (used.length) wrap.dataset.modNames = namesOf(used);
  token.overlays.forEach((o, i) => overlay(wrap, o, token.overlayMods?.[i], opts));
  const fx = opts.effects ? effectsOf(token) : [];
  if (fx.length) {
    wrap.dataset.fx = fx.join(' ');
    noteWidth(wrap, token.emote);
  }
  // The words as typed, for copying a message (the content script's copy handler reads it).
  wrap.dataset.text = token.text;
  return wrap;
}

/** Text nodes under `root` that may be rewritten. */
export function textNodes(root: Element, skip: string): Text[] {
  const out: Text[] = [];
  const never = `.${EMOTE_CLASS}, .cyextv-zw${skip ? `, ${skip}` : ''}`;
  // Only from the body down: nothing above it says anything about its words.
  const walk = (el: Element) => {
    if (el.matches(never)) return;
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        if (n.nodeValue?.trim()) out.push(n as Text);
      } else if (n.nodeType === 1) walk(n as Element);
    }
  };
  walk(root);
  return out;
}

/** Rewrites the emotes in `body`'s text. Returns how many emotes it placed. */
export function renderEmotes(body: Element, find: Find, skip: string, opts: RenderOptions): number {
  // Another provider may replace an image between passes. Reattach only
  // affected measurements, without installing an observer per message.
  const anchors = external.get(body);
  if (anchors) for (const [wrap, base] of anchors) {
    if (!body.contains(wrap)) anchors.delete(wrap);
    else if (!body.contains(base)) {
      const next = previousBase(wrap, body);
      if (next instanceof HTMLImageElement) {
        anchors.set(wrap, next);
        alignOverlay(next, wrap);
      } else {
        anchors.delete(wrap);
        unswap(wrap, wrap.dataset.text ?? '');
      }
    }
  }
  let placed = 0;
  const doc = body.ownerDocument;
  // The cap on modified emotes counts the whole message, not each piece of text in it.
  const mode = opts.modifiers ?? 'off';
  const budget = newBudget();
  for (const node of textNodes(body, skip)) {
    const text = node.nodeValue ?? '';
    // Effect words at its start: an emote of the site's, or one drawn before, may stand right before them.
    const beside = !!opts.effects && /^\s*[whvz]!\s/.test(text) && !!previousBase(node, body);
    const tokens = tokenize(text, find, { effects: opts.effects, beside, ...(mode !== 'off' ? { modifiers: { mode, budget } } : {}) });
    if (!tokens.some((t) => t.kind !== 'text')) continue;
    const parts: (ChildNode | string)[] = [];
    const spaces = tokens[0]?.kind === 'text' && /^\s+$/.test(tokens[0].text) ? tokens[0].text : '';
    const first = tokens[spaces ? 1 : 0];
    if (first?.kind === 'emote' && first.emote.zeroWidth) {
      const base = previousBase(node, body);
      if (base) {
        const stack = stackOn(body, base, first, spaces, opts);
        if (stack) parts.push(stack);
        tokens.splice(0, spaces ? 2 : 1);
        placed++;
      }
    }
    for (const t of tokens) {
      if (t.kind === 'text') parts.push(t.text);
      else {
        parts.push(emoteElement(doc, t, opts));
        placed++;
      }
    }
    swap(node, ...parts);
  }
  return placed;
}

/** An emote's margin above and below: it is taller than the line. Room for an effect is counted from it. */
export const EDGE = 'var(--cyextv-edge, -0.3em)';

/**
 * The room (px) above and below that a picture turned on its side takes: half of what it is wider
 * than tall. `--cyextv-size` is the "Emote size" above 100% (lines.ts).
 */
export const turnRoom = (width: string, least = '0px') => `max(${least}, (${width} - 28px) / 2) * var(--cyextv-size, 1)`;

/**
 * Modifier effects use the individual transform properties (scale, rotate, translate), so the
 * ones typed together stack and the moving ones can animate without undoing the still ones. A
 * picture on top has its own codes only (`data-mod-on` on its stack names them).
 * Wide, tall and spinning ones also widen or heighten the margin, so the line makes room: a picture
 * must not lie over the name, the badges or another line, or take their clicks. What spins isn't
 * widened, as it would sweep over other people's lines. Moving ones are
 * only drawn when the visitor hasn't asked for less motion.
 */
export const MODIFIER_STYLES = `
:where(.${EMOTE_CLASS}, .cyextv-zw) > :where(img[data-mod]) { --mw: 1; --mt: 1; --mf: 1; --mfv: 1; --msm: 1; }
.${EMOTE_CLASS}[data-mod], :is(.${EMOTE_CLASS},.cyextv-zw) > img[data-mod] { scale: calc(var(--mw, 1) * var(--mf, 1) * var(--msm, 1)) calc(var(--mt, 1) * var(--mfv, 1) * var(--msm, 1)); transform-origin: center; }
[data-mod~="w"] { --mw: 2; } [data-mod~="t"] { --mt: 1.6; } [data-mod~="f"] { --mf: -1; } [data-mod~="fv"] { --mfv: -1; } [data-mod~="sm"] { --msm: 0.6; }
[data-mod~="g"] { opacity: 0.5; }
:is(.${EMOTE_CLASS}, .cyextv-zw):is([data-mod~="w"], [data-mod-on~="w"]) { margin-inline: calc(var(--cyextv-w, 28px) * var(--cyextv-size, 1) / 2 + 0.1em); }
.${EMOTE_CLASS}:is([data-mod~="t"], [data-mod-on~="t"]) { --mroom: 8.4px; margin-block: calc(${EDGE} + var(--mroom) * var(--cyextv-size, 1)); }
.${EMOTE_CLASS} > img.cyextv-over[data-mod-over] { align-self: end; }
@media (prefers-reduced-motion: no-preference) {
  [data-mod~="s"] { animation: cyextv-spin 2s linear infinite; }
  [data-mod~="s"], [data-mod~="s"] > [data-mod~="w"] { --mw: 1; }
  .${EMOTE_CLASS}[data-mod~="s"] { margin-inline: 0.1em; }
  .${EMOTE_CLASS}:is([data-mod~="s"], [data-mod-on~="s"]) { margin-block: calc(${EDGE} + ${turnRoom('var(--cyextv-w, 28px)', 'var(--mroom, 0px)')}); }
  .cyextv-zw[data-mod-on~="s"] { margin-block: calc(${turnRoom('var(--cyextv-w, 28px)')}); }
  [data-mod~="sh"] { animation: cyextv-shake 0.5s linear infinite; }
  [data-mod~="rb"] { animation: cyextv-rainbow 3s linear infinite; }
}
@keyframes cyextv-spin { to { rotate: 360deg; } }
@keyframes cyextv-shake { 0%, 100% { translate: 0 0; } 25% { translate: 1.5px -1px; } 50% { translate: -1.5px 1px; } 75% { translate: 1px 1.5px; } }
@keyframes cyextv-rainbow { to { filter: hue-rotate(360deg); } }
`;

/** The page styles for placed emotes; sized like the sites' own (28 px tall at 1x). */
export const STYLES = `
.cyextv-zw { display:inline-grid; vertical-align:middle; line-height:1; font-size:1.35em; position:relative; }
.cyextv-zw > * { grid-area:1/1; place-self:center; }
.cyextv-zw > img { max-height:28px; width:auto; height:auto; pointer-events:none; }
.cyextv-zw.cyextv-external { display:inline-block; width:0; height:0; pointer-events:none; }
.cyextv-external > img { position:absolute; left:var(--zw-x,-14px); top:var(--zw-y,0); translate:-50% -50%; max-width:none; }
.${EMOTE_CLASS} { display: inline-grid; vertical-align: middle; margin: -0.3em 0.1em; line-height: 0; }
/* Kick's letters sit higher in a row than Twitch's: without this an emote touches the row's lower edge. */
:where(html[data-cyextv-site="kick"]) .${EMOTE_CLASS} { margin-block: calc(${EDGE} - 1.2px) calc(${EDGE} + 1.2px); }
/* Twitch's folded pinned message is one line that cuts off what sticks out: 1px lower it would. */
:where(.pinned-chat__message) .${EMOTE_CLASS} { margin-block: calc(${EDGE} - 1px) calc(${EDGE} + 1px); }
/* Kick's pinned message scrolls once it is 1px taller than its words. */
:where([data-testid="pinned-message-content"]) .${EMOTE_CLASS} { margin-block: calc(${EDGE} - 2.5px) calc(${EDGE} + 0.5px); }
:where([aria-hidden="true"] > div > span > span) .${EMOTE_CLASS} { --cyextv-edge: 0px; margin-top: 0; margin-bottom: 0; }
.${EMOTE_CLASS} > img { grid-area: 1 / 1; max-height: 28px; width: auto; height: auto; place-self: center; }
.${EMOTE_CLASS} > img.cyextv-over { pointer-events: none; }
.cyextv-badges { display: inline; }
${MODIFIER_STYLES}
.cyextv-badges > img { display: inline-block; height: 18px; width: auto; margin: 0 3px 0 0; vertical-align: middle; border-radius: 2px; }
`;
