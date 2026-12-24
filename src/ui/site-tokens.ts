// The shared look of everything we draw on Twitch and Kick: one set of custom properties on the
// site's <html>. They reach our panels in the page and inside our shadow roots (`all: initial`
// leaves custom properties alone), so the theme and the corner setting are settled here only.
import type { Theme } from '../settings';
import { resolveTheme } from './theme';

export const SITE_TOKENS_ID = 'cyextv-tokens';

export const SITE_TOKENS_CSS = `
html{--cx-r-s:8px;--cx-r-c:6px;--cx-r-i:50%;
--cx-surface:#1e1f23;--cx-raised:#26272c;--cx-over:#2d2e34;--cx-pick:#44454f;--cx-border:#43454d;--cx-field:#74767f;--cx-well:#18181b;
--cx-text:#e8e8ea;--cx-muted:#c5c6cc;--cx-dim:#a6a8b0;--cx-warn:#f0b35a;--cx-danger:#ff8589;--cx-danger-fill:#c9353a;--cx-live:#3fb27f;--cx-accent:#145aff;
--cx-lift:0 8px 24px rgba(0,0,0,.4)}
html[data-cyextv-site="kick"]{--cx-r-i:12px;--cx-surface:rgb(24,27,31);--cx-raised:rgb(35,39,43);--cx-over:rgb(46,50,55);--cx-pick:rgb(68,73,80);--cx-border:rgba(255,255,255,.14);--cx-well:rgb(9,11,15);--cx-text:#ffffff;--cx-muted:#d0d3d9;--cx-dim:#a9adb5}
html[data-cyextv-theme="light"]{--cx-surface:#ffffff;--cx-raised:#f4f4f6;--cx-over:#ececee;--cx-pick:#d5d6dd;--cx-border:#c4c6cc;--cx-field:#85878f;--cx-well:#ececee;
--cx-text:#1b1c20;--cx-muted:#3b3d44;--cx-dim:#5c5e67;--cx-warn:#8a5a00;--cx-danger:#b3261e;--cx-danger-fill:#c1352f;--cx-live:#1d7a52;
--cx-lift:0 8px 24px rgba(20,22,30,.18)}
html[data-cyextv-corners="sharp"]{--cx-r-s:3px;--cx-r-c:3px;--cx-r-i:3px}
`;

/** The icon buttons beside the message box: one rule for all of them, the size and corners of the site's own beside them. */
export const iconButtonCss = (sel: string): string => `
${sel}{all:unset;box-sizing:border-box;width:32px;height:32px;display:inline-flex;flex:none;align-self:center;vertical-align:middle;align-items:center;justify-content:center;border-radius:var(--cx-r-i);cursor:pointer;color:inherit;opacity:.8}
${sel}:hover,${sel}[aria-expanded="true"]{background:color-mix(in srgb,currentColor 14%,transparent);opacity:1}
@media (forced-colors:active){${sel}[aria-expanded="true"]{forced-color-adjust:none;background:Highlight;color:HighlightText}}
${sel}:focus-visible{outline:2px solid currentColor;outline-offset:-2px;opacity:1}
${sel}:active{opacity:.6}
${sel} svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
`;

/** A button with a fill of its own: it keeps it under the pointer, and stands out in contrast themes. */
export const filledCss = (button: string, fill: string, ink: string): string => `
${button},${button}:hover{background:${fill};border-color:${fill};color:${ink}}
${button}:hover{filter:brightness(.92)}
@media (forced-colors:active){${button},${button}:hover{forced-color-adjust:none;background:Highlight;border-color:Highlight;color:HighlightText}}
`;

/**
 * A small question over the page (ban by click, a large cheer): one surface and one kind of button for all of them.
 * `yes` is the button that acts; it keeps its own fill under the pointer.
 */
export const askCss = (sel: string, yes: string, fill: string, ink: string): string => `
${sel}{position:fixed;z-index:2147483000;box-sizing:border-box;max-width:min(320px,calc(100vw - 16px));gap:8px;padding:10px 12px;overflow-wrap:anywhere;background:var(--cx-surface);color:var(--cx-text);border:1px solid var(--cx-border);border-radius:var(--cx-r-s);box-shadow:var(--cx-lift);font:13px/1.45 Inter,system-ui,sans-serif}
${sel} button{box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--cx-border);border-radius:var(--cx-r-c);background:var(--cx-raised);color:inherit;font:600 13px/1 Inter,system-ui,sans-serif;white-space:nowrap;cursor:pointer}
${sel} button:hover{background:var(--cx-over)}
${filledCss(`${sel} button${yes}`, fill, ink)}
${sel} button:active{opacity:.6}
${sel} button:focus-visible{outline:2px solid var(--cx-text);outline-offset:2px}
`;

type Platform = 'twitch' | 'kick';

/** On "system" our parts match the site: Twitch's own light or dark (the OS until it says which), and Kick is always dark. */
export function siteTheme(theme: Theme, platform: Platform, prefersLight: boolean, root?: Element): 'dark' | 'light' {
  if (platform === 'kick') return theme === 'light' ? 'light' : 'dark';
  if (theme === 'system' && root?.classList.contains('tw-root--theme-light')) return 'light';
  if (theme === 'system' && root?.classList.contains('tw-root--theme-dark')) return 'dark';
  return resolveTheme(theme, prefersLight);
}

/** The theme last asked for in a document; its listeners follow Twitch and the OS while that is "system". */
const chosen = new WeakMap<Document, Theme>();

/** Puts the properties on the page and sets the site and theme they are read for. */
export function siteLook(doc: Document, theme: Theme, platform?: Platform): void {
  const root = doc.documentElement;
  if (!doc.getElementById(SITE_TOKENS_ID)) {
    const style = doc.createElement('style');
    style.id = SITE_TOKENS_ID;
    style.textContent = SITE_TOKENS_CSS;
    (doc.head ?? root).append(style);
  }
  const kick = /(^|\.)kick\.com$/.test(doc.location?.hostname ?? '');
  root.dataset.cyextvSite = platform ?? root.dataset.cyextvSite ?? (kick ? 'kick' : 'twitch');
  const mq = doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)');
  const set = () => {
    root.dataset.cyextvTheme = siteTheme(chosen.get(doc) ?? 'system', root.dataset.cyextvSite as Platform, mq?.matches ?? false, root);
  };
  const first = !chosen.has(doc);
  chosen.set(doc, theme);
  set();
  if (!first) return;
  mq?.addEventListener?.('change', set);
  new MutationObserver(set).observe(root, { attributes: true, attributeFilter: ['class'] });
}
