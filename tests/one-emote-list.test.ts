// @vitest-environment jsdom
// One list of emote suggestions at a time, never out of date; cards close on a press outside them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { EMOTE_CLASS } from '../src/chat/render';
import { badgeCard } from '../src/features/composer/badge-card';
import { emoteClick } from '../src/features/composer/emote-click';
import { makeLists } from '../src/features/composer/lists';
import { emoteSuggest, SUGGEST_MAX } from '../src/features/composer/suggest';
import type { Feature, FeatureContext } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import type { Emote } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const seven = (name: string): Emote => ({ provider: '7tv', id: name, name, zeroWidth: false, animated: false, images: [{ scale: 1, url: `https://cdn.7tv.app/emote/${name}/1x.webp`, width: 28, height: 28 }] });
const names = ['forsenE', 'forsenW', 'forsenPls', 'forsenCD', 'forsenExpert', 'forsenBased', 'forsenHead'];
let feature: Feature | undefined;
function start(f: Feature) {
  const index = new EmoteIndex(DEFAULT_ORDER);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes: names.map(seven) }]);
  const ctx: FeatureContext = { doc: document, site: twitch, settings: DEFAULTS, index, now: () => 0, channel: () => null, others: () => [], local: null };
  feature = f;
  f.start!(ctx);
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  feature?.stop!();
  feature = undefined;
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('emote suggestions', () => {
  const NATIVE = '<div class="chat-input-tray__open"><div><div class="autocomplete-match-list"><div class="scrollable-area"><button>forsenE</button></div></div></div></div>';
  const box = () => twitch.chatInput(document)!;
  const state = () => document.documentElement.dataset.cyextvSuggest;
  const labels = () => [...(document.getElementById('cyextv-suggest')?.shadowRoot!.querySelectorAll('[role="option"]') ?? [])].map((o) => o.children[1]!.textContent);
  const hidden = (selector: string) => getComputedStyle(document.querySelector(selector)!).display === 'none';
  /** Puts `text` in the box with the caret at its end. `input`: as the browser types it; else as Twitch's editor does, which cancels that. */
  function edit(text: string, how: 'input' | 'editor' = 'input') {
    box().dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
    box().textContent = text;
    if (text) document.getSelection()!.collapse(box().firstChild!, text.length);
    else document.getSelection()!.collapse(box(), 0);
    if (how === 'input') box().dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(1);
  }
  const press = (key: string) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    box().dispatchEvent(e);
    return e;
  };
  beforeEach(() => {
    document.body.innerHTML = `${NATIVE}<div data-a-target="chat-input" contenteditable="true"></div>`;
    start(emoteSuggest(makeLists()));
  });

  it('shows five at most', () => {
    edit(':forsen');
    expect(SUGGEST_MAX).toBe(5);
    expect(labels()).toHaveLength(5);
  });

  it('hides Twitch’s own list and its frame while ours is open, and only then', () => {
    expect(hidden('.chat-input-tray__open')).toBe(false);
    edit(':forsen');
    expect(state()).toBe('open');
    expect(hidden('.chat-input-tray__open')).toBe(true);
    edit('/');
    expect(state()).toBeUndefined();
    expect(hidden('.chat-input-tray__open')).toBe(false);
  });

  it('leaves a frame that holds more than the list, such as a reply', () => {
    document.querySelector('.chat-input-tray__open')!.insertAdjacentHTML('afterbegin', '<button>Close reply</button>');
    edit(':forsen');
    expect(hidden('.chat-input-tray__open')).toBe(false);
    expect(hidden('.chat-input-tray__open > div')).toBe(true);
  });

  it('leaves Twitch’s list to it, kept short, when only Twitch knows a match', () => {
    edit(':zzz');
    expect(document.getElementById('cyextv-suggest')).toBeNull();
    expect(state()).toBe('typing');
    expect(hidden('.chat-input-tray__open')).toBe(false);
    expect(getComputedStyle(document.querySelector('.autocomplete-match-list')!).maxHeight).toBe('200px');
    feature!.stop!();
    expect(state()).toBeUndefined();
    expect(document.getElementById('cyextv-emoteSuggest')).toBeNull();
  });

  it('keeps up with edits Twitch’s editor makes itself, which send no input event', () => {
    edit(':forsenE');
    expect(labels()).toEqual(['forsenE', 'forsenExpert']);
    edit(':forsen', 'editor');
    expect(labels()).toHaveLength(5);
    edit('', 'editor');
    expect(document.getElementById('cyextv-suggest')).toBeNull();
    edit(':forsenEz', 'editor');
    edit(':forsenEx', 'editor');
    expect(labels()).toEqual(['forsenExpert']);
  });

  it('closes when the box is emptied or the caret leaves the word, and keeps the pick otherwise', () => {
    edit(':forsen');
    press('ArrowDown');
    document.dispatchEvent(new Event('selectionchange'));
    const at = () => [...document.getElementById('cyextv-suggest')!.shadowRoot!.querySelectorAll('[role="option"]')].findIndex((o) => o.getAttribute('aria-selected') === 'true');
    expect(at()).toBe(1);
    document.getSelection()!.collapse(box().firstChild!, 0);
    document.dispatchEvent(new Event('selectionchange'));
    expect(document.getElementById('cyextv-suggest')).toBeNull();
    expect(state()).toBeUndefined();
  });

  it('lets Twitch close its hidden list on the same Escape', () => {
    edit(':forsen');
    expect(press('Escape').defaultPrevented).toBe(false);
    expect(document.getElementById('cyextv-suggest')).toBeNull();
    document.querySelector('.chat-input-tray__open')!.remove();
    edit(':forsen');
    expect(press('Escape').defaultPrevented).toBe(true);
  });
});

describe.each([
  ['emote', emoteClick, '.cyextv-emote-card', `.${EMOTE_CLASS} img`],
  ['badge', badgeCard, '.cyextv-badge-card', '.chat-badge'],
] as const)('the %s card', (_, make, cardIs, opener) => {
  const card = () => document.querySelector(cardIs);
  const on = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const press = (el: Element) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  beforeEach(() => {
    document.body.innerHTML = `<div class="chat-line__message" data-a-target="chat-line-message"><button data-a-target="chat-badge"><img class="chat-badge" alt="Moderator badge" src="https://static-cdn.jtvnw.net/badges/v1/3267646d-33f0-4b17-b3df-f923a41db1d0/1"></button>
      <span data-a-target="chat-line-message-body"><span class="${EMOTE_CLASS}" data-name="catJAM" data-provider="7tv" data-id="1"><img></span></span></div><iframe></iframe><p>elsewhere</p>`;
    start(make());
    on(opener).click();
    expect(card()).not.toBeNull();
  });

  it('closes on a press outside, without waiting for a click', () => {
    press(card()!.querySelector('button')!);
    expect(card()).not.toBeNull();
    press(on('p'));
    expect(card()).toBeNull();
  });

  it('is still closed, not reopened, by a click on what opened it', () => {
    press(on(opener));
    on(opener).click();
    expect(card()).toBeNull();
  });

  it('closes on a press in a frame, and stays when only the window loses focus', () => {
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(1);
    expect(card()).not.toBeNull();
    on('iframe').focus();
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(1);
    expect(card()).toBeNull();
  });
});
