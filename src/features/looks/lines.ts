// Line styles: alternate stripes, separators, font, size, line height, compact lines and the
// emote size, all CSS on the site's message selector.
import { EMOTE_CLASS } from '../../chat/render';
import type { ChatSettings } from '../../settings';
import type { Platform } from '../../providers/types';
import type { Feature, FeatureContext } from '../types';

export const FONTS: Record<Exclude<ChatSettings['font'], 'site'>, string> = {
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace",
};

type LineOptions = Pick<ChatSettings, 'alternate' | 'separators' | 'fontSize'> & Partial<Pick<ChatSettings, 'font' | 'lineHeight' | 'compact' | 'emoteScale'>>;

export function lineCss(sel: string, o: LineOptions, platform?: Platform): string {
  const css: string[] = [];
  const kick = platform === 'kick';
  // Kick's inner block sets font-size: var(--chatroom-font-size) inline, so the row's own size
  // never reaches the text: set the variable (its emotes and reply line follow it too).
  if (o.fontSize > 0) css.push(`${sel}{font-size:${Math.round(o.fontSize)}px${kick ? `;--chatroom-font-size:${Math.round(o.fontSize)}px` : ''}}`);
  if (o.font && o.font !== 'site') css.push(`${sel}{font-family:${FONTS[o.font]}}`);
  // Kick's message text carries its own leading class (leading-[1.55]), which beats an inherited one.
  if (o.lineHeight) css.push(`${kick ? `${sel},${sel} [class*="leading-"]` : sel}{line-height:${o.lineHeight / 100}}`);
  // Kick's space between lines is on a block inside the row, from a variable: padding on the row would add to it.
  if (o.compact) css.push(kick ? `${sel}{--chatroom-message-spacing:1px}` : `${sel}{padding-top:1px!important;padding-bottom:1px!important}`);
  const scale = o.emoteScale ?? 0;
  if (scale > 100) {
    // A max-height alone never grows a picture past its own size: give it a height, the 1x one
    // (render.ts's --cyextv-h, at most 28px) times the size. Width follows the picture's
    // width/height attributes, so the room is kept before it loads.
    css.push(`${sel} .${EMOTE_CLASS}>img{max-height:none;height:calc(var(--cyextv-h,28px)*${scale / 100});width:auto}`);
  } else if (scale) css.push(`${sel} .${EMOTE_CLASS}>img{max-height:${Math.round(28 * scale) / 100}px}`);
  if (o.separators) css.push(`${sel}{border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent)}`);
  // A line tinted for another reason (a highlight, a mod flag, the last one read) keeps that tint.
  if (o.alternate) css.push(`${sel}[data-cyextv-odd]:not([data-cyextv-notice] *):not([data-cyextv-line],[data-cyextv-modflag],[data-cyextv-lastread]){background:color-mix(in srgb,currentColor 4%,transparent)}`);
  return css.join('\n');
}

/** Each line's stripe (true: tinted), kept through a settings change: a line on screen never changes it. */
const stripes = new WeakMap<Element, boolean>();
/** The same by Kick's message id: it takes rows out of the page and draws them again as you scroll. */
const stripeById = new Map<string, boolean>();
const STRIPES_MAX = 2000;
/** The stripe given last, and its row's place on Kick. */
let latest = true;
let latestAt: number | null = null;

/** The opposite of the nearest striped row on that side, counting the shown rows between; null with none. */
function across(line: Element, side: 'previousElementSibling' | 'nextElementSibling'): boolean | null {
  let odd = true;
  for (let n = line[side]; n; n = n[side]) {
    if (!n.hasAttribute('data-index') || n.hasAttribute('data-cyextv-hidden')) continue;
    const s = stripes.get(n);
    if (s !== undefined) return odd ? !s : s;
    odd = !odd;
  }
  return null;
}

function stripeOf(line: Element): boolean {
  const id = /^\d+ (\S+)$/.exec(line.getAttribute('data-cyextv-sent') ?? '')?.[1];
  let s = (id ? stripeById.get(id) : undefined) ?? stripes.get(line);
  if (s === undefined) {
    // Kick's rows carry their place and can appear anywhere in the list; elsewhere lines come at the end.
    const at = line.hasAttribute('data-index') ? Number(line.getAttribute('data-index')) : null;
    const placed = at === null ? null : (across(line, 'previousElementSibling') ?? across(line, 'nextElementSibling'));
    // No neighbour known (a jump to elsewhere in the list): counted on from the last one by its place.
    s = placed ?? (at !== null && latestAt !== null && (at - latestAt) % 2 === 0 ? latest : !latest);
    latest = s;
    latestAt = at;
  }
  stripes.set(line, s);
  if (id) {
    stripeById.delete(id);
    stripeById.set(id, s);
    if (stripeById.size > STRIPES_MAX) stripeById.delete(stripeById.keys().next().value!);
  }
  return s;
}

export function lineStyles(): Feature {
  let style: HTMLStyleElement | null = null;
  let ctx: FeatureContext | null = null;
  return {
    id: 'lineStyles',
    enabled: (s) => !!lineCss('x', s.chat),
    start(c) {
      ctx = c;
      if (!c.site.messages(c.doc).some((m) => stripes.has(m))) [latest, latestAt] = [true, null];
      style = c.doc.createElement('style');
      style.id = 'cyextv-lineStyles';
      style.textContent = lineCss(c.site.messageSelector, c.settings.chat, c.site.platform);
      // For the room emote effects take: as much more as the pictures are bigger.
      const size = c.settings.chat.emoteScale;
      if (size > 100) style.textContent += `\n${c.site.messageSelector}{--cyextv-size:${size / 100}}`;
      c.doc.head.append(style);
    },
    message(message) {
      if (ctx?.settings.chat.alternate) message.toggleAttribute('data-cyextv-odd', stripeOf(message));
    },
    stop() {
      style?.remove();
      style = null;
      ctx?.doc.querySelectorAll('[data-cyextv-odd]').forEach((e) => e.removeAttribute('data-cyextv-odd'));
      ctx = null;
    },
  };
}
