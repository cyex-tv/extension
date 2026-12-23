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
  if (o.compact) css.push(`${sel}{padding-top:1px!important;padding-bottom:1px!important}`);
  const scale = o.emoteScale ?? 0;
  if (scale > 100) {
    // A max-height alone never grows a picture past its own size: give it a height, the 1x one
    // (render.ts's --cyextv-h, at most 28px) times the size. Width follows the picture's
    // width/height attributes, so the room is kept before it loads.
    css.push(`${sel} .${EMOTE_CLASS}>img{max-height:none;height:calc(var(--cyextv-h,28px)*${scale / 100});width:auto}`);
  } else if (scale) css.push(`${sel} .${EMOTE_CLASS}>img{max-height:${Math.round(28 * scale) / 100}px}`);
  if (o.separators) css.push(`${sel}{border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent)}`);
  // A line tinted for another reason (a highlight, a mod flag, the last one read) keeps that tint.
  if (o.alternate) css.push(`${sel}[data-cyextv-odd]:not([data-cyextv-line],[data-cyextv-modflag],[data-cyextv-lastread]){background:color-mix(in srgb,currentColor 4%,transparent)}`);
  return css.join('\n');
}

export function lineStyles(): Feature {
  let style: HTMLStyleElement | null = null;
  let ctx: FeatureContext | null = null;
  let count = 0;
  return {
    id: 'lineStyles',
    enabled: (s) => !!lineCss('x', s.chat),
    start(c) {
      ctx = c;
      count = 0;
      style = c.doc.createElement('style');
      style.id = 'cyextv-lineStyles';
      style.textContent = lineCss(c.site.messageSelector, c.settings.chat, c.site.platform);
      c.doc.head.append(style);
    },
    // A running counter, so stripes stay put when old lines drop off the top.
    message(message) {
      if (ctx?.settings.chat.alternate && count++ % 2 === 1) message.setAttribute('data-cyextv-odd', '');
    },
    stop() {
      style?.remove();
      style = null;
      ctx?.doc.querySelectorAll('[data-cyextv-odd]').forEach((e) => e.removeAttribute('data-cyextv-odd'));
      ctx = null;
    },
  };
}
