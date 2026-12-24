// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { chatBox } from '../src/features/composer/box';
import { makeLists } from '../src/features/composer/lists';
import { composerSend } from '../src/features/composer/send';
import { emoteSuggest } from '../src/features/composer/suggest';
import { tabComplete } from '../src/features/composer/tab';
import { chatSender, freeBox } from '../src/features/moderation/send';
import { moderation } from '../src/features/moderation/index';
import type { Feature } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

let box: HTMLTextAreaElement;
let feature: Feature | undefined;
let login = 'chan';
const sent = vi.fn();
const key = (key: string, init: KeyboardEventInit = {}) =>
  box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

function start(f: Feature) {
  const index = new EmoteIndex(DEFAULT_ORDER);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes: [{
    provider: '7tv', id: '1', name: 'KEKW', zeroWidth: false, animated: false,
    images: [{ scale: 1, url: 'https://cdn.7tv.app/emote/1/1x.webp', width: 28, height: 28 }],
  }] }]);
  feature = f;
  f.start!({ doc: document, site: twitch, settings: DEFAULTS, index, now: Date.now,
    channel: () => ({ platform: 'twitch', login, id: '1' }), others: () => [], local: null });
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<textarea data-a-target="chat-input"></textarea><button data-a-target="chat-send-button"></button>';
  box = document.querySelector('textarea')!;
  sent.mockClear();
  twitch.sendButton(document)!.addEventListener('click', sent);
});

afterEach(() => {
  feature?.stop?.();
  feature = undefined;
  login = 'chan';
  freeBox(document);
  delete document.documentElement.dataset.cyextvRole;
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('does not submit another draft if the input changes while a command is pending', () => {
  chatSender(document, twitch)('/slow 30');
  box.value = 'still typing';
  vi.advanceTimersByTime(30);
  expect(sent).not.toHaveBeenCalled();
});

it('does not send a command into a replacement editor', () => {
  chatSender(document, twitch)('/slow 30');
  box.replaceWith(box.cloneNode());
  vi.advanceTimersByTime(30);
  expect(sent).not.toHaveBeenCalled();
});

it('never clicks Send again if the site consumed Enter without cancelling the event', () => {
  box.addEventListener('keydown', () => { box.value = ''; });
  chatSender(document, twitch)('/slow 30');
  vi.advanceTimersByTime(30);
  expect(sent).not.toHaveBeenCalled();
});

it('does not consume Tab while the user is composing text', () => {
  start(tabComplete());
  box.value = 'KE';
  expect(key('Tab', { isComposing: true })).toBe(true);
  expect(box.value).toBe('KE');
});

it('drops pending moderation commands if a channel switch beats the next queue tick', () => {
  document.documentElement.dataset.cyextvRole = 'mod';
  document.body.insertAdjacentHTML('afterbegin', '<div data-test-selector="chat-scrollable-area__message-container"><div data-a-target="chat-line-message" data-a-user="nora"><span class="chat-line__username-container"><span class="chat-author__display-name" data-a-user="nora">nora</span></span><span data-a-target="chat-line-message-body">hi</span></div></div>');
  const send = vi.fn(() => true);
  start(moderation({ sender: () => send }));
  const button = document.querySelector<HTMLButtonElement>('[data-cyextv-mod-act="timeout"]')!;
  button.click();
  button.click();
  expect(send).toHaveBeenCalledOnce();
  login = 'other';
  vi.advanceTimersByTime(400);
  expect(send).toHaveBeenCalledOnce();
});

it('does not overwrite a newer draft when keeping the previous message', () => {
  start(composerSend(makeLists()));
  box.value = 'first';
  key('Enter', { ctrlKey: true });
  vi.advanceTimersByTime(30);
  expect(sent).toHaveBeenCalledOnce();
  box.value = 'second';
  vi.advanceTimersByTime(120);
  expect(box.value).toBe('second');
});

it('cancels an outstanding send on feature teardown', () => {
  start(composerSend(makeLists()));
  box.value = 'message';
  key('Enter', { ctrlKey: true });
  feature!.stop!();
  vi.advanceTimersByTime(30);
  expect(sent).not.toHaveBeenCalled();
});

it('a Bits confirmation applies only to the original text', () => {
  start(chatBox({ storage: null }));
  box.value = 'Cheer1000';
  key('Enter');
  const confirm = document.querySelector<HTMLButtonElement>('.cyextv-cheer-yes')!;
  box.value = 'Cheer2000';
  confirm.click();
  expect(sent).not.toHaveBeenCalled();
});

it('asks before a custom command cheers Bits, by Enter and by the send button', () => {
  const lists = makeLists();
  void lists.commands.set([{ name: 'gg', body: 'cheer1000 gg' }]);
  start(chatBox({ storage: null }));
  const boxed = feature!;
  start(composerSend(lists));
  for (const go of [() => key('Enter'), () => twitch.sendButton(document)!.click()]) {
    sent.mockClear();
    box.value = '/gg';
    go();
    vi.advanceTimersByTime(30);
    expect(box.value).toBe('cheer1000 gg');
    expect(sent).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('.cyextv-cheer-yes')!.click();
    expect(sent).toHaveBeenCalledOnce();
    expect(document.querySelector('.cyextv-cheer-ask')).toBeNull();
  }
  boxed.stop!();
});

function show() {
  start(emoteSuggest(makeLists()));
  box.value = 'hello :ke';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  expect(document.getElementById('cyextv-suggest')).not.toBeNull();
}

it('lets an IME confirm a composition without picking an emote', () => {
  show();
  expect(key('Enter', { isComposing: true })).toBe(true);
  expect(box.value).toBe('hello :ke');
});

it('does not replace unrelated words after the caret moves', () => {
  show();
  box.setSelectionRange(5, 5);
  key('Tab');
  expect(box.value).toBe('hello :ke');
});

it('a command in the box is never kept as the draft, by the save each second or on a change of channel', () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } as unknown as Storage;
  const navigation = new EventTarget();
  vi.stubGlobal('navigation', navigation);
  history.replaceState(null, '', '/chan');
  try {
    kept.set('cyextv-draft:other', 'theirs');
    box.value = 'half a thought';
    start(chatBox({ storage }));
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.value = ''; });
    vi.advanceTimersByTime(990);
    chatSender(document, twitch)('/ban nora');
    vi.advanceTimersByTime(20);
    expect(box.value).toBe('/ban nora');
    expect(kept.get('cyextv-draft:chan')).toBe('half a thought');
    vi.advanceTimersByTime(960);
    expect(box.value).toBe('half a thought');
    chatSender(document, twitch)('/ban nora');
    login = 'other';
    history.replaceState(null, '', '/other');
    navigation.dispatchEvent(new Event('currententrychange'));
    vi.advanceTimersByTime(2000);
    expect(kept.get('cyextv-draft:chan')).toBe('half a thought');
    expect(box.value).toBe('theirs');
  } finally {
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
  }
});

it('Tab knows a mod’s commands from your own message that isn’t drawn', () => {
  const f = tabComplete();
  const mine = { ...DEFAULTS, chat: { ...DEFAULTS.chat, myNames: ['me'] } };
  feature = f;
  const begin = () => f.start!({ doc: document, site: twitch, settings: mine, index: new EmoteIndex(DEFAULT_ORDER), now: Date.now, channel: () => ({ platform: 'twitch', login, id: '1' }), others: () => [], local: null });
  begin();
  const tab = () => {
    box.value = '/unba';
    box.setSelectionRange(5, 5);
    box.focus();
    key('Tab');
    return box.value;
  };
  expect(tab()).toBe('/unba');
  f.heard!({ sender: null, login: 'me', text: 'hi', at: 1, id: 'a', sent: 1, badges: ['moderator'], replyTo: null, name: 'me', color: '' });
  expect(tab()).toBe('/unban ');
  // And over a settings change.
  f.stop!();
  begin();
  expect(tab()).toBe('/unban ');
});

describe('a mod command and the viewer’s own message at once', () => {
  let went: string[];
  let slow: number;
  /** The site takes the box's text on Enter, and empties the box `slow` ms later. */
  beforeEach(() => {
    went = [];
    slow = 0;
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented || !box.value.trim()) return;
      e.preventDefault();
      went.push(box.value);
      if (slow) setTimeout(() => void (box.value = ''), slow);
      else box.value = '';
    });
  });
  const composer = () => {
    const lists = makeLists();
    void lists.commands.set([{ name: 'hug', body: 'hugs {1}' }]);
    start(composerSend(lists));
  };
  const mod = (text: string) => {
    const done = vi.fn();
    chatSender(document, twitch)(text, done);
    return done;
  };

  it.each([0, 25, 60, 200])('an Enter %i ms after the command came sends the viewer’s words, before the next command', (ms) => {
    composer();
    box.value = '/hug nora';
    const done = [mod('/ban a'), mod('/ban b')];
    vi.advanceTimersByTime(ms);
    key('Enter');
    vi.advanceTimersByTime(3000);
    expect(went).toEqual(['/ban a', 'hugs nora', '/ban b']);
    expect(done.map((d) => d.mock.calls)).toEqual([[[true]], [[true]]]);
    expect(box.value).toBe('');
  });
  it('so does the send button, also without custom commands', () => {
    box.value = 'hello';
    mod('/ban a');
    mod('/ban b');
    vi.advanceTimersByTime(10);
    twitch.sendButton(document)!.click();
    vi.advanceTimersByTime(3000);
    expect(sent).not.toHaveBeenCalled();
    expect(went).toEqual(['/ban a', 'hello', '/ban b']);
    expect(box.value).toBe('');
  });
  it.each([5, 35, 100])('a command that comes %i ms after a custom command waits for it, on a slow site too', (ms) => {
    slow = 120;
    composer();
    box.value = '/hug nora';
    key('Enter');
    vi.advanceTimersByTime(ms);
    const done = mod('/ban a');
    vi.advanceTimersByTime(3000);
    expect(went).toEqual(['hugs nora', '/ban a']);
    expect(done.mock.calls).toEqual([[true]]);
    expect(box.value).toBe('');
  });
  it.each([5, 35, 100, 160])('Ctrl+Enter keeps its text with a command %i ms later, or in the box already', (ms) => {
    composer();
    box.value = 'hello';
    key('Enter', { ctrlKey: true });
    vi.advanceTimersByTime(ms);
    mod('/ban a');
    vi.advanceTimersByTime(3000);
    expect(went).toEqual(['hello', '/ban a']);
    expect(box.value).toBe('hello');
    mod('/ban b');
    vi.advanceTimersByTime(ms);
    key('Enter', { ctrlKey: true });
    vi.advanceTimersByTime(3000);
    expect(went.slice(2)).toEqual(['/ban b', 'hello']);
    expect(box.value).toBe('hello');
  });
  it('a plain message the site is slow to take does not come back after the command', () => {
    slow = 120;
    start(chatBox({ storage: null }));
    box.value = 'hello';
    key('Enter');
    vi.advanceTimersByTime(5);
    mod('/ban a');
    vi.advanceTimersByTime(3000);
    expect(went).toEqual(['hello', '/ban a']);
    expect(box.value).toBe('');
  });
  it('an editor that fails on us never keeps the viewer’s Enter for good', () => {
    box.setRangeText = () => { throw new Error('editor'); };
    expect(() => mod('/ban a')).toThrow('editor');
    vi.advanceTimersByTime(5000);
    box.value = 'hello';
    key('Enter');
    expect(went).toEqual(['hello']);
  });
  it('an Enter on nothing, or for a channel left since, sends nothing', () => {
    history.replaceState(null, '', '/chan');
    try {
      mod('/ban a');
      key('Enter');
      vi.advanceTimersByTime(60);
      box.value = 'typed later';
      vi.advanceTimersByTime(3000);
      box.value = 'for chan';
      mod('/ban b');
      vi.advanceTimersByTime(40);
      key('Enter');
      history.replaceState(null, '', '/other');
      vi.advanceTimersByTime(3000);
      expect(went).toEqual(['/ban a', '/ban b']);
      expect(box.value).toBe('for chan');
    } finally {
      history.replaceState(null, '', '/');
    }
  });
});
