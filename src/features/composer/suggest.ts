// Emote suggestions while typing (cyex deck and 7TV have them): after ":" and two letters (the
// default), or for any word of three letters ("always"), a short list of matching emotes from
// every provider and the site's own, your aliases for them, and emoji when asked. Up and Down choose, Tab or Enter
// put it in, Esc closes; the pointer works too. The message box keeps the focus throughout.
// While it is open the site's own list stays out of sight, so there is only ever one.
// Matching is "starts with" (default) or "includes"; names that start with it come first.
import type { Emote } from '../../providers/types';
import { cdnUrl } from '../../providers/cdn';
import { completions } from '../../chat/modifiers';
import { PROVIDER_LABEL } from '../../popup/model';
import type { ColonMode, MatchMode } from '../chat-settings';
import type { Feature, FeatureContext } from '../types';
import { SPACE, caretOf, replaceBefore } from './editor';
import { EMOJI } from './emoji';
import { type EmoteAlias, type LocalLists, localLists } from './lists';
import { type OwnEmote, insertOwn, ownEmotes, ownPicture } from './own-emotes';
import { type Popover, openPopover, place } from './popover';

export const SUGGEST_MAX = 5;
const HOST_ID = 'cyextv-suggest';
/** On the page while an emote is being typed after ":" ("typing"), and while our list shows ("open"). */
const STATE = 'cyextvSuggest';
/** Twitch's own list, for commands and names too. */
const SITE_LIST = '.autocomplete-match-list';
/**
 * Twitch's list hides while ours is open, with the frame it sits in unless that holds more (a reply).
 * When only Twitch knows a match, its list keeps to about five rows and scrolls.
 */
export const CSS = `
html[data-cyextv-suggest="open"] div:has(> ${SITE_LIST}),
html[data-cyextv-suggest="open"] .chat-input-tray__open:has(${SITE_LIST}):not(:has(button:not(${SITE_LIST} *))){display:none!important}
html[data-cyextv-suggest="typing"] :is(${SITE_LIST},${SITE_LIST} .scrollable-area){max-height:200px!important}`;

export type Suggestion = { label: string; insert: string; emote?: Emote; own?: OwnEmote; glyph?: string; note: string };

/** The word being typed, as a query: null when nothing should be suggested. */
export function queryOf(word: string, mode: ColonMode): { query: string; colon: boolean } | null {
  if (mode === 'off' || !word) return null;
  if (word.startsWith(':')) return word.length >= 3 ? { query: word.slice(1), colon: true } : null;
  if (mode === 'always' && word.length >= 3 && !/^[@/]/.test(word)) return { query: word, colon: false };
  return null;
}

const matches = (name: string, q: string, match: MatchMode) => (match === 'includes' ? name.toLowerCase().includes(q) : name.toLowerCase().startsWith(q));

/**
 * Suggestions for `query`: names starting with it first, then shorter ones; at most SUGGEST_MAX. The
 * site's subscriber emotes come last while you aren't known to subscribe, and say so.
 */
export function suggestions(
  query: string,
  o: { emotes: readonly Emote[]; own?: readonly OwnEmote[]; aliases: readonly EmoteAlias[]; emoji: boolean; match: MatchMode; colon: boolean },
): Suggestion[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const out: Suggestion[] = [];
  if (o.aliases.length) {
    const byKey = new Map(o.emotes.map((e) => [`${e.provider}:${e.id}`, e]));
    for (const a of o.aliases) {
      const e = byKey.get(`${a.provider}:${a.id}`);
      if (e && matches(a.alias, q, o.match)) out.push({ label: a.alias, insert: e.name, emote: e, note: `${e.name}, your alias` });
    }
  }
  // One entry per name: the site's own emote is what chat shows for it, unless you can't use it.
  const own = o.own?.filter((e) => matches(e.name, q, o.match)) ?? [];
  const site = new Set(own.filter((e) => !e.locked).map((e) => e.name));
  const ours = new Set<string>();
  for (const e of o.emotes) {
    if (site.has(e.name) || !matches(e.name, q, o.match)) continue;
    ours.add(e.name);
    out.push({ label: e.name, insert: e.name, emote: e, note: PROVIDER_LABEL[e.provider] });
  }
  for (const e of own) if (!ours.has(e.name)) out.push({ label: e.name, insert: e.name, own: e, note: e.note });
  // Emoji only after a colon: in "always" mode plain words would fill the list with them.
  if (o.emoji && o.colon) for (const [code, glyph] of EMOJI) if (matches(code, q, o.match)) out.push({ label: `:${code}:`, insert: glyph, glyph, note: 'Emoji' });
  const starts = (s: Suggestion) => (s.label.replace(/^:/, '').toLowerCase().startsWith(q) ? 0 : 1);
  const locked = (s: Suggestion) => (s.own?.locked ? 1 : 0);
  // Stable sort: within a tie the provider order of the index stays.
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => locked(a.s) - locked(b.s) || starts(a.s) - starts(b.s) || a.s.label.length - b.s.label.length || a.i - b.i)
    .slice(0, SUGGEST_MAX)
    .map((x) => x.s);
}

/** After `Name+` (Name a known emote): the codes, with their names. Null when the word isn't that. */
export function modifierSuggestions(word: string, find: (name: string) => Emote | undefined): Suggestion[] | null {
  const list = completions(word, (n) => !!find(n));
  if (!list.length) return null;
  const emote = find(word.split('+')[0]!);
  return list.map((c) => ({ label: c.word, insert: c.word, ...(emote ? { emote } : {}), note: c.name }));
}

export function emoteSuggest(lists: LocalLists = localLists): Feature {
  let ctx: FeatureContext | null = null;
  let pop: Popover | null = null;
  let shown: Suggestion[] = [];
  let pickIndex = 0;
  let typed = '';
  let style: HTMLStyleElement | null = null;
  let recheck: ReturnType<typeof setTimeout> | undefined;

  const mark = (state: 'open' | 'typing' | null) => {
    const data = ctx?.doc.documentElement.dataset;
    if (!data) return;
    if (state) data[STATE] = state;
    else delete data[STATE];
  };

  const close = () => {
    pop?.close();
    pop = null;
    shown = [];
    mark(null);
  };

  const apply = (s: Suggestion) => {
    if (!ctx) return;
    const box = ctx.site.chatInput(ctx.doc);
    const caret = box ? caretOf(ctx.doc, box) : null;
    close();
    if (!box || !caret || caret.before.split(SPACE).pop() !== typed) return;
    if (s.own) insertOwn(ctx, box, caret, typed.length, s.own);
    else replaceBefore(ctx.doc, box, caret, typed.length, `${s.insert} `);
  };

  const draw = (box: HTMLElement) => {
    if (!ctx) return;
    const doc = ctx.doc;
    pop ??= openPopover(doc, HOST_ID, ctx.settings.theme, 'Emote suggestions');
    const list = doc.createElement('ul');
    list.className = 'list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Emote suggestions');
    shown.forEach((s, i) => {
      const li = doc.createElement('li');
      li.className = 'item';
      li.id = `cyextv-suggest-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === pickIndex));
      const pic = doc.createElement('span');
      pic.className = 'pic';
      li.append(pic);
      if (s.emote || s.own) {
        const img = doc.createElement('img');
        const still = s.emote?.animated && ctx!.settings.animations !== 'on' && s.emote.stills?.length ? s.emote.stills : s.emote?.images;
        img.src = still ? cdnUrl(still[0]!.url) : ownPicture(ctx!, s.own!.id);
        img.alt = '';
        img.loading = 'lazy';
        pic.append(img);
      } else if (s.glyph) {
        const g = doc.createElement('span');
        g.className = 'glyph';
        g.textContent = s.glyph;
        pic.append(g);
      }
      const name = doc.createElement('span');
      name.textContent = s.label;
      const note = doc.createElement('span');
      note.className = 'note';
      note.textContent = s.note;
      li.append(name, note);
      // Keep the box focused: the pick happens on click.
      li.addEventListener('mousedown', (e) => e.preventDefault());
      li.addEventListener('click', () => apply(s));
      list.append(li);
    });
    pop.panel.replaceChildren(list);
    place(pop, box);
  };

  const update = () => {
    if (!ctx) return;
    const box = ctx.site.chatInput(ctx.doc);
    const caret = box ? caretOf(ctx.doc, box) : null;
    if (!box || !caret) return close();
    const word = caret.before.split(SPACE).pop() ?? '';
    const c = ctx.settings.composer;
    const mods = ctx.settings.emoteFx.modifiers ? modifierSuggestions(word, (n) => ctx!.index.mine(n)) : null;
    const q = mods ? null : queryOf(word, c.colon);
    if (!q && !mods) return close();
    shown = mods ?? suggestions(q!.query, { emotes: ctx.index.all(), own: ownEmotes(ctx), aliases: ctx.settings.emoteFx.aliases ? lists.aliases.list() : [], emoji: c.emoji, match: c.match, colon: q!.colon });
    if (!shown.length) {
      close();
      if (q?.colon) mark('typing');
      return;
    }
    typed = word;
    pickIndex = 0;
    draw(box);
    mark('open');
  };

  /** The open list, once the word it is for has changed or the caret has left it. */
  const refresh = () => {
    if (!pop || !ctx) return;
    const box = ctx.site.chatInput(ctx.doc);
    const caret = box ? caretOf(ctx.doc, box) : null;
    if (caret?.before.split(SPACE).pop() !== typed) update();
  };

  // Twitch's editor takes many edits itself (deleting, a first letter in an empty box) and cancels
  // the browser's, so no `input` follows: look again once it has made them.
  const onBefore = (e: Event) => {
    const box = ctx?.site.chatInput(ctx.doc);
    if (!box || !(e.target instanceof Node) || !box.contains(e.target) || (e as InputEvent).isComposing) return;
    clearTimeout(recheck);
    recheck = setTimeout(() => (pop ? refresh() : update()));
  };

  const onInput = (e: Event) => {
    if (!ctx) return;
    const box = ctx.site.chatInput(ctx.doc);
    if (box && e.target instanceof Node && box.contains(e.target)) {
      if ((e as InputEvent).isComposing) close();
      else update();
    }
  };

  // On the window, before the document's handlers (Tab completion, sending on Enter).
  const onKey = (e: KeyboardEvent) => {
    if (!pop || !shown.length || !ctx) return;
    if (e.isComposing || (e as KeyboardEvent & { cyextv?: boolean }).cyextv) return close();
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const box = ctx.site.chatInput(ctx.doc);
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return;
    if (e.key === 'Escape') {
      close();
      // The site's list, hidden until now, closes on the same press.
      if (ctx.doc.querySelector(SITE_LIST)) return;
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      pickIndex = (pickIndex + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      draw(box);
    } else if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
      apply(shown[pickIndex]!);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const onBlur = (e: FocusEvent) => {
    const box = ctx?.site.chatInput(ctx.doc);
    if (box && e.target instanceof Node && box.contains(e.target)) close();
  };

  return {
    id: 'emoteSuggest',
    providedBy: ['7tv'],
    enabled: (s) => s.composer.colon !== 'off',
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-emoteSuggest';
      style.textContent = CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      c.doc.addEventListener('beforeinput', onBefore, true);
      c.doc.addEventListener('input', onInput, true);
      c.doc.addEventListener('selectionchange', refresh);
      c.doc.addEventListener('focusout', onBlur, true);
      c.doc.defaultView?.addEventListener('keydown', onKey, true);
    },
    stop() {
      close();
      clearTimeout(recheck);
      style?.remove();
      style = null;
      ctx?.doc.removeEventListener('beforeinput', onBefore, true);
      ctx?.doc.removeEventListener('input', onInput, true);
      ctx?.doc.removeEventListener('selectionchange', refresh);
      ctx?.doc.removeEventListener('focusout', onBlur, true);
      ctx?.doc.defaultView?.removeEventListener('keydown', onKey, true);
      ctx = null;
    },
  };
}
