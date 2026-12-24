// @vitest-environment jsdom
// Found on the live sites (2026/12/05): the top-bar button placed while Twitch's bar still held
// only the avatar, an Ad-Free button with no hook of its own, and Kick's absolutely placed chat
// lines pushed apart by the hover buttons' anchor.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionsCss, addAction } from '../src/features/actions/row';
import { BUTTON_ID, RECHECK_MS, startMenuButton } from '../src/menu/button';
import { twitch } from '../src/sites/twitch';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const item = (inner: string) => `<div class="item"><div><div>${inner}</div></div></div>`;
const AVATAR = item('<button data-a-target="user-menu-toggle"></button>');
const REST = item('<button aria-label="Open Notifications"></button>') + item('<button data-a-target="whisper-box-button"></button>') + item('<button data-a-target="top-nav-get-bits-button"></button>') + item('<button>Try 1-Month Ad-Free</button>');

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the top-bar button on a bar that fills in late', () => {
  it('moves out of the avatar to its slot once the other items are there', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<nav data-a-target="top-nav-container"><div class="row">${AVATAR}</div></nav>`;
    const row = document.querySelector('.row')!;
    const s = startMenuButton(twitch, document, () => {});
    const host = document.getElementById(BUTTON_ID)!;
    // Alone, it goes beside the avatar's item, never inside it.
    expect(row.querySelector('.item')!.contains(host)).toBe(false);
    row.insertAdjacentHTML('afterbegin', REST);
    await flush();
    vi.advanceTimersByTime(RECHECK_MS);
    expect(host.parentElement).toBe(row);
    expect(host.previousElementSibling!.querySelector('[data-a-target="top-nav-get-bits-button"]')).not.toBeNull();
    expect(host.nextElementSibling!.textContent).toContain('Ad-Free');
    // Its own move doesn't ask for another check.
    await flush();
    expect(vi.getTimerCount()).toBe(0);
    s.stop();
  });

  it('marks an Ad-Free button that only its words give away, so it can be hidden', () => {
    document.body.innerHTML = `<nav data-a-target="top-nav-container"><div class="row">${REST}${AVATAR}</div></nav>`;
    twitch.menuSlot(document);
    expect(document.querySelector('[data-cyextv-ad-free]')!.textContent).toContain('Ad-Free');
  });
});

describe('the hover buttons on a line the site positions itself', () => {
  const action = { id: 'x', label: 'X', icon: 'M0 0', run() {} };

  it('leaves an absolutely placed line alone and anchors a plain one', () => {
    document.body.innerHTML = '<div id="a" style="position: absolute"></div><div id="b"></div>';
    const a = document.getElementById('a')!;
    const b = document.getElementById('b')!;
    addAction(a, action);
    addAction(b, action);
    expect(a.hasAttribute('data-cyextv-anchor')).toBe(false);
    expect(b.hasAttribute('data-cyextv-anchor')).toBe(true);
  });

  it('never sets a position by the message selector', () => {
    expect(actionsCss('#chatroom-messages [data-index]')).not.toMatch(/data-index\][^{]*\{\s*position/);
  });
});

it('leaves the rows of Kick’s list where Kick places them', () => {
  // As Kick draws them: placed by a class, nothing in the style but the offset.
  document.body.innerHTML = '<div id="chatroom-messages"><div data-index="4" class="absolute inset-x-0 top-0" style="transform: translateY(128px);"></div></div>';
  const row = document.querySelector('[data-index]')!;
  addAction(row, { id: 'x', label: 'X', icon: 'M0 0', run() {} });
  expect(row.querySelector('.cyextv-actions')).not.toBeNull();
  expect(row.hasAttribute('data-cyextv-anchor')).toBe(false);
});
