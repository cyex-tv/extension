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

// Twitch uses both theme tokens and fixed pill/circle radii. Leave the
// circular token intact for presence indicators, toggles and slider thumbs.
const sharpLayout = `
html:root, html body, html .tw-root--theme-dark, html .tw-root--theme-light {
  --border-radius-small: 2px !important;
  --border-radius-medium: 3px !important;
  --border-radius-large: 3px !important;
  --border-radius-extra-large: 3px !important;
  --border-radius-button: 3px !important;
  --border-radius-input: 3px !important;
}
html body :is(
  button:not([role="switch"]):not([role="radio"]):not([role="slider"]),
  [role="button"], [role="tab"], [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"],
  [role="combobox"], [role="option"], [role="menuitem"], [role="alert"], [role="alertdialog"],
  .tw-button, .tw-select, .tw-textarea, .tw-dialog, .tw-tooltip, .tw-modal, .tw-tower > article,
  .tw-border-radius-medium, .tw-border-radius-large, .tw-border-radius-extra-large,
  [class*="ScCard-"], [class*="ScPanel-"], [class*="ScModal"], [class*="ScPopover"],
  [class*="ScFormGroupInput"], [class*="ScSelect"], [class*="ScTextArea"], [class*="ScTooltip"],
  input[type="text"], input[type="search"], input:not([type]), textarea, select,
  .tw-input, .tw-balloon, .tw-tag, .tw-avatar, .tw-avatar img, .tw-avatar__figure,
  .side-nav-card__avatar, .side-nav-card__avatar img, .channel-info-content .tw-image-avatar,
  .preview-card-thumbnail, .preview-card-thumbnail img, .tw-card, .tw-image-avatar,
  [data-a-target="preview-card-image-link"], [data-a-target="preview-card-image-link"] img,
  [data-a-target="search-input"], [data-a-target="chat-input"], .chat-input__textarea,
  [class*="ScAvatar"], [class*="ScAvatar"] img, [class*="ScThumbnail"],
  [class*="ScCardImage"], [class*="ScInputBase"], [class*="ScTagCore"], [class*="ScBalloon"],
  [class*="ScCoreButton"], [class*="ScIconButton"], [class*="ScToken"]
) { border-radius: 3px !important; }`;

export function twitchLayoutCss(s: Pick<Settings, 'corners'>): string {
  return s.corners === 'sharp' ? sharpLayout : '';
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
