// Streamer mode: on by itself while you're live on your own channel (Twitch: your login is the
// channel's and the page shows the live uptime or viewer count), always, or never; Alt+Shift+S
// flips it for this tab. While on it hides link previews (ours and the site's cards), avatars,
// our mod notes and whispers with one stylesheet, and the shared state (./state) keeps our
// sounds and desktop notifications quiet. Nothing of the site is removed.
import { loginFromPath } from '../../sites/index';
import { notice, onTick, part, rules, styleSheet } from '../page/ui';
import type { Feature, FeatureContext } from '../types';
import { type StreamerPart, streamer } from './state';

export const STREAMER_STYLE = 'cyextv-streamer-style';
export const streamerClass = (p: StreamerPart) => `cyextv-streamer-${p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
/** The CSS parts (the others are read from the state by their features). */
const CSS_PARTS = ['links', 'avatars', 'modNotes', 'whispers'] as const;

/** The rules, each under its class on <html>: what is hidden while that part is on. */
export function streamerCss(ctx: Pick<FeatureContext, 'site'>): string {
  const page = ctx.site.page;
  const hide = 'display: none !important;';
  return [
    rules(`html.${streamerClass('links')}`, [...(ctx.site.hide.linkCards ?? []), '#cyextv-link-card'], hide),
    rules(`html.${streamerClass('avatars')}`, page?.avatars ?? ctx.site.avatars ?? [], 'visibility: hidden !important;'),
    rules(`html.${streamerClass('modNotes')}`, ['.cyextv-mod-note', '[data-cyextv-usercard-notes]'], hide),
    rules(`html.${streamerClass('whispers')}`, page?.whispers ?? [], hide),
  ].join('\n');
}

/** You, live on your own channel: the channel in the address is yours and the page says it's live. */
export function liveOnOwnChannel(ctx: Pick<FeatureContext, 'site' | 'doc'>, path: string): boolean {
  const me = ctx.site.self(ctx.doc);
  const here = loginFromPath(path);
  return !!me && me === here && !!part(ctx.site, ctx.doc, 'liveNow');
}

/** Alt+Shift+S, on any layout (the key's place, not its letter). */
export const isShortcut = (e: KeyboardEvent) => e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyS';

export function streamerMode(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let off: (() => void) | null = null;
  let untick: (() => void) | null = null;

  const apply = () => {
    const root = ctx?.doc.documentElement;
    if (!root) return;
    for (const p of CSS_PARTS) root.classList.toggle(streamerClass(p), streamer.hides(p));
  };
  const key = (e: KeyboardEvent) => {
    if (!ctx || !isShortcut(e)) return;
    e.preventDefault();
    const on = streamer.toggle();
    notice(ctx.doc, ctx.settings, on ? 'Streamer mode on' : 'Streamer mode off');
  };

  return {
    id: 'streamerMode',
    enabled: (s) => !!s.streamer && (s.streamer.when !== 'never' || s.streamer.shortcut),
    start(c) {
      ctx = c;
      streamer.configure(c.settings.streamer);
      style = styleSheet(c.doc, STREAMER_STYLE, streamerCss(c));
      off = streamer.onChange(apply);
      apply();
      if (c.settings.streamer.shortcut) c.doc.addEventListener('keydown', key, true);
      if (c.settings.streamer.when === 'auto' && c.site.page) {
        const look = () => streamer.setLive(liveOnOwnChannel(c, c.doc.location?.pathname ?? '/'));
        look();
        untick = onTick(c.doc, look);
      }
    },
    stop() {
      off?.();
      untick?.();
      off = untick = null;
      const root = ctx?.doc.documentElement;
      for (const p of CSS_PARTS) root?.classList.remove(streamerClass(p));
      ctx?.doc.removeEventListener('keydown', key, true);
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
