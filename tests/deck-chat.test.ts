// @vitest-environment jsdom
// Deck parity, chat part: a lighter chat observer, pause on hover or a held key, the built-in
// highlights and rule conditions, look-alike letters, filters, emote changes, plain names, own
// colours, hotkeys and the new defaults.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, ROOT_CHECK_MS } from '../src/content/app';
import type { Feature, MessageInfo } from '../src/features/types';
import { twitchExtras, twitchNotice } from '../src/main/react';
import type { FetchJson } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const LIST = '<div class="wrap"><div data-test-selector="chat-scrollable-area__message-container"></div></div>';
const line = (text: string, login = 'nora') =>
  `<div data-a-target="chat-line-message" data-a-user="${login}"><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}">${login}</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const empty: FetchJson = async () => ({});

/** A feature that only notes the lines it was shown. */
function spy(): Feature & { seen: string[] } {
  const seen: string[] = [];
  return { id: 'spy', seen, enabled: () => true, message: (_m: Element, info: MessageInfo) => void seen.push(info.text) };
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-cyextv-channel');
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lighter chat observer', () => {
  it('watches the chat list (with what sits next to it), not the whole page', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = LIST;
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    expect(app.watching()).toEqual({ roots: 1, broad: false });
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.insertAdjacentHTML('beforeend', line('in chat'));
    // A line outside chat (the site redrawing something else) isn't looked at.
    document.body.insertAdjacentHTML('beforeend', line('elsewhere'));
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['in chat']);
    app.stop();
  });

  it('follows a chat list the site swapped, and takes the lines it already has', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = LIST;
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    await vi.advanceTimersByTimeAsync(50);
    document.body.innerHTML = `<div class="wrap2"><div data-test-selector="chat-scrollable-area__message-container">${line('new list')}</div></div>`;
    await vi.advanceTimersByTimeAsync(ROOT_CHECK_MS + 50);
    expect(f.seen).toEqual(['new list']);
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.insertAdjacentHTML('beforeend', line('after'));
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['new list', 'after']);
    app.stop();
  });

  it('watches the whole page until chat shows, then narrows', async () => {
    vi.useFakeTimers();
    const f = spy();
    const app = new App({ site: twitch, fetch: empty, settings: DEFAULTS, sockets: null, features: [f] });
    app.start();
    expect(app.watching()).toEqual({ roots: 0, broad: true });
    document.body.insertAdjacentHTML('beforeend', `<div class="wrap"><div data-test-selector="chat-scrollable-area__message-container">${line('first')}</div></div>`);
    await vi.advanceTimersByTimeAsync(50);
    expect(f.seen).toEqual(['first']);
    expect(app.watching()).toEqual({ roots: 1, broad: false });
    app.stop();
    expect(app.watching()).toEqual({ roots: 0, broad: false });
  });
});

describe('page script readers', () => {
  const fiber = (el: Element, props: Record<string, unknown>) => {
    (el as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: {}, return: { memoizedProps: props } };
    return el;
  };
  it('reads who a line replies to and channel-point highlights', () => {
    const el = fiber(document.createElement('div'), { message: { user: { userID: '1' }, reply: { parentUserLogin: 'Nora' }, isHighlighted: true } });
    expect(twitchExtras(el)).toEqual({ reply: 'nora', redeemed: true });
    const tagged = fiber(document.createElement('div'), { message: { user: {}, tags: { 'msg-id': 'highlighted-message' } } });
    expect(twitchExtras(tagged)).toEqual({ reply: null, redeemed: true });
    const plain = fiber(document.createElement('div'), { message: { user: {}, reply: { parentUserLogin: 'not a login!' } } });
    expect(twitchExtras(plain)).toEqual({ reply: null, redeemed: false });
  });
  it('names notice rows from their IRC notice id', () => {
    expect(twitchNotice(fiber(document.createElement('div'), { message: { msgId: 'resub' } }))).toBe('sub');
    expect(twitchNotice(fiber(document.createElement('div'), { notice: { tags: { 'msg-id': 'announcement' } } }))).toBe('announcement');
    expect(twitchNotice(fiber(document.createElement('div'), { type: 'viewermilestone' }))).toBe('streak');
    expect(twitchNotice(fiber(document.createElement('div'), { type: 'raid' }))).toBeNull();
  });
});
