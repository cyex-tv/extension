// How our emotes look beyond the picture: unlisted 7TV emotes blurred (the default, they show
// on hover or focus), hidden or shown; emote effects drawn with CSS transforms from the
// `data-fx` the renderer put on them (wide, flipped, rotated, grown, no space before); and extra
// space around emotes. Nothing is redrawn: a settings change swaps the style sheet.
import { EDGE, EMOTE_CLASS, turnRoom } from '../../chat/render';
import type { EmoteFxSettings } from '../chat-settings';
import type { Feature } from '../types';

const E = `.${EMOTE_CLASS}`;
/** Drawn wider than its place: its margins are the room for that. */
const WIDENED = '[data-fx~="w"],[data-fx~="grow"],[data-mod~="w"],[data-mod-on~="w"]';
const WIDTH = 'var(--cyextv-w,28px) * var(--cyextv-size,1)';

export function emoteLooksCss(fx: EmoteFxSettings): string {
  const out: string[] = [];
  if (fx.unlisted === 'blur') out.push(`${E}[data-unlisted]>img{filter:blur(6px)}${E}[data-unlisted]:is(:hover,:focus-within)>img{filter:none}`);
  if (fx.unlisted === 'hide') out.push(`${E}[data-unlisted]{display:none!important}`);
  // The margin on either side of every emote: render.ts's, or yours.
  const gap = fx.spacing ? `${fx.spacing}px` : '.1em';
  if (fx.effects) {
    // Turned first, then grown: how tall each is before that. By 45 degrees, from corner to corner.
    const [turned, corners] = ['var(--cyextv-w,28px)', '(var(--cyextv-w,28px) + 28px) * .7071'];
    const room = (tall: string) => `margin-block:calc(${EDGE} + ${turnRoom(`${tall} * var(--fx-gy,1)`)})`;
    out.push(
      `${E}[data-fx]{transform:scale(calc(var(--fx-fx,1) * var(--fx-wx,1)),calc(var(--fx-fy,1) * var(--fx-gy,1))) rotate(var(--fx-r,0deg));transform-origin:center}`,
      `${E}[data-fx~="h"]{--fx-fx:-1}${E}[data-fx~="v"]{--fx-fy:-1}${E}[data-fx~="w"]{--fx-wx:2;margin-inline:calc(${WIDTH} / 2)}`,
      `${E}[data-fx~="grow"]{--fx-gy:1.5;--fx-wx:1.5;margin-inline:calc(${WIDTH} / 4);${room('28px')}}${E}[data-fx~="r45"]{--fx-r:45deg}${E}[data-fx~="r90"]{--fx-r:90deg}`,
      `${E}[data-fx~="r45"]{${room(corners)}}${E}[data-fx~="r90"]{${room(turned)}}`,
      // The space before it went into the emote (tokenize.ts): what is left is the margin of the one before.
      `${E}[data-fx~="z"]:not(${WIDENED}){margin-left:calc(${gap} * -1)}`,
    );
  }
  if (fx.spacing) out.push(`${E}:not([data-fx~="z"],${WIDENED}){margin-left:${gap};margin-right:${gap}}`);
  return out.join('\n');
}

export function emoteLooks(): Feature {
  let style: HTMLStyleElement | null = null;
  return {
    id: 'emoteLooks',
    enabled: (s) => s.emoteFx.unlisted !== 'show' || s.emoteFx.effects || s.emoteFx.spacing !== 0,
    start(c) {
      style = c.doc.createElement('style');
      style.id = 'cyextv-emote-looks';
      style.textContent = emoteLooksCss(c.settings.emoteFx);
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    stop() {
      style?.remove();
      style = null;
    },
  };
}
