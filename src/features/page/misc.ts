// Whispers (never, only in full screen, or always hidden) and claiming finished drops.
import { clickable } from '../cleanup/auto-claim';
import type { Feature } from '../types';
import { part, rules, styleSheet } from './ui';

export const WHISPERS_STYLE = 'cyextv-whispers-style';
const WHISPERS_CLASS = { always: 'cyextv-whispers-always', fullscreen: 'cyextv-whispers-fullscreen' } as const;

/** The rules: always, or only while something on the page is full screen. */
export function whispersCss(selectors: readonly string[]): string {
  return [
    rules(`html.${WHISPERS_CLASS.always}`, selectors, 'display: none !important;'),
    rules(`html.${WHISPERS_CLASS.fullscreen}:has(:fullscreen)`, selectors, 'display: none !important;'),
  ].join('\n');
}

/** Whisper windows and the whisper button, hidden with CSS. Whispers still arrive. */
export function whispersHide(): Feature {
  let style: HTMLStyleElement | null = null;
  let root: HTMLElement | null = null;
  return {
    id: 'whispersHide',
    enabled: (s) => s.page?.whispers === 'always' || s.page?.whispers === 'fullscreen',
    start(ctx) {
      const list = ctx.site.page?.whispers;
      const when = ctx.settings.page.whispers;
      if (!list || when === 'never') return;
      style = styleSheet(ctx.doc, WHISPERS_STYLE, whispersCss(list));
      root = ctx.doc.documentElement;
      root.classList.add(WHISPERS_CLASS[when]);
    },
    stop() {
      root?.classList.remove(WHISPERS_CLASS.always, WHISPERS_CLASS.fullscreen);
      style?.remove();
      style = null;
      root = null;
    },
  };
}

export const DROPS_POLL_MS = 5000;
export const DROPS_COOLDOWN_MS = 10_000;

/**
 * Claims a finished drop by clicking Twitch's own claim button, where Twitch draws one on the
 * page you're on (the inventory page, a drop card over chat). Nothing is asked of Twitch beyond
 * that click; drops Twitch doesn't offer a button for on the page are left alone.
 */
export function claimDrops(): Feature {
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    id: 'claimDrops',
    enabled: (s) => s.page?.claimDrops === true,
    start(ctx) {
      if (!ctx.site.page) return;
      let last = -Infinity;
      timer = setInterval(() => {
        const now = ctx.now();
        if (now - last < DROPS_COOLDOWN_MS) return;
        const button = part(ctx.site, ctx.doc, 'dropClaim') as HTMLElement | null;
        if (!clickable(button)) return;
        last = now;
        button.click();
      }, DROPS_POLL_MS);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
