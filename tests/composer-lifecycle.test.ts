// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
  start(f);
  const mine = { ...DEFAULTS, chat: { ...DEFAULTS.chat, myNames: ['me'] } };
  f.stop!();
  f.start!({ doc: document, site: twitch, settings: mine, index: new EmoteIndex(DEFAULT_ORDER), now: Date.now, channel: () => ({ platform: 'twitch', login, id: '1' }), others: () => [], local: null });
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
});
