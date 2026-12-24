import type { RGB } from '../features/looks/readable';
import type { Settings } from '../settings';
import { type Accent, accentOn } from './accent';

const send = 'button[data-a-target="chat-send-button"]';
const controls = [send, 'button[data-a-target="chat-settings"]', 'button[data-a-target="emote-picker-button"]'];

/** Twitch's panels in its dark and light themes. */
const DARK: RGB = [24, 24, 27];
const LIGHT: RGB = [239, 239, 241];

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
  .tw-pill, .tw-channel-status-text-indicator, .analytics-highlights-no-data-card,
  .tw-table-cell > div, .vertical-selector__wrapper, .video-preview-card-placeholder__avatar-circle,
  [class*="haloTransparent--"], [class*="avatarHaloContainer--"], .cyextv-actions,
  [data-a-target="user-menu-toggle"] div:has(.tw-avatar), .tw-aspect > .tw-image,
  [class*="ScRangeFill"], .viewer-card, .viewer-card-header__background,
  button:not([role="switch"]):not([role="radio"]):not([role="slider"]),
  [role="button"], [role="tab"], [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"],
  [role="combobox"], [role="option"], [role="menuitem"], [role="alert"], [role="alertdialog"],
  .tw-button, .tw-select, .tw-textarea, .tw-dialog, .tw-tooltip, .tw-modal, .tw-tower > article,
  .tw-border-radius-medium, .tw-border-radius-large, .tw-border-radius-extra-large,
  [class*="ScCard-"], [class*="ScPanel-"], [class*="ScModal"], [class*="ScPopover"],
  [class*="ScFormGroupInput"], [class*="ScSelect"], [class*="ScTextArea"], [class*="ScTooltip"],
  input[type="text"], input[type="search"], input:not([type]), textarea, select,
  .tw-input, .tw-balloon, .tw-tag, .tw-avatar, .tw-avatar img, .tw-avatar__figure,
  .side-nav-card__avatar, .side-nav-card__avatar img, [class*="primary-with-small-avatar__"],
  [class*="storiesLeftNavSection"], [class*="storiesLeftNavSection"] div, [class*="storiesLeftNavSection"] img, .channel-info-content .tw-image-avatar,
  .preview-card-thumbnail, .preview-card-thumbnail img, .tw-card, .tw-image-avatar,
  [data-a-target="preview-card-image-link"], [data-a-target="preview-card-image-link"] img,
  [data-a-target="search-input"], [data-a-target="chat-input"], .chat-input__textarea,
  [class*="ScAvatar"], [class*="ScAvatar"] img, [class*="ScThumbnail"],
  [class*="ScCardImage"], [class*="ScInputBase"], [class*="ScTagCore"], [class*="ScBalloon"],
  [class*="ScCoreButton"], [class*="ScIconButton"], [class*="ScToken"]
) { border-radius: 3px !important; }
/* Twitch clips notification and Bits controls on their wrappers as well. */
html body .channel-info-content :is(div,span,a):has(> :is(button,[role="button"])),
html body .channel-info-content :is(div,span):has(> :is(div,span) > button),
html body .channel-info-content :is(button,[role="button"]) :is(span,div),
html body :is([data-a-target*="notification" i],[data-a-target*="bits" i],[data-test-selector*="bits" i]):is(button,div,a,span),
html body .channel-info-content :is(button,[role="button"]) { border-radius:3px!important; }
/* The channel Follow animation clips the button at two separate ancestors. */
html body .channel-info-content div:has(> :is([data-a-target="follow-button"], [data-a-target="unfollow-button"])),
html body .channel-info-content div:has(> div > div > div > div > :is([data-a-target="follow-button"], [data-a-target="unfollow-button"])),
html body :is([data-a-target="follow-button"], [data-test-selector="follow-button"],
  [data-a-target="unfollow-button"], [data-test-selector="unfollow-button"],
  .follow-btn, .follow-btn__follow-button, .follow-btn__unfollow-button,
  [class*="ScCoreButton"], [class*="ScButtonIcon"]) :is(div, span),
html body :is([data-a-target="follow-button"], [data-test-selector="follow-button"],
  [data-a-target="unfollow-button"], [data-test-selector="unfollow-button"], .follow-btn),
html body :is(button, [role="button"])::before,
html body :is(button, [role="button"])::after { border-radius: 3px !important; }`;

/** Override the semantic variables, and the numbered brand shades Twitch also uses directly, notably on dashboard analytics. */
function accentVars({ fill, ink, under, text }: Accent): string {
  const palette = [-94,-88,-78,-66,-54,-40,-28,-16,0,16,32,48,65,80,92].map((amount, i) => {
    const tint = amount ? `color-mix(in srgb, ${fill}, ${amount < 0 ? 'black' : 'white'} ${Math.abs(amount)}%)` : fill;
    return `--color-twitch-purple-${i + 1}: ${tint} !important;`;
  }).join('\n');
  // `accent` surfaces carry Twitch's own white text (directory tabs, banners, callouts).
  return `${palette}
    --color-twitch-purple: ${fill} !important;
    --color-brand: ${fill} !important;
    --color-brand-muted: var(--color-twitch-purple-8) !important;
    --color-brand-light: var(--color-twitch-purple-10) !important;
    --color-brand-dark: var(--color-twitch-purple-7) !important;
    --color-background-button-primary-default: ${fill} !important;
    --color-background-button-primary-hover: color-mix(in srgb, ${fill}, ${ink} 8%) !important;
    --color-background-button-primary-active: var(--color-twitch-purple-8) !important;
    --color-text-button-primary: ${ink} !important;
    --color-text-button-primary-default: ${ink} !important;
    --color-text-button-primary-hover: ${ink} !important;
    --color-text-button-primary-active: ${ink} !important;
    --color-background-button-brand: ${fill} !important;
    --color-background-button-brand-hover: var(--color-twitch-purple-8) !important;
    --color-background-toggle-checked: ${fill} !important;
    --color-background-progress: ${fill} !important;
    --color-background-accent: ${under} !important;
    --color-background-accent-alt: ${under} !important;
    --color-border-brand: ${fill} !important;
    --color-border-input-focus: ${fill} !important;
    --color-border-tab-active: ${fill} !important;
    --color-text-accent: var(--cyextv-link) !important;
    --color-text-link-active: var(--cyextv-link) !important;
    --color-text-brand: var(--cyextv-link) !important;
    --color-text-button-text: var(--cyextv-link) !important;
    --color-text-link: var(--cyextv-link) !important;
    --color-text-link-hover: var(--cyextv-link) !important;
    --color-text-tab-active: var(--cyextv-link) !important;
    --color-fill-brand: var(--cyextv-link) !important;
    --cyextv-link: ${text};`;
}

type Appearance = Pick<Settings, 'corners' | 'twitchAccent' | 'twitchColor'>;

export function twitchLayoutCss(s: Appearance): string {
  const corners = s.corners === 'sharp' ? sharpLayout : '';
  const dark = s.twitchAccent ? accentOn(s.twitchColor, DARK) : null;
  const light = dark && accentOn(s.twitchColor, LIGHT);
  if (!dark || !light) return corners;
  return corners + `
@media (forced-colors: none) {
  html:root, html body, html .tw-root--theme-dark, html .tw-root--theme-light {
    ${accentVars(dark)}
  }
  html .tw-root--theme-light, html.tw-root--theme-light body {
    ${accentVars(light)}
  }
  html body :is([data-a-target="follow-button"], [data-test-selector="follow-button"]):not(:disabled):not([aria-disabled="true"]) {
    background-color: var(--color-background-button-primary-default) !important;
    color: var(--color-text-button-primary) !important;
  }
  html body .navigation-link:is(.active, :hover), html body .navigation-link.active .tw-title {
    color: var(--cyextv-link) !important;
  }
  html body .navigation-link.active::after, html body .navigation-link.active::before {
    border-color: var(--color-border-tab-active) !important;
  }
  html body button.quick-action--purple:not(:disabled) {
    background-color: var(--color-background-button-primary-default) !important;
    color: var(--color-text-button-primary) !important;
  }
  html body button.quick-action--purple:not(:disabled):hover {
    background-color: var(--color-background-button-primary-hover) !important;
  }
  html body :is([data-a-target="follow-button"], [data-test-selector="follow-button"]):hover:not(:disabled):not([aria-disabled="true"]) {
    background-color: var(--color-background-button-primary-hover) !important;
  }
  /* Keep the Glitch mark in Twitch's palette, including the home link in creator tools. */
  html body :is([data-a-target="home-link"], [data-a-target="twitch-logo"], .tw-twitch-logo, .tw-logo, .top-nav__logo, .tw-svg--twitch) {
    --color-twitch-purple: #9147ff !important;
    --color-twitch-purple-9: #9147ff !important;
    --color-brand: #9147ff !important;
    --color-text-brand: #9147ff !important;
    color: #9147ff !important;
  }
  html body :is([data-a-target="home-link"], [data-a-target="twitch-logo"], .tw-twitch-logo, .top-nav__logo) svg {
    color:#9147ff !important;
    fill:currentColor !important;
  }
}`;
}

export function twitchChatCss(s: Settings): string {
  const rules: string[] = [];
  if (s.twitchCorners) {
    rules.push(`${controls.join(',')} { border-radius: ${s.corners === 'sharp' ? '3px' : '999px'} !important; }`);
  }
  const accent = s.twitchAccent ? accentOn(s.twitchColor, DARK) : null;
  if (accent) {
    const fill = `var(--color-background-button-primary-default, ${accent.fill})`;
    const text = `var(--color-text-button-primary, ${accent.ink})`;
    const enabled = `${send}:not(:disabled):not([aria-disabled="true"])`;
    rules.push(`@media (forced-colors: none) {
      ${enabled} { background-color: ${fill} !important; color: ${text} !important; }
      ${enabled}:hover { box-shadow: inset 0 0 0 2px color-mix(in srgb, ${text} 40%, transparent); }
      ${enabled}:focus-visible { outline: 2px solid ${fill} !important; outline-offset: 2px; box-shadow: 0 0 0 2px ${text}; }
    }`);
  }
  return rules.join('\n');
}
