import type { Settings } from '../settings';

const send = 'button[data-a-target="chat-send-button"]';
const controls = [send, 'button[data-a-target="chat-settings"]', 'button[data-a-target="emote-picker-button"]'];

/** Choose whichever of black and white has greater WCAG contrast. */
function foreground(hex: string): string {
  const linear = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return luminance > Math.sqrt(0.0525) - 0.05 ? '#000' : '#fff';
}

export function twitchChatCss(s: Settings): string {
  const rules: string[] = [];
  if (s.twitchCorners) {
    rules.push(`${controls.join(',')} { border-radius: ${s.corners === 'sharp' ? '3px' : '999px'} !important; }`);
  }
  const accent = s.twitchColor;
  if (s.twitchAccent && /^#[0-9a-f]{6}$/i.test(accent)) {
    const text = foreground(accent);
    const enabled = `${send}:not(:disabled):not([aria-disabled="true"])`;
    rules.push(`@media (forced-colors: none) {
      ${enabled} { background-color: ${accent} !important; color: ${text} !important; }
      ${enabled}:hover { box-shadow: inset 0 0 0 2px ${text}66; }
      ${enabled}:focus-visible { outline: 2px solid ${accent} !important; outline-offset: 2px; box-shadow: 0 0 0 2px ${text}; }
    }`);
  }
  return rules.join('\n');
}
