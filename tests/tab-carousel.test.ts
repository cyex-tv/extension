// @vitest-environment jsdom
// The pictures above the message box while Tab goes through the matches, and the settings menu's
// lists folding shut without a jump at the end.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { inView } from '../src/features/composer/carousel';
import { tabComplete } from '../src/features/composer/tab';
import type { Feature, FeatureContext } from '../src/features/types';
import type { Emote } from '../src/providers/types';
import { DEFAULTS, type Settings } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import css from '../src/menu/menu.css?raw';
import view from '../src/menu/view.ts?raw';

const emote = (name: string, extra: Partial<Emote> = {}): Emote => ({
  provider: '7tv', id: name, name, zeroWidth: false, animated: false,
  images: [{ scale: 1, url: `https://cdn.7tv.app/emote/${name}/1x.webp`, width: 32, height: 32 }, { scale: 2, url: `https://cdn.7tv.app/emote/${name}/2x.webp`, width: 64, height: 64 }],
  ...extra,
});
const context = (emotes: Emote[], settings: Settings = DEFAULTS): FeatureContext => {
  const index = new EmoteIndex(settings.order);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes }]);
  return { doc: document, site: twitch, settings, index, channel: () => ({ id: '1', login: 'x' }), now: () => 0, local: null } as unknown as FeatureContext;
};
const type = (text: string) => {
  const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
  box.textContent = text;
  const node = box.firstChild as Text;
  document.getSelection()!.collapse(node, node.length);
  return box;
};
const press = (box: HTMLElement, key: string, init: KeyboardEventInit = {}) => box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const root = () => document.getElementById('cyextv-tab-preview')?.shadowRoot ?? null;
const pick = () => root()!.querySelector<HTMLElement>('[data-pick]')!;
const strip = () => [...root()!.querySelectorAll<HTMLElement>('.slot')].map((s) => s.title);
const label = () => root()!.querySelector('.name')!.textContent;

let f: Feature;
beforeEach(() => {
  document.body.innerHTML = '<div data-a-target="chat-input" contenteditable="true"></div><p>outside</p>';
  f = tabComplete();
});
afterEach(() => f.stop?.());

describe('the Tab carousel', () => {
  const six = ['aa', 'aab', 'aac', 'aad', 'aae', 'aaf'].map((n) => emote(n));

  it('shows the pick in the middle with the next and previous ones, going round', () => {
    f.start!(context(six));
    const box = type('aa');
    press(box, 'Tab');
    expect(label()).toBe('aa');
    expect(strip()).toEqual(['aad', 'aae', 'aaf', 'aa', 'aab', 'aac', 'aad']);
    press(box, 'Tab');
    expect(box.textContent).toBe('aab ');
    expect(strip()).toEqual(['aae', 'aaf', 'aa', 'aab', 'aac', 'aad', 'aae']);
    press(box, 'Tab', { shiftKey: true });
    press(box, 'Tab', { shiftKey: true });
    expect(box.textContent).toBe('aaf ');
    expect(pick().title).toBe('aaf');
    for (let i = 0; i < 13; i++) press(box, 'Tab');
    expect(box.textContent).toBe(`${label()} `);
    expect(root()!.querySelectorAll('.slot')).toHaveLength(7);
  });

  it('keeps the same picture elements while moving, so none loads again', () => {
    f.start!(context(six));
    const box = type('aa');
    press(box, 'Tab');
    const next = root()!.querySelector('[data-pick]')!.nextElementSibling;
    press(box, 'Tab');
    expect(pick()).toBe(next);
  });

  it('picks the one clicked and stays open', () => {
    f.start!(context(six));
    const box = type('hi aa');
    press(box, 'Tab');
    const two = root()!.querySelectorAll<HTMLElement>('.slot')[5]!;
    two.click();
    expect(box.textContent).toBe('hi aac ');
    expect(label()).toBe('aac');
  });

  it('has a place for few matches, and none beside a single one', () => {
    expect([1, 2, 3, 4, 5, 30].map(inView)).toEqual([3, 3, 3, 3, 5, 5]);
    f.start!(context([emote('solo')]));
    press(type('solo'), 'Tab');
    expect(strip()).toEqual(['', '', 'solo', '', '']);
  });

  it('closes on typing, on leaving the box and on a click elsewhere, not on Shift', () => {
    f.start!(context(six));
    const open = () => {
      const box = type('aa');
      press(box, 'Tab');
      expect(root()).not.toBeNull();
      return box;
    };
    press(open(), 'Shift');
    expect(root()).not.toBeNull();
    press(open(), 'x');
    expect(root()).toBeNull();
    open().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(root()).toBeNull();
    open();
    root()!.querySelector('.slot')!.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(root()).not.toBeNull();
    document.querySelector('p')!.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(root()).toBeNull();
    open();
    f.stop!();
    expect(root()).toBeNull();
  });

  it('shows a still picture when animations are off', () => {
    const moving = emote('aa', { animated: true, stills: [{ scale: 1, url: 'https://cdn.7tv.app/emote/aa/1x_static.webp', width: 32, height: 32 }] });
    f.start!(context([moving], { ...DEFAULTS, animations: 'off' }));
    press(type('aa'), 'Tab');
    expect(pick().querySelector('img')!.src).toContain('_static');
  });

  it('is there for emotes only, and can be switched off', () => {
    f.start!(context(six));
    f.message!(document.createElement('div'), { sender: null, login: 'aaron', text: '', at: 1, badges: [] } as never);
    press(type('@aar'), 'Tab');
    expect(root()).toBeNull();
    f.stop!();
    f = tabComplete();
    f.start!(context(six, { ...DEFAULTS, chat: { ...DEFAULTS.chat, tabPreview: false } }));
    const box = type('aa');
    press(box, 'Tab');
    expect(box.textContent).toBe('aa ');
    expect(root()).toBeNull();
  });
});

it('a list that folds shut in the settings rail leaves nothing behind for the last frame', () => {
  expect(/\.nav-group \{[^}]*gap/.test(css)).toBe(false);
  expect(view).toMatch(/marginTop: opening \? marginTop : '0px', marginBottom: opening \? marginBottom : '0px'/);
});
