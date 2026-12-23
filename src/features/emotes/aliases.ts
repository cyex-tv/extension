// Emote aliases: your own name for an emote, for you only (kept on this device). Set it with a
// right-click on the emote in chat ("Rename for me", next to "Hide this emote"), or on the
// settings page. The alias shows in the emote's tooltip, and Tab and the suggestions find the
// emote by it; what goes into your message is still the real name, so everyone sees the emote.
import { EMOTE_CLASS } from '../../chat/render';
import { orToast } from '../../ui/not-saved';
import { ALIAS_LENGTH, type EmoteAlias, type LocalLists, localLists } from '../composer/lists';
import type { Feature, FeatureContext } from '../types';

const key = (provider: string, id: string) => `${provider}:${id}`;

/** The emote's tooltip with your alias first. */
export function aliasTitle(title: string, alias: string): string {
  return `${alias} (your name for it)\n${title}`;
}

/** Saves (or with an empty alias, removes) your alias for an emote. */
export async function setAlias(lists: LocalLists, emote: Omit<EmoteAlias, 'alias'>, alias: string, doc: Document = document): Promise<void> {
  const clean = alias.replace(/\s+/g, '').slice(0, ALIAS_LENGTH);
  const rest = lists.aliases.list().filter((a) => !(a.provider === emote.provider && a.id === emote.id));
  await orToast(doc, lists.aliases.set(clean && clean !== emote.name ? [...rest, { ...emote, alias: clean }] : rest));
}

export function emoteAliases(lists: LocalLists = localLists): Feature {
  let ctx: FeatureContext | null = null;
  let map = new Map<string, string>();
  let off: (() => void) | null = null;
  const TITLED = 'data-cyextv-alias';

  const mark = (wrap: HTMLElement) => {
    const alias = map.get(key(wrap.dataset.provider ?? '', wrap.dataset.id ?? ''));
    const base = wrap.dataset.cyextvTitle ?? wrap.title;
    if (alias) {
      if (!wrap.hasAttribute(TITLED)) wrap.dataset.cyextvTitle = base;
      wrap.setAttribute(TITLED, alias);
      if (ctx?.settings.tooltips) wrap.title = aliasTitle(base, alias);
    } else if (wrap.hasAttribute(TITLED)) {
      wrap.removeAttribute(TITLED);
      wrap.title = base;
      delete wrap.dataset.cyextvTitle;
    }
  };

  const refresh = () => {
    map = new Map(lists.aliases.list().map((a) => [key(a.provider, a.id), a.alias]));
    ctx?.doc.querySelectorAll<HTMLElement>(`.${EMOTE_CLASS}[data-id]`).forEach(mark);
  };

  return {
    id: 'emoteAliases',
    enabled: (s) => s.emoteFx.aliases,
    start(c) {
      ctx = c;
      off = lists.aliases.subscribe(refresh);
      refresh();
    },
    message(message) {
      if (!ctx || !map.size) return;
      const body = ctx.site.body(message);
      body?.querySelectorAll<HTMLElement>(`.${EMOTE_CLASS}[data-id]`).forEach(mark);
    },
    stop() {
      off?.();
      off = null;
      map = new Map();
      ctx?.doc.querySelectorAll<HTMLElement>(`[${TITLED}]`).forEach(mark);
      ctx = null;
    },
  };
}
