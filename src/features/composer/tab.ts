// Tab completion in the message box: emotes from every provider, the site's own and the chatters seen, ranked
// by `rank.ts`. Tab again cycles, Shift+Tab goes back, any other key ends the cycle. With no
// candidate the key is left to the site's own completion.
import type { Feature, FeatureContext } from '../types';
import { type Caret, SPACE, caretOf, emoteBefore, replaceBefore } from './editor';
import { type Cand, complete } from './rank';
import { type Store, emoteKey, storeFor } from './store';
import { commandNames } from './commands';
import { localLists } from './lists';
import { completions } from '../../chat/modifiers';
import { RoleWatch } from '../moderation/roles';
import { ownNames } from '../highlights/match';
import { type OwnEmote, insertOwn, ownEmotes, sawOwnBadges } from './own-emotes';
import { type Carousel, openCarousel } from './carousel';
import type { Emote } from '../../providers/types';

export const MAX_CHATTERS = 500;

type Item = Cand & { key?: string; own?: OwnEmote; emote?: Emote };

type Cycle = {
  field: HTMLElement;
  list: Item[];
  i: number;
  /** What the box holds for the current pick (the caret sits right after it). */
  inserted: string;
  at: boolean;
  first: boolean;
};

/** What goes into the box for a pick. */
export function insertion(name: string, kind: Cand['kind'], opts: { at: boolean; first: boolean; comma: boolean }): string {
  if (kind === 'emote' || kind === 'command') return `${name} `;
  const comma = opts.comma && opts.first;
  return `${opts.at || comma ? '@' : ''}${name}${comma ? ',' : ''} `;
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

export function tabComplete(): Feature {
  let ctx: FeatureContext | null = null;
  let store: Store | null = null;
  /** login (lower case) -> name shown, oldest first. */
  const chatters = new Map<string, string>();
  let cycle: Cycle | null = null;
  let carousel: Carousel | null = null;
  let channelId: string | null = null;
  let roles: RoleWatch | null = null;
  let mine = new Set<string>();

  /** Your own message says what you are here. */
  const sawMine = (c: FeatureContext, badges: string[]) => {
    roles?.sawOwnLine(badges);
    sawOwnBadges(c, badges);
  };

  const endCycle = () => {
    const c = cycle;
    cycle = null;
    carousel?.close();
    carousel = null;
    const pick = c?.list[c.i];
    if (pick?.key) store?.bump(pick.key);
  };

  const candidates = (query: string, mention: boolean, first: boolean): Item[] => {
    if (!ctx) return [];
    // "/" at the start: the site's commands (mod ones for mods) and your own.
    if (query.startsWith('/')) {
      if (!first || !ctx.settings.composer.commandCompletion) return [];
      const names = commandNames(ctx.site.platform, !!roles?.role(), ctx.settings.composer.commands ? localLists.commands.list() : []);
      return complete(query, names.map((name) => ({ name, kind: 'command' as const })), ctx.settings.order).filter((c) => c.name.toLowerCase().startsWith(query.toLowerCase()));
    }
    // "Name+" with Name an emote: the modifier codes after it.
    if (!mention && ctx.settings.emoteFx.modifiers && query.includes('+')) {
      const known = completions(query, (n) => !!ctx!.index.find(n));
      const emote = ctx.index.find(query.split('+')[0]!);
      if (known.length && emote) return known.map((c) => ({ name: c.word, kind: 'emote' as const, provider: emote.provider, emote }));
    }
    const items: Item[] = [];
    const aliased: Item[] = [];
    // Your aliases for emotes find the emote; its real name goes in.
    if (!mention && ctx.settings.emoteFx.aliases) {
      const byKey = new Map(ctx.index.all().map((e) => [emoteKey(e), e]));
      for (const a of localLists.aliases.list()) {
        const e = byKey.get(`${a.provider}:${a.id}`);
        if (e && a.alias.toLowerCase().startsWith(query.toLowerCase()) && !aliased.some((x) => x.name === e.name)) aliased.push({ name: e.name, kind: 'emote', provider: e.provider, key: emoteKey(e), emote: e });
      }
    }
    // The site's own first: both sites draw their own emote for a name a provider has too.
    if (!mention) for (const e of ownEmotes(ctx)) if (!e.locked) items.push({ name: e.name, kind: 'emote', key: e.key, own: e });
    if (!mention) for (const e of ctx.index.all()) items.push({ name: e.name, kind: 'emote', provider: e.provider, key: emoteKey(e), emote: e });
    for (const name of chatters.values()) items.push({ name, kind: 'chatter' });
    const ranked = complete(query, items, ctx.settings.order);
    return aliased.length ? [...aliased, ...ranked.filter((r) => !aliased.some((a) => a.name === r.name))] : ranked;
  };

  const apply = (c: Cycle, caret: Caret, length: number): boolean => {
    const pick = c.list[c.i]!;
    if (pick.own) {
      const put = insertOwn(ctx!, c.field, caret, length, pick.own);
      if (put !== null) c.inserted = put;
      return put !== null;
    }
    const text = insertion(pick.name, pick.kind, { at: c.at, first: c.first, comma: ctx!.settings.chat.mentionComma });
    if (!replaceBefore(ctx!.doc, c.field, caret, length, text)) return false;
    c.inserted = text;
    return true;
  };

  /** Both sites' boxes make their own emote of a name they have too; the next pick replaces that emote. */
  const held = (c: Cycle, caret: Caret): number | null => {
    const name = c.list[c.i]!.name;
    if (!caret.before.trim() && emoteBefore(caret) === name) return name.length + caret.before.length;
    return caret.before.endsWith(c.inserted) ? c.inserted.length : null;
  };

  /** Goes `by` picks on, round and round. False when the pick isn't before the caret any more. */
  const step = (c: Cycle, caret: Caret, by: number, quick: boolean): boolean => {
    const length = held(c, caret);
    if (length === null) return false;
    const n = c.list.length;
    const was = c.i;
    c.i = (((c.i + by) % n) + n) % n;
    if (!apply(c, caret, length)) {
      c.i = was;
      return false;
    }
    carousel?.go(by, quick);
    return true;
  };

  /** The pictures above the box; only where there are emotes to show. */
  const preview = (c: Cycle) => {
    if (!ctx?.settings.chat.tabPreview || !c.list.some((x) => x.kind === 'emote')) return;
    carousel = openCarousel(ctx, c.field, c.list, (by) => {
      const caret = ctx && cycle === c ? caretOf(ctx.doc, c.field) : null;
      if (!caret || !step(c, caret, by, false)) endCycle();
    });
  };

  // Leaving the box, or a click anywhere but on the pictures, ends the cycle.
  const onLeave = (e: Event) => {
    if (cycle && e.target instanceof Node && (e.type === 'pointerdown' ? !carousel?.holds(e) : cycle.field.contains(e.target))) endCycle();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!ctx || MODIFIER_KEYS.has(e.key)) return;
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.defaultPrevented) {
      if (cycle) endCycle();
      // Typing: the site's emotes are fetched by the time Tab is pressed.
      ownEmotes(ctx);
      return;
    }
    const field = ctx.site.chatInput(ctx.doc);
    if (!field || !(e.target instanceof Node) || !field.contains(e.target)) {
      if (cycle) endCycle();
      return;
    }
    const caret = caretOf(ctx.doc, field);
    const word = caret?.before.split(SPACE).pop() ?? '';
    // While cycling, Tab never moves on to the site's buttons. Its editor may still be redrawing the
    // last pick: then this one goes in a frame later. A word there is new text (dictated or dropped).
    if (cycle && cycle.field === field) {
      const c = cycle;
      const by = e.shiftKey ? -1 : 1;
      const went = !!caret && step(c, caret, by, e.repeat);
      if (went || !word) {
        e.preventDefault();
        e.stopPropagation();
        if (!went) {
          requestAnimationFrame(() => {
            const again = ctx && cycle === c ? caretOf(ctx.doc, field) : null;
            if (again) step(c, again, by, true);
          });
        }
        return;
      }
    }
    if (cycle) endCycle();
    if (!caret) return;

    const mention = word.startsWith('@');
    const query = mention ? word.slice(1) : word;
    if (!query) return;
    const text = caret.all();
    const first = text.slice(0, text.length - word.length).trim() === '';
    const list = candidates(query, mention, first);
    if (list.length === 0) return;
    cycle = { field, list, i: 0, inserted: '', at: mention, first };
    if (!apply(cycle, caret, word.length)) {
      cycle = null;
      return;
    }
    preview(cycle);
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    id: 'tabComplete',
    providedBy: ['7tv', 'bttv', 'ffz'],
    enabled: (s) => s.chat.tabComplete,
    start(c) {
      ctx = c;
      store = storeFor(c.local);
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      roles = new RoleWatch(c.doc, () => mine, () => c.channel()?.login ?? null);
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('focusout', onLeave, true);
      c.doc.addEventListener('pointerdown', onLeave, true);
    },
    message(message, info) {
      if (!ctx || !info.login) return;
      if (mine.has(info.login)) sawMine(ctx, ctx.site.badges(message));
      // Another channel: its chatters, not the last one's.
      const id = ctx.channel()?.id ?? null;
      if (id && id !== channelId) {
        if (channelId) chatters.clear();
        channelId = id;
      }
      const shown = ctx.site.nameElement(message)?.textContent?.trim();
      // Keep the display name only when it is the login in other letters ("Nora_Byte").
      const name = shown && shown.toLowerCase() === info.login ? shown : info.login;
      // Re-insert so the most recent chatter is last; drop the oldest past the cap.
      chatters.delete(info.login);
      chatters.set(info.login, name);
      if (chatters.size > MAX_CHATTERS) chatters.delete(chatters.keys().next().value as string);
    },
    // Your last message may not be drawn (Kick draws only the rows near the view).
    heard(info) {
      if (!ctx || !info.login || !mine.has(info.login)) return;
      sawMine(ctx, info.badges);
    },
    stop() {
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.removeEventListener('focusout', onLeave, true);
      ctx?.doc.removeEventListener('pointerdown', onLeave, true);
      if (cycle) endCycle();
      roles?.leave();
      roles = null;
      ctx = null;
      store = null;
    },
  };
}
