// @vitest-environment jsdom
// The Kick adapter and page script against the markup captured on kick.com.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hydrated, kickSelf, tagKickLine, watchKickChat } from '../src/main/react';
import { cardBody } from '../src/features/people/card-layout';
import { KICK_CSS, kickParts, kickShape, markKick } from '../src/features/people/kick-card';
import { kick } from '../src/sites/kick';
import { KICK_LIVE, KICK_USERCARD, kickLiveList } from './site-fixtures';

beforeEach(() => {
  document.body.innerHTML = '';
  delete document.documentElement.dataset.cyextvSelf;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const load = (html = kickLiveList()) => {
  document.body.innerHTML = html;
  return [...document.querySelectorAll('#chatroom-messages [data-index]')];
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const fiber = (el: Element, sender: object) => Object.assign(el, { __reactFiber$x: { memoizedProps: { message: { sender } }, return: null } });

describe('badge slot', () => {
  it('is Kick’s badge row before the name', () => {
    const [badged] = load();
    const slot = kick.badgeSlot(badged!)!;
    expect(slot.querySelector('img[alt="BadgeName"]')).not.toBeNull();
    expect(slot.nextElementSibling).toBe(kick.nameElement(badged!));
  });

  it('is made once when the chatter has no Kick badges, taking no room', () => {
    const plain = load()[1]!;
    const slot = kick.badgeSlot(plain) as HTMLElement;
    expect(slot.className).toBe('flex items-center gap-1 self-center pr-1');
    expect(slot.style.display).toBe('contents');
    expect(slot.nextElementSibling).toBe(kick.nameElement(plain));
    slot.before(document.createElement('span'));
    expect(kick.badgeSlot(plain)).toBe(slot);
    expect(plain.querySelectorAll('[data-cyextv="badge-slot"]')).toHaveLength(1);
  });

  it('is on replies too, and not on the divider', () => {
    const rows = load();
    expect(kick.badgeSlot(rows[2]!)!.nextElementSibling?.getAttribute('title')).toBe('viewer3');
    expect(kick.badgeSlot(rows[4]!)).toBeNull();
  });
});

describe('rows drawn again', () => {
  it('takes rows in index order as new, even several at once, and a lower one drawn later as old', () => {
    const row = (i: number) => KICK_LIVE.plain.replace(/data-index="\d+"/, `data-index="${i}"`);
    // Two new rows in one frame: both new.
    const rows = load(kickLiveList([row(5), row(6)]));
    expect(rows.map((r) => kick.redrawn!(r))).toEqual([false, false]);
    const list = rows[0]!.parentElement!;
    // Scrolled back up: Kick draws row 3 again.
    list.insertAdjacentHTML('afterbegin', row(3));
    expect(kick.redrawn!(list.firstElementChild!)).toBe(true);
    list.insertAdjacentHTML('beforeend', row(7));
    expect(kick.redrawn!(list.lastElementChild!)).toBe(false);
    // A list that caps its index: the newest row shares the top index, and is still new.
    list.insertAdjacentHTML('beforeend', row(7));
    expect(kick.redrawn!(list.lastElementChild!)).toBe(false);
  });

  it('knows messages by their own ID once Kick numbers its rows anew', () => {
    const row = (i: number, id: string, s: number) =>
      KICK_LIVE.plain.replace(/data-index="\d+"/, `data-index="${i}" data-cyextv-sent="${1_790_000_000_000 + s * 1000} ${id}"`);
    const list = load(kickLiveList([row(298, 'a', 10), row(299, 'b', 10)]))[0]!.parentElement!;
    expect([...list.children].map((r) => kick.redrawn!(r))).toEqual([false, false]);
    // Two at once in a full list: they take the top two numbers, and both are new.
    list.insertAdjacentHTML('beforeend', row(298, 'c', 11) + row(299, 'd', 11));
    const [c, d] = [...list.children].slice(-2);
    expect([kick.redrawn!(c!), kick.redrawn!(d!), kick.redrawn!(c!)]).toEqual([false, false, false]);
    // Scrolled up and down again: known ones and ones from long before are old.
    list.insertAdjacentHTML('afterbegin', row(100, 'z', 1) + row(297, 'b', 10));
    expect([...list.children].slice(0, 2).map((r) => kick.redrawn!(r))).toEqual([true, true]);
  });
});

describe('a line', () => {
  it('names who a reply answers', () => {
    const rows = load();
    expect(kick.replyTo!(rows[2]!)).toBe('viewer2');
    expect(kick.replyTo!(rows[0]!)).toBeNull();
    expect(kick.login(rows[2]!)).toBe('viewer3');
    expect(kick.body(rows[2]!)?.textContent).toBe('agreed');
  });

  it('finds Kick’s time on a reply, past the quote, and not ours', () => {
    const reply = load()[2]!;
    const ours = document.createElement('span');
    ours.className = 'cyextv-time';
    ours.textContent = '23:11';
    kick.timeSlot(reply)!.before(ours);
    expect(kick.siteTime!(reply)?.textContent).toBe('11:11 PM');
  });

  it('finds its reply and pin buttons by label, never the name', () => {
    const row = load(kickLiveList([KICK_LIVE.plain.replaceAll('viewer2', 'pin')]))[0]!;
    expect(kick.lineButton!(row, 'pin')).toBeNull();
    expect(kick.lineButton!(row, 'reply')).toBeNull();
    row.firstElementChild!.insertAdjacentHTML('beforeend', '<div><button aria-label="Reply"></button><button title="Pin message"></button></div>');
    expect(kick.lineButton!(row, 'reply')?.getAttribute('aria-label')).toBe('Reply');
    expect(kick.lineButton!(row, 'pin')?.getAttribute('title')).toBe('Pin message');
    // The quote of a reply is not a reply button.
    expect(kick.lineButton!(load()[2]!, 'reply')).toBeNull();
  });

  it('reads Kick’s own emotes', () => {
    const wide = load()[3]!;
    expect(kick.nativeEmote!(wide.querySelector('img')!)).toEqual({ id: '37226', name: 'wideEmote', url: 'https://files.kick.com/emotes/37226/fullsize' });
    expect(kick.nativeEmote!(wide)).toBeNull();
    wide.querySelector('[data-emote-id]')!.setAttribute('data-emote-id', '../x');
    expect(kick.nativeEmote!(wide.querySelector('img')!)).toBeNull();
  });
});

describe('the usercard', () => {
  it('is #user-identity, though Kick marks it aria-hidden', () => {
    load();
    expect(kick.userCard(document)).toBeNull();
    document.body.insertAdjacentHTML('beforeend', KICK_USERCARD);
    const card = document.querySelector(kick.userCardSelector!)!;
    expect(kick.userCard(document)).toEqual({ card, login: 'viewer1' });
    // Our own toolbar link in the banner comes first in the card: it is never taken for the name.
    card.insertAdjacentHTML('afterbegin', '<div data-cyextv><a title="kick profile" href="https://kick.com/x">K</a></div>');
    expect(kick.userCard(document)?.login).toBe('viewer1');
    card.querySelector('[data-cyextv]')!.remove();
    // A paint on Kick's own name link (our class on it) leaves it Kick's name.
    card.querySelector('a[title]')!.classList.add('cyextv-card-painted');
    expect(kick.userCard(document)?.login).toBe('viewer1');
    card.querySelector('a[title]')!.remove();
    expect(kick.userCard(document)).toBeNull();
  });
  it('is only the person’s whose page the titled link goes to; another one is a guess', () => {
    document.body.innerHTML = KICK_USERCARD;
    const card = document.querySelector('#user-identity')!;
    const name = card.querySelector<HTMLAnchorElement>('a[title]')!;
    // A titled link of another kind before the name.
    name.insertAdjacentHTML('beforebegin', '<a title="discord" href="https://discord.gg/viewer1">D</a><a title="other" href="https://kick.com/category/other">C</a>');
    expect(kick.userCard(document)).toEqual({ card, login: 'viewer1' });
    for (const href of ['/viewer1', 'https://www.kick.com/Viewer1/?a=b']) {
      name.setAttribute('href', href);
      expect(kick.userCard(document)).toEqual({ card, login: 'viewer1' });
    }
    name.title = 'Viewer_1';
    name.setAttribute('href', '/viewer-1');
    expect(kick.userCard(document)).toEqual({ card, login: 'viewer_1' });
    name.previousElementSibling!.remove();
    name.previousElementSibling!.remove();
    for (const href of ['/someone', '/viewer-1/videos', 'https://example.com/viewer-1', '']) {
      name.setAttribute('href', href);
      expect(kick.userCard(document), href).toEqual({ card, login: 'viewer_1', guessed: true });
    }
  });
});

describe('the usercard on a phone-width page', () => {
  const sheet = (inner: string) => `<div role="dialog" data-vaul-drawer="" class="bg-surface-bg-default"><div><div class="p-4">${inner}</div></div></div>`;
  it('is the sheet with a person’s name in it, not another sheet or our own link', () => {
    document.body.innerHTML = sheet('<h2>Chat rules</h2><div data-cyextv=""><a title="Kick profile" href="https://kick.com/x">K</a></div>');
    expect(kick.userCard(document)).toBeNull();
    document.body.insertAdjacentHTML('beforeend', sheet('<div><a title="No_Mac" href="https://kick.com/no-mac">No_Mac</a></div><div class="grid auto-cols-fr grid-flow-col"></div><a href="/no-mac">View channel</a>'));
    const card = document.querySelectorAll('[data-vaul-drawer]')[1]!;
    expect(card.matches(kick.userCardSelector!)).toBe(true);
    expect(kick.userCard(document)).toEqual({ card, login: 'no_mac' });
    // Our sections go in the part that scrolls, with Kick's own.
    expect(cardBody(card)).toBe(card.querySelector('.p-4'));
  });
  it('is a guess when its titled link goes elsewhere, and another sheet is sure', () => {
    document.body.innerHTML = sheet('<a title="terms" href="https://kick.com/terms-of-service">Terms</a>');
    const other = document.querySelector('[data-vaul-drawer]')!;
    expect(kick.userCard(document)).toEqual({ card: other, login: 'terms', guessed: true });
    document.body.insertAdjacentHTML('beforeend', sheet('<a title="No_Mac" href="https://kick.com/no-mac">No_Mac</a>'));
    expect(kick.userCard(document)).toEqual({ card: document.querySelectorAll('[data-vaul-drawer]')[1], login: 'no_mac' });
  });
  it('is left to Kick to size and drag', () => {
    document.body.innerHTML = sheet('<div class="relative aspect-[304/107]"><img></div><a title="No_Mac" href="https://kick.com/no-mac">No_Mac</a>');
    const card = document.querySelector<HTMLElement>('[data-vaul-drawer]')!;
    const parts = kickParts(card);
    expect(kickShape(card, parts).layer).toBeNull();
    markKick(parts, { nativeCells: [] } as never, 0);
    expect(card.style.getPropertyValue('--cx-room')).toBe('');
    for (const [, sel] of KICK_CSS.matchAll(/^([^{\n]*)\{(?:max-height:min|cursor:grab)/gm)) expect(sel).toContain(':not([data-vaul-drawer])');
  });
});

describe('who is signed in', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('is what the page script wrote, else unknown', () => {
    expect(kick.self(document)).toBeNull();
    document.documentElement.dataset.cyextvSelf = 'Viewer_1';
    expect(kick.self(document)).toBe('viewer_1');
    document.documentElement.dataset.cyextvSelf = 'not a login';
    expect(kick.self(document)).toBeNull();
  });

  it('is asked of Kick once, with the cookies', async () => {
    const get = answer(200, { username: 'Viewer1' });
    await kickSelf(document.documentElement, get);
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/v1/user', expect.objectContaining({ credentials: 'include' }));
    expect(kick.self(document)).toBe('viewer1');
  });

  it('stays unknown when signed out or the answer is odd', async () => {
    await kickSelf(document.documentElement, answer(401, {}));
    await kickSelf(document.documentElement, answer(200, { username: 5 }));
    await kickSelf(document.documentElement, vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(kick.self(document)).toBeNull();
  });
});

describe('the page script on Kick', () => {
  it('notes when a message was sent and its ID, nothing odd', () => {
    const row = load()[1]!;
    const message = { id: '01a2-b3', created_at: '2026-12-23T21:37:00+00:00', sender: { id: 7 } };
    Object.assign(row.querySelector('button[title]')!, { __reactFiber$x: { memoizedProps: { message } } });
    expect(tagKickLine(row)).toBe(true);
    expect(row.getAttribute('data-cyextv-sent')).toBe(`${Date.UTC(2026, 11, 23, 21, 37)} 01a2-b3`);
    const other = load()[1]!;
    Object.assign(other.querySelector('button[title]')!, { __reactFiber$x: { memoizedProps: { message: { ...message, id: 'a b"' } } } });
    tagKickLine(other);
    expect(other.hasAttribute('data-cyextv-sent')).toBe(false);
  });

  it('tags a row, and again when the row shows someone else', () => {
    const row = load()[1]!;
    const name = () => row.querySelector('button[title]')!;
    fiber(name(), { id: 7, identity: { badges: [{ type: 'vip' }] } });
    expect(tagKickLine(row)).toBe(true);
    expect(row.getAttribute('data-cyextv-uid')).toBe('7');
    expect(row.getAttribute('data-cyextv-badges')).toBe('vip');
    name().setAttribute('title', 'viewer9');
    fiber(name(), { id: 9 });
    expect(tagKickLine(row)).toBe(true);
    expect(row.getAttribute('data-cyextv-uid')).toBe('9');
    expect(row.hasAttribute('data-cyextv-badges')).toBe(false);
  });

  it('asks to look again while the sender is unknown', () => {
    expect(tagKickLine(load()[1]!)).toBe(false);
  });

  it('watches only the chat list, and follows when Kick swaps it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    load();
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const seen: Element[] = [];
    const stop = watchKickChat(document, (n) => seen.push(...n));
    const list = () => document.querySelector('#chatroom-messages')!;
    expect(observe.mock.calls.map((c) => c[0])).toEqual([list()]);
    seen.length = 0;
    document.body.insertAdjacentHTML('beforeend', '<p>elsewhere</p>');
    list().firstElementChild!.insertAdjacentHTML('beforeend', KICK_LIVE.plain);
    await tick();
    expect(seen).toEqual([list().firstElementChild!.lastElementChild]);

    document.body.innerHTML = kickLiveList([KICK_LIVE.badged]);
    seen.length = 0;
    vi.advanceTimersByTime(500);
    expect(seen).toEqual([list()]);
    seen.length = 0;
    // A change inside a row hands over the row.
    const row = list().querySelector('[data-index]')!;
    row.querySelector('button[title]')!.setAttribute('title', 'other');
    await tick();
    expect(seen).toEqual([row]);
    stop();
    seen.length = 0;
    row.append(document.createElement('i'));
    await tick();
    expect(seen).toEqual([]);
  });
});

describe('reading the layout', () => {
  const chat = () => kickLiveList() + '<div><div data-testid="chat-input"></div></div><button id="send-message-button"></button>';
  const ask = () => [kick.chatList(document), kick.chatInput(document), kick.sendButton(document), kick.chatScroller!(document)];

  it('is not done again for each message or keystroke', () => {
    load(chat());
    const rows = [...document.querySelectorAll('[data-index]')];
    const first = ask();
    const styles = vi.spyOn(window, 'getComputedStyle');
    for (const row of rows) kick.messages(row);
    expect(ask()).toEqual(first);
    expect(styles).not.toHaveBeenCalled();
  });

  it('is done again after a resize, a swapped element, or a while', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    load(chat());
    const [, input] = ask();
    const styles = vi.spyOn(window, 'getComputedStyle');
    window.dispatchEvent(new Event('resize'));
    ask();
    expect(styles).toHaveBeenCalled();
    styles.mockClear();
    vi.advanceTimersByTime(2000);
    ask();
    expect(styles).toHaveBeenCalled();
    input!.replaceWith(input!.cloneNode());
    expect(kick.chatInput(document)).not.toBe(input);
    expect(kick.chatInput(document)!.isConnected).toBe(true);
  });
});

it('sees when React has taken over a part of the page: no part above it still waits', () => {
  const el = document.createElement('div');
  expect(hydrated(el)).toBe(false);
  const part = { flags: 4096, return: null };
  (el as unknown as Record<string, unknown>)['__reactFiber$t'] = { flags: 0, return: { flags: 1, return: part } };
  expect(hydrated(el)).toBe(false);
  part.flags = 0;
  expect(hydrated(el)).toBe(true);
});
