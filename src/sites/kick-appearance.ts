// Corners and accent on Kick, the counterpart of twitch-appearance.ts. Kick's "edge" design system
// draws the whole site from custom properties on :root (its corner sizes, and one brand green that
// every button, tab, live dot and link refers to), so both settings change those and reach every
// page, menus and dialogs included. A few sizes are written out in Kick's classes; those are listed.
// Rounded without switches adds nothing: Kick's own look stays. Checked on kick.com 2026/12/23.
import type { Settings } from '../settings';

type Appearance = Pick<Settings, 'corners' | 'twitchAccent' | 'twitchColor' | 'twitchCorners'>;

const CHAT = '#channel-chatroom';
const SEND = ':is(#send-message-button,[data-testid="send-message-button"])';
const EMOTES = ':is(#chat-emotes-btn,[data-testid="emote-picker-button"])';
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

/** Kick's corner sizes (full rounds stay: dots, switches, progress bars). */
const RADII = ['--edge-radius-sm', '--edge-radius-md', '--edge-radius-lg', '--radius-md', '--radius-lg', '--radius-xl', '--radius-2xl', '--radius-3xl', '--channel-card-radius'];
/**
 * Corners Kick writes out instead of using a size above, then pills and pictures of people, squared
 * as on Twitch. Each is its own selector starting from a class or attribute: one `:is()` list or a
 * partial class match would be tried on every element of the page, again and again as chat moves.
 */
const FIXED = [
  '.rounded',
  ...['10px', '14px', '18px', '22px'].map((r) => `.rounded-\\[${r}\\]`),
  '.rounded-\\(--edge-scale-12\\)',
  '.next\\:rounded-\\[14px\\]',
  // The player; in theatre mode it fills the window and keeps its square corners.
  '.next\\:lg\\:rounded-\\[18px\\]:not([data-theatre="true"] *)',
  ...['tag', 'badge', 'avatar', 'avatar-image', 'avatar-fallback', 'skeleton'].map((slot) => `[data-slot="${slot}"]`),
  '[data-testid="live-totals"]',
  'img.rounded-full',
  'a.rounded-full',
  '.rounded-full.overflow-hidden',
  'button.rounded-full:not([role="switch"], [role="radio"])',
];

const sharp = `
html:root { ${RADII.map((r) => `${r}: 3px !important;`).join(' ')} }
${FIXED.map((f) => `html body ${f}`).join(',\n')} { border-radius: 3px !important; }`;

/**
 * Kick's green scale from one colour. 150 is the brand colour itself, lower steps are lighter and
 * higher ones darker, as in Kick's own scale.
 */
function scale(c: string): string {
  const steps = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000];
  return steps
    .map((n) => {
      const v = n === 150 ? c : n < 150 ? `color-mix(in srgb, ${c}, white ${n === 50 ? 60 : 35}%)` : `color-mix(in srgb, ${c}, black ${Math.round((n - 150) / 9.5)}%)`;
      return `--edge-color-kick-voltGreen-${n}: ${v} !important;`;
    })
    .join(' ');
}

/** Kick's look for these settings; empty when they ask for nothing (Kick's own look stays). */
export function kickCss(s: Appearance): string {
  const rules: string[] = [];
  if (s.corners === 'sharp') rules.push(sharp);
  if (s.twitchCorners) {
    // "Round chat buttons": pills in Rounded, squares in Sharp, as on Twitch.
    rules.push(`html body ${CHAT} :is(${SEND}, ${EMOTES}) { border-radius: ${s.corners === 'sharp' ? '3px' : '999px'} !important; }`);
  }
  const c = s.twitchColor;
  if (s.twitchAccent && HEX.test(c)) {
    const ink = foreground(c);
    // As text on Kick's near-black pages a dark accent is lightened until it reads.
    const text = ink === '#fff' ? `color-mix(in srgb, ${c}, white 45%)` : c;
    rules.push(`@media (forced-colors: none) {
  html:root { ${scale(c)}
    --edge-color-brand-bg-default: ${c} !important; --edge-color-brand-fg-default: ${ink} !important;
    --edge-color-surface-fg-brand: ${text} !important; --edge-color-glass-fg-brand: ${text} !important; --edge-color-media-fg-brand: ${text} !important; }
  html body [data-slot="avatar"][data-variant="live"] { border-color: ${text} !important; }
}`);
  }
  return rules.join('\n');
}
