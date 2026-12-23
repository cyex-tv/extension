// Twitch's and Kick's own emotes for Tab completion and the suggestions after ":". The list is the
// one the emote menu loads (src/site-emotes.ts); with the menu off it is asked for here.
import { type SiteEmoteSet, askSiteEmotes, fetchKickEmotes, kickEmoteUrl, siteEmoteUrl, visibleSets } from '../../site-emotes';
import type { FeatureContext } from '../types';
import { type Caret, replaceBefore } from './editor';
import { askEmote } from './insert-event';

/** `key` is the menu's, so both count into the same uses. `locked`: only for subscribers, and you aren't known to be one. */
export type OwnEmote = { key: string; id: string; name: string; note: string; locked: boolean };

const ASK_AGAIN_MS = 30_000;
/** Badges on a line of yours that show you can use the channel's subscriber emotes. */
const SUBSCRIBED = ['subscriber', 'founder', 'broadcaster'];

type State = { channel: string; asked: number; subscribed: boolean; loaded: SiteEmoteSet[] | null; from: SiteEmoteSet[] | null; list: OwnEmote[] };
const states = new WeakMap<Document, State>();

function stateOf(ctx: FeatureContext): State | null {
  const channel = ctx.channel();
  if (!channel) return null;
  let s = states.get(ctx.doc);
  if (s?.channel !== channel.id) states.set(ctx.doc, (s = { channel: channel.id, asked: -Infinity, subscribed: ctx.site.self(ctx.doc) === channel.login, loaded: null, from: null, list: [] }));
  return s;
}

function load(ctx: FeatureContext, s: State) {
  if (ctx.now() - s.asked < ASK_AGAIN_MS) return;
  s.asked = ctx.now();
  const view = ctx.doc.defaultView;
  void (ctx.site.platform === 'twitch' ? askSiteEmotes(ctx.doc, s.channel) : fetchKickEmotes(ctx.channel()!.login, view?.fetch?.bind(view))).then((sets) => {
    if (sets?.length) s.loaded = sets;
  });
}

/** The site's emotes for the channel shown, by name once each; empty until they are here (asking starts then). */
export function ownEmotes(ctx: FeatureContext): OwnEmote[] {
  const s = stateOf(ctx);
  if (!s) return [];
  const sets = visibleSets.get(ctx.doc) ?? s.loaded;
  if (!sets) {
    // The emote menu, when it runs, is asking already.
    if (!('cyextvEmoteMenu' in ctx.doc.documentElement.dataset)) load(ctx, s);
    return [];
  }
  if (s.from !== sets) {
    const site = ctx.site.platform === 'kick' ? 'Kick' : 'Twitch';
    const byName = new Map<string, OwnEmote>();
    for (const set of sets) {
      const locked = !!set.subscribers && !s.subscribed;
      for (const e of set.emotes) {
        const had = byName.get(e.name);
        if (!had || (had.locked && !locked)) byName.set(e.name, { key: `${ctx.site.platform}:${e.id}`, id: e.id, name: e.name, note: locked ? `${site}, subscribers` : site, locked });
      }
    }
    s.from = sets;
    s.list = [...byName.values()];
  }
  return s.list;
}

/** A line of yours in this channel: its badges can show that you subscribe. */
export function sawOwnBadges(ctx: FeatureContext, badges: readonly string[]): void {
  const s = stateOf(ctx);
  if (!s || s.subscribed || !badges.some((b) => SUBSCRIBED.includes(b))) return;
  s.subscribed = true;
  s.from = null;
}

export const ownPicture = (ctx: FeatureContext, id: string): string => (ctx.site.platform === 'kick' ? kickEmoteUrl(id) : siteEmoteUrl(id, 1, ctx.settings.animations !== 'on'));

/** Puts the emote in place of the `length` characters before the caret; what the box now ends with, or null when it didn't take it. */
export function insertOwn(ctx: FeatureContext, field: HTMLElement, caret: Caret, length: number, e: OwnEmote): string | null {
  const name = `${e.name} `;
  // Kick's go in as an emote; the code as text is the way out when its editor won't take one.
  if (ctx.site.platform === 'kick' && askEmote(ctx.doc, field, e.id, e.name, length)) return name;
  const text = ctx.site.platform === 'kick' ? `[emote:${e.id}:${e.name}] ` : name;
  return replaceBefore(ctx.doc, field, caret, length, text) ? text : null;
}
