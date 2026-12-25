// @vitest-environment jsdom
// Kick's and Twitch's own emotes in Tab completion and in the suggestions after ":".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { INSERT_EVENT } from '../src/features/composer/insert-event';
import { makeLists } from '../src/features/composer/lists';
import { ownEmotes } from '../src/features/composer/own-emotes';
import { POPOVER_CSS } from '../src/features/composer/popover';
import { emoteSuggest, suggestions } from '../src/features/composer/suggest';
import { tabComplete } from '../src/features/composer/tab';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import type { Emote } from '../src/providers/types';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS } from '../src/settings';
import { type SiteEmoteSet, visibleSets } from '../src/site-emotes';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const seven = (name: string): Emote => ({ provider: '7tv', id: `7${name}`, name, zeroWidth: false, animated: false, images: [{ scale: 1, url: `https://cdn.7tv.app/emote/${name}/1x.webp`, width: 28, height: 28 }] });
const SETS: SiteEmoteSet[] = [
  { owner: null, title: 'Chan subscribers', subscribers: true, emotes: [{ id: '9', name: 'KEKSub' }] },
  { owner: null, emotes: [{ id: '37', name: 'KEKW' }, { id: '38', name: 'KEKLEO' }] },
];
let channel = 1000;
function context(site: Site, emotes: Emote[] = [], extra: Partial<FeatureContext> = {}): FeatureContext {
  const index = new EmoteIndex(DEFAULT_ORDER);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes }]);
  const id = String(channel);
  return { doc: document, site, settings: DEFAULTS, index, now: () => 100_000, channel: () => ({ platform: site.platform, id, login: 'chan' }), others: () => [], local: null, ...extra };
}

/** What the box was asked to take; it takes everything. */
let asked: { text?: string; emote?: { id: string; name: string }; replace?: number }[] = [];
const take = (e: Event) => (asked.push(JSON.parse((e as CustomEvent<string>).detail)), e.preventDefault());
let feature: Feature | undefined;

function type(site: Site, text: string): HTMLElement {
  document.body.innerHTML = site.platform === 'kick'
    ? `<div data-testid="chat-input" data-lexical-editor="true" contenteditable="true"><p><span data-lexical-text="true">${text}</span></p></div>`
    : `<div data-a-target="chat-input" data-slate-editor="true" contenteditable="true"><span>${text}</span></div>`;
  const box = site.chatInput(document)!;
  document.getSelection()!.collapse(box.querySelector('span')!.firstChild!, text.length);
  return box;
}
const tab = (box: HTMLElement) => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  box.dispatchEvent(e);
  return e.defaultPrevented;
};
const start = (f: Feature, c: FeatureContext) => ((feature = f), f.start!(c));

beforeEach(() => {
  channel++;
  asked = [];
  visibleSets.set(document, SETS);
  document.addEventListener(INSERT_EVENT, take);
});
afterEach(() => {
  feature?.stop!();
  feature = undefined;
  visibleSets.delete(document);
  document.removeEventListener(INSERT_EVENT, take);
  document.body.replaceChildren();
});

describe('Tab', () => {
  it('puts one of Kick’s own in as an emote, in place of the word', () => {
    start(tabComplete(), context(kick));
    expect(tab(type(kick, 'lol kekl'))).toBe(true);
    expect(asked).toEqual([{ emote: { id: '38', name: 'KEKLEO' }, replace: 4 }]);
  });

  it('types the name of one of Twitch’s own', () => {
    start(tabComplete(), context(twitch));
    expect(tab(type(twitch, 'kekl'))).toBe(true);
    expect(asked).toMatchObject([{ text: 'KEKLEO ', replace: 4 }]);
  });

  it('takes the site’s own emote for a name a provider has too, as chat shows it', () => {
    start(tabComplete(), context(kick, [seven('KEKW')]));
    tab(type(kick, 'KEKW'));
    expect(asked[0]!.emote).toEqual({ id: '37', name: 'KEKW' });
  });

  it('offers the channel’s subscriber emotes only once a line of yours shows you subscribe', () => {
    const site: Site = { ...kick, self: () => 'me' };
    const f = tabComplete();
    start(f, context(site));
    expect(tab(type(site, 'keks'))).toBe(false);
    const line = document.createElement('div');
    line.setAttribute('data-cyextv-badges', 'subscriber');
    f.message!(line, { sender: null, login: 'me', text: '', at: 1 } as MessageInfo);
    expect(tab(type(site, 'keks'))).toBe(true);
    expect(asked[0]!.emote).toEqual({ id: '9', name: 'KEKSub' });
  });
});

describe('suggestions after a colon', () => {
  const o = { aliases: [], emoji: false, match: 'start' as const, colon: true };

  it('have the site’s own, one entry per name, subscriber emotes last and named so', () => {
    const own = ownEmotes(context(kick));
    const list = suggestions('kek', { ...o, emotes: [seven('KEKW'), seven('KEKSub'), seven('KEKWait')], own });
    expect(list.map((s) => [s.label, s.note])).toEqual([['KEKW', 'Kick'], ['KEKSub', '7TV'], ['KEKLEO', 'Kick'], ['KEKWait', '7TV']]);
    expect(suggestions('kek', { ...o, emotes: [], own }).at(-1)).toMatchObject({ label: 'KEKSub', note: 'Kick, subscribers' });
  });

  it('show Kick’s picture in a slot of one width and put the emote in', () => {
    start(emoteSuggest(makeLists()), context(kick, [seven('KEKWide')]));
    const box = type(kick, 'hi :kekl');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const root = document.getElementById('cyextv-suggest')!.shadowRoot!;
    const items = [...root.querySelectorAll('[role="option"]')];
    expect(items.map((i) => i.firstElementChild!.className)).toEqual(['pic']);
    expect(root.querySelector('img')!.src).toBe('https://files.kick.com/emotes/38/fullsize');
    expect(POPOVER_CSS).toMatch(/\.item \.pic\{width:48px;[^}]*flex:none/);
    tab(box);
    expect(asked).toEqual([{ emote: { id: '38', name: 'KEKLEO' }, replace: 5 }]);
  });
});

describe('the list', () => {
  it('is the emote menu’s; with the menu off it is asked for once', async () => {
    visibleSets.delete(document);
    const answer = vi.fn(async () => ({ ok: true, json: async () => [{ id: 'Global', name: 'Global', emotes: [{ id: 37, name: 'KEKW' }] }] }) as unknown as Response);
    vi.stubGlobal('fetch', answer);
    try {
      const c = context(kick);
      document.documentElement.dataset.cyextvEmoteMenu = '';
      expect(ownEmotes(c)).toEqual([]);
      expect(answer).not.toHaveBeenCalled();
      delete document.documentElement.dataset.cyextvEmoteMenu;
      ownEmotes(c);
      ownEmotes(c);
      expect(answer).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(ownEmotes(c).map((e) => e.key)).toEqual(['kick:37']));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
