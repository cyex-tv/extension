// @vitest-environment jsdom
// Kick keeps a phone and a desktop copy of parts of its page and hides one by window width: the
// adapter must pick the copy that is drawn (top bar, chat list), and follow when the width changes.
import { beforeEach, describe, expect, it } from 'vitest';
import { checkHooks } from '../src/health/check';
import { shown } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { KICK_CHAT, KICK_TOP_BAR_SIGNED_OUT, KICK_TWO_CHATS } from './site-fixtures';

beforeEach(() => {
  document.body.innerHTML = '';
});

const visible = () => document.querySelector('.desktop #chatroom-messages')!;
const hidden = () => document.querySelector('.phone #chatroom-messages')!;
const textOf = (m: Element) => kick.body(m)?.textContent;

describe('the chat Kick draws', () => {
  it('is the list in the visible copy, not the first in the page', () => {
    document.body.innerHTML = KICK_TWO_CHATS;
    expect(kick.chatList(document)).toBe(visible());
    expect(kick.chatRoots!(document)).toEqual([visible()]);
    expect(kick.chatScroller!(document)).toBe(visible());
  });

  it('gives only the visible copy’s lines', () => {
    document.body.innerHTML = KICK_TWO_CHATS;
    expect(kick.messages(document).map(textOf)).toEqual(['one', 'two', 'three']);
    // A line added to the hidden copy is left alone; one added to the visible copy counts.
    expect(kick.messages(hidden().querySelector('[data-index]')!)).toEqual([]);
    expect(kick.messages(visible().querySelector('[data-index]')!)).toHaveLength(1);
  });

  it('follows when the page switches copies (the window got narrower)', () => {
    document.body.innerHTML = KICK_TWO_CHATS;
    (document.querySelector('.phone') as HTMLElement).style.display = '';
    (document.querySelector('.desktop') as HTMLElement).style.display = 'none';
    expect(kick.chatList(document)).toBe(hidden());
    expect(kick.messages(document).map(textOf)).toEqual(['hidden one', 'hidden two']);
  });

  it('with one list, uses it even while it is hidden (chat collapsed)', () => {
    document.body.innerHTML = `<div style="display: none">${KICK_CHAT}</div>`;
    expect(kick.chatList(document)).not.toBeNull();
    expect(kick.messages(document)).toHaveLength(2);
  });

  it('the health check counts the visible copy', () => {
    document.body.innerHTML = KICK_TWO_CHATS;
    const hooks = Object.fromEntries(checkHooks(kick, document).map((h) => [h.key, h]));
    expect(hooks.chatList).toMatchObject({ found: true, count: 1 });
    expect(hooks.messages).toMatchObject({ count: 3 });
    expect(hooks.messageTime).toMatchObject({ count: 3, of: 3 });
  });
});

describe('the top bar Kick draws', () => {
  it('is the desktop bar when the phone bar is hidden', () => {
    document.body.innerHTML = KICK_TOP_BAR_SIGNED_OUT;
    const slot = kick.menuSlot(document)!;
    expect(shown(slot.parent)).toBe(true);
    expect(slot.parent.closest('nav')!.className).toContain('z-[402]');
    // Signed out: before the language globe, Log In and Sign Up.
    expect(slot.before).toBe(slot.parent.querySelector('[data-testid="navbar-display-language"]'));
  });

  it('the health check finds the slot only in a drawn bar', () => {
    document.body.innerHTML = KICK_TOP_BAR_SIGNED_OUT;
    const hook = () => checkHooks(kick, document).find((h) => h.key === 'menuSlot')!;
    expect(hook()).toMatchObject({ found: true, count: 1 });
    document.querySelectorAll('nav').forEach((n) => (n.style.display = 'none'));
    expect(hook().found).toBe(false);
  });
});
