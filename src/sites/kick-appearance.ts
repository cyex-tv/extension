// Corners and accent on Kick's own chat, the counterpart of twitch-appearance.ts. Kick styles with
// Tailwind utilities and its CSS variables can't be read or set by name, so this targets the stable
// hooks Kick's chat has (ids, data attributes) and the utility classes that carry its brand colour.
// Rounded is Kick's own look, so it adds nothing unless a switch asks for it; Sharp gives the chat
// rows, their hover, the composer, the usercard and Kick's chat buttons 3px corners. The accent
// replaces Kick's green on those same surfaces. Avatars and other circles stay round.
import type { Settings } from '../settings';

type Appearance = Pick<Settings, 'corners' | 'twitchAccent' | 'twitchColor' | 'twitchCorners'>;

const CHAT = '#channel-chatroom';
const CARD = '#user-identity';
/** A chat row's bubble (Kick's `rounded-lg` block, also the one its hover tints). */
const BUBBLE = '#chatroom-messages [data-index] > div > div';
/** The message box, and the wrappers that draw its ring. */
const INPUT = ':is([data-testid="chat-input"],#message-input)';
const COMPOSER = `${CHAT} :is(${INPUT}, div:has(> ${INPUT}), div:has(> div > ${INPUT}))`;
const SEND = ':is(#send-message-button,[data-testid="send-message-button"])';
const EMOTES = ':is(#chat-emotes-btn,[data-testid="emote-picker-button"])';
/** Kick's buttons (Ark UI roots, shadcn-style slots), never ours and never round ones. */
const BUTTONS = ':is(button[data-part="root"],[data-slot="button"],button):not([data-cyextv]):not([class*="rounded-full"])';
const HEX = /^#[0-9a-f]{6}$/i;

/** Choose whichever of black and white has greater WCAG contrast. */
function foreground(hex: string): string {
  const linear = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return luminance > Math.sqrt(0.0525) - 0.05 ? '#000' : '#fff';
}

const sharp = `
html body ${BUBBLE}, html body #chatroom-messages [data-index][data-cyextv-line] > div > div:first-child { border-radius: 3px !important; }
html body ${COMPOSER} { border-radius: 3px !important; }
html body :is(${CHAT}, ${CARD}) ${BUTTONS} { border-radius: 3px !important; }
html body ${CARD} [class*="rounded"]:not([class*="rounded-full"]), html body ${CARD} > div, html body ${CARD} > div > div { border-radius: 3px !important; }
html body ${CARD} > div > div:first-child { box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 8px 24px rgba(0,0,0,.45); }`;

/** Kick's chat look for these settings; empty when they ask for nothing (Kick's own look stays). */
export function kickChatCss(s: Appearance): string {
  const rules: string[] = [];
  if (s.corners === 'sharp') rules.push(sharp);
  if (s.twitchCorners) {
    // "Round chat buttons": pills in Rounded, squares in Sharp, as on Twitch.
    rules.push(`html body ${CHAT} :is(${SEND}, ${EMOTES}) { border-radius: ${s.corners === 'sharp' ? '3px' : '999px'} !important; }`);
  }
  const c = s.twitchColor;
  if (s.twitchAccent && HEX.test(c)) {
    const ink = foreground(c);
    const hover = `color-mix(in srgb, ${c}, ${ink} 8%)`;
    // Whole class names only: Kick also has hover-only and faint-tint brand classes (`hover:bg-brand-...`, `bg-brand/10`).
    const brandButton = `:is(${CHAT}, ${CARD}) :is(button,[data-slot="button"]):is([class~="bg-brand-bg-default"],[class~="next:bg-brand-bg-default"]):not([data-cyextv]):not(:disabled):not([aria-disabled="true"])`;
    const send = `${CHAT} ${SEND}:not(:disabled):not([aria-disabled="true"])`;
    const follow = `${CARD} button[aria-label="Follow"]:not(:disabled)`;
    rules.push(`@media (forced-colors: none) {
  html body :is(${brandButton}, ${send}, ${follow}) { background-color: ${c} !important; color: ${ink} !important; }
  html body :is(${brandButton}, ${send}, ${follow}):hover { background-color: ${hover} !important; }
  html body :is(${brandButton}, ${send}, ${follow}):focus-visible { outline: 2px solid ${c} !important; outline-offset: 2px; }
  html body :is(${CHAT}, ${CARD}) [class~="text-surface-fg-brand"] { color: ${ink === '#fff' ? `color-mix(in srgb, ${c}, white 35%)` : c} !important; }
  html body :is(${CHAT}, ${CARD}) [class~="bg-surface-fg-brand"] { background-color: ${c} !important; }
  html body ${COMPOSER}:focus-within { border-color: ${c} !important; box-shadow: 0 0 0 1px ${c} !important; }
  html body ${CHAT} ${INPUT} { caret-color: ${c}; }
}`);
  }
  return rules.join('\n');
}
