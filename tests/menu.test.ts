// @vitest-environment jsdom
// The in-page settings menu: the cyex.tv button in the sites' top bars, the dialog (open, close,
// focus, Escape), the rail's scroll-spy and the search.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { BUTTON_ID, BUTTON_LABEL, HYDRATE_MAX_MS, HYDRATE_MS, RECHECK_MS, buttonOf, menuButton, startMenuButton } from '../src/menu/button';
import { closeMenu, isOpen, MENU_ID, openMenu, resetMenuForTests, shadowCss } from '../src/menu/index';
import { Menu, pickInView } from '../src/menu/view';
import { NOT_SAVED } from '../src/ui/not-saved';
import { STORAGE_KEY, merge } from '../src/settings';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';
import { HYDRATED_EVENT } from '../src/sites/hydrated';
import { KICK_HEADER, KICK_HEADER_SIGNED_IN, KICK_TOP_BAR, KICK_TOP_BAR_SIGNED_OUT, TWITCH_TOP_BAR } from './site-fixtures';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

type Data = Record<string, unknown>;
const area = (d: Data): ExtStorageArea => ({
  get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
  set: async (items) => void Object.assign(d, items),
});

function stubChrome(sync: Data = {}, local: Data = {}) {
  const sendMessage = vi.fn(async () => undefined);
  vi.stubGlobal('chrome', {
    runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0.1.0' }), sendMessage, openOptionsPage: vi.fn(), onMessage: { addListener() {} } },
    tabs: { query: async () => [], create: vi.fn() },
    storage: { sync: area(sync), local: area(local), onChanged: { addListener() {} } },
  });
  return { sendMessage };
}

describe('the cyex.tv button', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  /** The bar item (direct child of the right-hand row) that holds the element. */
  const itemOf = (sel: string) => document.querySelector(sel)!.closest('.right > *');

  it('is the hollow mark, labelled, and presses once per click', () => {
    const pressed = vi.fn();
    const host = menuButton(document, 'twitch', pressed);
    const b = buttonOf(host)!;
    expect(b.getAttribute('aria-label')).toBe(BUTTON_LABEL);
    expect(BUTTON_LABEL).toBe('cyex.tv settings');
    expect(host.shadowRoot!.querySelector('.tip')!.textContent).toBe('cyex.tv settings');
    const svg = b.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('1 3 29 26');
    expect(svg.getAttribute('fill')).toBe('none');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    const rects = [...svg.querySelectorAll('rect')].map((r) => ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))));
    expect(rects).toEqual([
      [3, 5, 15, 6],
      [10, 13, 18, 6],
      [3, 21, 15, 6],
    ]);
    // One colour for all three bars, and no glow.
    expect([...svg.querySelectorAll('rect')].every((r) => !r.getAttribute('fill') && !r.getAttribute('class'))).toBe(true);
    expect(host.shadowRoot!.querySelector('style')!.textContent).not.toMatch(/drop-shadow|filter:|#[0-9a-f]{3,6}\b/i);
    b.click();
    expect(pressed).toHaveBeenCalledWith(b);
  });

  it('on Twitch sits between Get Bits and Get Ad-Free', () => {
    document.body.innerHTML = TWITCH_TOP_BAR;
    const started = startMenuButton(twitch, document, () => {});
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.parentElement!.classList.contains('right')).toBe(true);
    expect(host.previousElementSibling).toBe(itemOf('[data-a-target="top-nav-get-bits-button"]'));
    expect(host.nextElementSibling).toBe(itemOf('a[href*="/turbo"]'));
    started.stop();
    expect(document.getElementById(BUTTON_ID)).toBeNull();
  });

  it('on Twitch keeps that spot when Bits and Turbo are hidden by our own switches', () => {
    document.body.innerHTML = TWITCH_TOP_BAR;
    // "Hide on Twitch" hides with CSS; the elements stay in the page.
    document.querySelector<HTMLElement>('[data-a-target="top-nav-get-bits-button"]')!.style.display = 'none';
    document.querySelector<HTMLElement>('a[href*="/turbo"]')!.style.display = 'none';
    startMenuButton(twitch, document, () => {}).place();
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.previousElementSibling).toBe(itemOf('[data-a-target="top-nav-get-bits-button"]'));
    expect(host.nextElementSibling).toBe(itemOf('a[href*="/turbo"]'));
  });

  it('on Twitch without Get Ad-Free goes right after Get Bits; without either, before the whispers', () => {
    document.body.innerHTML = TWITCH_TOP_BAR;
    itemOf('a[href*="/turbo"]')!.remove();
    let s = startMenuButton(twitch, document, () => {});
    expect(document.getElementById(BUTTON_ID)!.previousElementSibling).toBe(itemOf('[data-a-target="top-nav-get-bits-button"]'));
    s.stop();
    itemOf('[data-a-target="top-nav-get-bits-button"]')!.remove();
    s = startMenuButton(twitch, document, () => {});
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.parentElement!.classList.contains('right')).toBe(true);
    expect(host.nextElementSibling).toBe(itemOf('[data-a-target="whisper-box-button"]'));
    s.stop();
  });

  it('on a page without a top bar (a popout chat) stays out', () => {
    document.body.innerHTML = '<div id="root"><div data-test-selector="chat-scrollable-area__message-container"></div></div>';
    expect(startMenuButton(twitch, document, () => {}).place()).toBe(false);
    expect(document.getElementById(BUTTON_ID)).toBeNull();
  });

  describe('without a top bar to see', () => {
    const ready = (e: Event) => e.preventDefault();
    beforeEach(() => document.addEventListener(HYDRATED_EVENT, ready));
    afterEach(() => {
      document.removeEventListener(HYDRATED_EVENT, ready);
      vi.useRealTimers();
    });
    const TWITCH_ROW = '<div class="chat-input__buttons-container" data-test-selector="chat-input-buttons-container"><div class="points"></div><div class="mid"><div><button data-a-target="chat-settings"></button></div></div><div><button data-a-target="chat-send-button"></button></div></div>';
    const KICK_BOX = '<div class="composer"><div><div><div data-testid="chat-input" contenteditable="true"></div></div></div><div><div class="left"></div><div class="gears"><button aria-label="Show active chatters"></button><button aria-label="Chat settings"><svg data-ds-icon="Settings"></svg></button></div></div></div>';
    const host = () => document.getElementById(BUTTON_ID);

    it('sits before the site’s own buttons under the message box in a popout, and opens the same menu', () => {
      const pressed = vi.fn();
      document.body.innerHTML = TWITCH_ROW;
      let s = startMenuButton(twitch, document, pressed);
      expect(host()!.nextElementSibling).toBe(document.querySelector('.mid'));
      // Closer to Twitch's gear, which brings its own space.
      expect(host()!.shadowRoot!.querySelector('style')!.textContent).toContain('margin-inline-end: -8px');
      buttonOf(host())!.click();
      expect(pressed).toHaveBeenCalledWith(buttonOf(host()));
      s.stop();
      // The player's gear has the same icon: not that one.
      document.body.innerHTML = `<div><button aria-label="Settings"><svg data-ds-icon="Settings"></svg></button></div>${KICK_BOX}`;
      s = startMenuButton(kick, document, pressed);
      expect(document.querySelector('.gears')!.firstElementChild).toBe(host());
      expect(host()!.dataset.place).toBe('chat');
      // Found by its icon where the label is in another language.
      document.querySelector('.gears [aria-label="Chat settings"]')!.setAttribute('aria-label', 'Chat-Einstellungen');
      expect(kick.chatMenuSlot(document)?.parent).toBe(document.querySelector('.gears'));
      s.stop();
    });

    it('moves there in Twitch’s theatre mode and back after it: one button at any time', () => {
      vi.useFakeTimers();
      document.body.innerHTML = `${TWITCH_TOP_BAR}<div class="right-column">${TWITCH_ROW}</div>`;
      const s = startMenuButton(twitch, document, () => {});
      const inBar = () => !!host()!.closest('nav');
      expect(inBar()).toBe(true);
      const column = document.querySelector('.right-column')!;
      for (const [on, how] of [[true, 'keyup'], [false, 'click']] as const) {
        column.classList.toggle('right-column--theatre', on);
        document.body.dispatchEvent(new Event(how, { bubbles: true }));
        vi.advanceTimersByTime(RECHECK_MS);
        expect(inBar()).toBe(!on);
        expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
      }
      s.stop();
    });

    it('never takes the channel’s tabs for Kick’s top bar in theatre mode', () => {
      document.body.innerHTML = `${KICK_HEADER}<div><nav><a href="/chan">Home</a><a href="/chan/videos">Videos</a></nav></div>${KICK_BOX}`;
      document.querySelector('header')!.style.display = 'none';
      const s = startMenuButton(kick, document, () => {});
      expect(host()!.parentElement).toBe(document.querySelector('.gears'));
      s.stop();
    });

    it('moves there when Kick’s bar goes, also when the chat row comes a moment later', async () => {
      vi.useFakeTimers();
      document.body.innerHTML = `${KICK_HEADER}<main></main>`;
      const s = startMenuButton(kick, document, () => {});
      expect(host()!.closest('header')).not.toBeNull();
      document.querySelector('header')!.style.display = 'none';
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(RECHECK_MS);
      document.querySelector('main')!.innerHTML = KICK_BOX;
      await flush();
      vi.advanceTimersByTime(RECHECK_MS);
      expect(host()!.parentElement).toBe(document.querySelector('.gears'));
      // Typing asks for no check.
      document.querySelector('[data-testid="chat-input"]')!.dispatchEvent(new Event('keyup', { bubbles: true }));
      await flush();
      expect(vi.getTimerCount()).toBe(0);
      s.stop();
    });
  });

  describe('on Kick', () => {
    const ready = (e: Event) => e.preventDefault();
    const right = () => document.querySelector('header > .justify-end')!;
    afterEach(() => {
      document.removeEventListener(HYDRATED_EVENT, ready);
      vi.useRealTimers();
    });

    it('stays out of the page until React has taken the bar over, and goes in by itself in the end', () => {
      vi.useFakeTimers();
      document.body.innerHTML = KICK_HEADER;
      const s = startMenuButton(kick, document, () => {});
      vi.advanceTimersByTime(HYDRATE_MS * 5);
      expect(document.getElementById(BUTTON_ID)).toBeNull();
      document.addEventListener(HYDRATED_EVENT, ready);
      vi.advanceTimersByTime(HYDRATE_MS);
      expect(document.getElementById(BUTTON_ID)).not.toBeNull();
      s.stop();
      document.removeEventListener(HYDRATED_EVENT, ready);
      const late = startMenuButton(kick, document, () => {});
      vi.advanceTimersByTime(HYDRATE_MAX_MS + HYDRATE_MS);
      expect(document.getElementById(BUTTON_ID)).not.toBeNull();
      late.stop();
    });

    it.each([['signed out', KICK_HEADER, 'navbar-display-language'], ['signed in', KICK_HEADER_SIGNED_IN, 'kicks']])('is first in the group on the right, %s, and comes back there', async (_n, html, next) => {
      document.addEventListener(HYDRATED_EVENT, ready);
      vi.useFakeTimers();
      document.body.innerHTML = html;
      const s = startMenuButton(kick, document, () => {});
      const at = () => {
        expect(right().firstElementChild!.id).toBe(BUTTON_ID);
        const after = right().children[1]!;
        expect(after.id || after.getAttribute('data-testid')).toBe(next);
      };
      at();
      document.body.innerHTML = html;
      await flush();
      vi.advanceTimersByTime(RECHECK_MS);
      at();
      s.stop();
    });

    it('waits again for a bar that comes back later', async () => {
      vi.useFakeTimers();
      document.body.innerHTML = KICK_HEADER;
      const s = startMenuButton(kick, document, () => {});
      vi.advanceTimersByTime(HYDRATE_MS);
      document.body.innerHTML = '';
      vi.advanceTimersByTime(HYDRATE_MAX_MS * 2);
      await flush();
      document.body.innerHTML = KICK_HEADER;
      await flush();
      vi.advanceTimersByTime(RECHECK_MS + HYDRATE_MS);
      expect(document.getElementById(BUTTON_ID)).toBeNull();
      vi.advanceTimersByTime(HYDRATE_MAX_MS + HYDRATE_MS);
      expect(document.getElementById(BUTTON_ID)).not.toBeNull();
      s.stop();
    });

    it('goes by the shape of the bar when nothing in it is known', () => {
      document.addEventListener(HYDRATED_EVENT, ready);
      document.body.innerHTML = KICK_HEADER;
      right().querySelectorAll('[data-testid]').forEach((e) => (e.removeAttribute('data-testid'), e.removeAttribute('aria-label')));
      const s = startMenuButton(kick, document, () => {});
      expect(right().firstElementChild!.id).toBe(BUTTON_ID);
      s.stop();
    });
  });

  it('on Kick sits before the notification and user controls', () => {
    const ready = (e: Event) => e.preventDefault();
    document.addEventListener(HYDRATED_EVENT, ready);
    onTestFinished(() => document.removeEventListener(HYDRATED_EVENT, ready));
    document.body.innerHTML = KICK_TOP_BAR;
    const s = startMenuButton(kick, document, () => {});
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.parentElement!.classList.contains('right')).toBe(true);
    expect(host.nextElementSibling).toBe(document.querySelector('[data-testid="notifications-button"]'));
    s.stop();
    // Unknown controls: the start of the bar's right-hand group.
    document.querySelectorAll('[data-testid]').forEach((e) => e.removeAttribute('data-testid'));
    startMenuButton(kick, document, () => {});
    expect(document.querySelector('.right')!.firstElementChild!.id).toBe(BUTTON_ID);
  });

  it('on Kick goes in the top bar that is drawn, and moves when the window width swaps the bars', () => {
    const ready = (e: Event) => e.preventDefault();
    document.addEventListener(HYDRATED_EVENT, ready);
    onTestFinished(() => document.removeEventListener(HYDRATED_EVENT, ready));
    vi.useFakeTimers();
    document.body.innerHTML = KICK_TOP_BAR_SIGNED_OUT;
    const [phone, desktop] = [...document.querySelectorAll('nav')];
    const s = startMenuButton(kick, document, () => {});
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.closest('nav')).toBe(desktop);
    expect(host.nextElementSibling).toBe(desktop!.querySelector('[data-testid="navbar-display-language"]'));
    // Narrow window: Kick hides the desktop bar and shows the phone one.
    desktop!.style.display = 'none';
    phone!.style.display = '';
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(RECHECK_MS);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
    expect(host.closest('nav')).toBe(phone);
    s.stop();
    // Stopped: a resize does nothing more.
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(RECHECK_MS);
    expect(document.getElementById(BUTTON_ID)).toBeNull();
    vi.useRealTimers();
  });

  it('comes back when the site redraws its bar', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = TWITCH_TOP_BAR;
    const s = startMenuButton(twitch, document, () => {});
    expect(document.getElementById(BUTTON_ID)).not.toBeNull();
    // The single-page app swaps the whole bar for a fresh one.
    document.querySelector('nav')!.remove();
    document.body.insertAdjacentHTML('afterbegin', TWITCH_TOP_BAR);
    await flush();
    expect(document.getElementById(BUTTON_ID)).toBeNull();
    vi.advanceTimersByTime(RECHECK_MS);
    const host = document.getElementById(BUTTON_ID)!;
    expect(host.isConnected).toBe(true);
    expect(host.previousElementSibling).toBe(itemOf('[data-a-target="top-nav-get-bits-button"]'));
    s.stop();
  });
});

describe('the dialog', () => {
  let opener: HTMLButtonElement;
  beforeEach(() => {
    resetMenuForTests();
    document.body.innerHTML = '<button id="opener">open</button>';
    opener = document.querySelector('#opener')!;
    opener.focus();
  });
  afterEach(() => {
    resetMenuForTests();
    vi.unstubAllGlobals();
  });

  const shadow = () => document.getElementById(MENU_ID)!.shadowRoot!;
  const dialog = () => shadow().querySelector<HTMLElement>('[role="dialog"]')!;

  it('opens usercard settings over the current card without bubbling outside clicks', async () => {
    stubChrome();
    const outside = vi.fn();
    document.addEventListener('click', outside);
    await openMenu({ opener, usercard:true });
    expect(shadow().querySelector('#sp-users-usercard:not([data-closed])')).not.toBeNull();
    expect(shadow().activeElement?.closest('[data-setting]')?.getAttribute('data-setting')).toBe('card.ivr');
    await openMenu({opener,usercard:'chat.usercardLogs'});
    expect(shadow().activeElement?.closest('[data-setting]')?.getAttribute('data-setting')).toBe('chat.usercardLogs');
    dialog().dispatchEvent(new MouseEvent('click', { bubbles:true, composed:true }));
    document.removeEventListener('click', outside);
    expect(outside).not.toHaveBeenCalled();
    expect(opener.isConnected).toBe(true);
  });

  it('opens over the page in its own shadow root, modal, labelled, focus inside', async () => {
    stubChrome();
    await openMenu({ opener });
    expect(isOpen()).toBe(true);
    const d = dialog();
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(shadow().getElementById(d.getAttribute('aria-labelledby')!)!.textContent).toBe('cyex.tv');
    expect(shadow().querySelector('.menu-head svg')!.getAttribute('viewBox')).toBe('1 3 29 26');
    expect(shadow().activeElement).toBe(shadow().querySelector('#search'));
    expect(shadow().querySelector('#page h1')!.textContent).toBe('Home');
    // The site's styles can't reach in; ours carry the tokens and no rem (the site's root size differs).
    const css = shadow().querySelector('style')!.textContent!;
    expect(css).toContain(':host { all: initial;');
    expect(css).not.toMatch(/\d(?:\.\d+)?rem\b/);
  });

  it('Escape closes it and gives focus back to the button', async () => {
    stubChrome();
    await openMenu({ opener });
    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isOpen()).toBe(false);
    expect(document.getElementById(MENU_ID)).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('gives focus back to the button in the bar without its tooltip, until focus moves on', async () => {
    stubChrome();
    const host = menuButton(document, 'twitch', () => {});
    document.body.append(host);
    const b = buttonOf(host)!;
    expect(host.shadowRoot!.querySelector('style')!.textContent).toContain('button:focus-visible:not([data-quiet]) + .tip');
    await openMenu({ opener: b });
    closeMenu();
    expect(host.shadowRoot!.activeElement).toBe(b);
    expect('quiet' in b.dataset).toBe(true);
    // The window loses focus and gets it back: still quiet.
    b.dispatchEvent(new FocusEvent('blur'));
    expect('quiet' in b.dataset).toBe(true);
    opener.focus();
    expect('quiet' in b.dataset).toBe(false);
    // Tab comes back to it: the tooltip may show.
    b.focus();
    expect('quiet' in b.dataset).toBe(false);
  });

  it('answers quietly in a tab left open over an update', async () => {
    stubChrome();
    await openMenu({ opener });
    const lost = () => { throw new Error('Extension context invalidated.'); };
    (chrome as unknown as { runtime: { sendMessage: unknown } }).runtime.sendMessage = lost;
    const thrown = vi.fn();
    window.addEventListener('error', thrown);
    onTestFinished(() => window.removeEventListener('error', thrown));
    [...shadow().querySelectorAll<HTMLButtonElement>('#page button')].find((b) => b.textContent === 'Run setup again')!.click();
    await flush();
    expect(thrown).not.toHaveBeenCalled();
  });

  it('says so in one line when something kept on this device could not be saved', async () => {
    const local: Data = { quickReplies: ['hello'] };
    stubChrome({}, local);
    await openMenu({ opener });
    const box = shadow().querySelector<HTMLInputElement>('#search')!;
    box.value = 'quick replies';
    box.dispatchEvent(new Event('input'));
    const reply = shadow().querySelector<HTMLInputElement>('[aria-label="Quick reply 1"]')!;
    chrome!.storage.local.set = async () => { throw new Error('full'); };
    reply.value = 'changed';
    reply.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(shadow().querySelector('#toast')!.textContent).toBe(NOT_SAVED));
    expect(shadow().querySelector<HTMLInputElement>('[aria-label="Quick reply 1"]')!.value).toBe('hello');
  });

  /** Opens Writing → `query` with these lists; `other` is another tab saving a list. */
  const withLists = async (local: Data, query: string) => {
    stubChrome({}, local);
    const heard: ((c: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
    chrome!.storage.onChanged = { addListener: (fn: (typeof heard)[number]) => void heard.push(fn) } as never;
    await openMenu({ opener });
    const box = shadow().querySelector<HTMLInputElement>('#search')!;
    box.value = query;
    box.dispatchEvent(new Event('input'));
    return {
      input: (label: string) => shadow().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!,
      other: (key: string, newValue: unknown) => {
        local[key] = newValue;
        heard.forEach((fn) => fn({ [key]: { newValue } }, 'local'));
      },
    };
  };

  it('keeps what another tab saved while a field is typed in', async () => {
    const local: Data = { quickReplies: ['a', 'b'] };
    const m = await withLists(local, 'quick replies');
    const b = m.input('Quick reply 2');
    b.focus();
    b.value = 'typed';
    m.other('quickReplies', ['new', 'a', 'b', 'c']);
    // It went along with its own row.
    expect([1, 2, 3, 4].map((n) => (n === 3 ? b : m.input(`Quick reply ${n}`)).value)).toEqual(['new', 'a', 'typed', 'c']);
    b.dispatchEvent(new Event('change'));
    await flush();
    expect(local.quickReplies).toEqual(['new', 'a', 'typed', 'c']);
  });

  it('leaves a command that can’t be saved in its fields', async () => {
    const local: Data = { customCommands: [] };
    const m = await withLists(local, 'custom commands');
    const type = (name: string, body: string) => {
      m.input('New command name').value = name;
      m.input('What the new command sends').value = body;
      m.input('What the new command sends').dispatchEvent(new Event('change'));
    };
    const typed = () => [m.input('New command name').value, m.input('What the new command sends').value];
    type('/a b!', 'hi');
    await flush();
    expect(shadow().querySelector('#toast')!.textContent).toContain('Use letters, digits');
    expect(typed()).toEqual(['/a b!', 'hi']);
    const set = chrome!.storage.local.set;
    chrome!.storage.local.set = async () => { throw new Error('full'); };
    type('/so', 'hi');
    await vi.waitFor(() => expect(shadow().querySelector('#toast')!.textContent).toBe(NOT_SAVED));
    expect(typed()).toEqual(['/so', 'hi']);
    chrome!.storage.local.set = set;
    type('/so', 'hi');
    await flush();
    expect(local.customCommands).toEqual([{ name: 'so', body: 'hi' }]);
    expect(typed()).toEqual(['', '']);
  });

  it('never drops a command that is edited into one that can’t be used', async () => {
    const kept = [{ name: 'so', body: 'follow {1}' }, { name: 'hi', body: 'hello' }];
    const local: Data = { customCommands: kept };
    const m = await withLists(local, 'custom commands');
    const edit = async (label: string, value: string) => {
      const field = m.input(label);
      field.value = value;
      field.dispatchEvent(new Event('change'));
      await flush();
    };
    for (const [label, value, was] of [['Name of /so', '/a b', '/so'], ['Name of /hi', '/so', '/hi'], ['Name of /so', '', '/so'], ['What /so sends', ' ', 'follow {1}']] as const) {
      await edit(label, value);
      expect(local.customCommands).toEqual(kept);
      expect(m.input(label).value).toBe(was);
      expect(shadow().querySelector('#toast')!.textContent).toMatch(/Use letters, digits|Add something to send/);
    }
    await edit('Name of /so', '/shout');
    expect(local.customCommands).toEqual([{ name: 'shout', body: 'follow {1}' }, kept[1]]);
  });

  it('keeps a half typed command whole when something else changes, and saves it once', async () => {
    const local: Data = { customCommands: [] };
    const m = await withLists(local, 'custom commands');
    const name = m.input('New command name');
    name.value = '/so';
    name.dispatchEvent(new Event('change'));
    const body = m.input('What the new command sends');
    body.focus();
    m.other('quickReplies', ['x']);
    expect(m.input('New command name').value).toBe('/so');
    expect(shadow().activeElement).toBe(m.input('What the new command sends'));
    m.input('What the new command sends').value = 'follow {1}';
    m.input('What the new command sends').dispatchEvent(new Event('change'));
    await flush();
    expect(local.customCommands).toEqual([{ name: 'so', body: 'follow {1}' }]);
    expect(m.input('New command name').value).toBe('');
  });

  it('Escape in a search with text clears it first', async () => {
    stubChrome();
    await openMenu({ opener });
    const box = shadow().querySelector<HTMLInputElement>('#search')!;
    box.value = 'timestamps';
    box.dispatchEvent(new Event('input'));
    expect(shadow().querySelector('#page h1')!.textContent).toBe('Search');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isOpen()).toBe(true);
    expect(box.value).toBe('');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isOpen()).toBe(false);
  });

  it('closes from the backdrop and from ×, and opens again where it was', async () => {
    stubChrome();
    await openMenu({ opener });
    const backdrop = shadow().querySelector<HTMLElement>('.backdrop')!;
    // A click inside the dialog doesn't close it.
    dialog().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dialog().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(isOpen()).toBe(true);
    backdrop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(isOpen()).toBe(false);
    await openMenu({ opener });
    expect(isOpen()).toBe(true);
    shadow().querySelector<HTMLButtonElement>('[aria-label="Close settings"]')!.click();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab inside the dialog, both ways', async () => {
    stubChrome();
    await openMenu({ opener });
    const all = [...shadow().querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([hidden]), a[href], [tabindex]:not([tabindex="-1"])')].filter((e) => !e.closest('[hidden]'));
    const first = all[0]!;
    const last = all[all.length - 1]!;
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(shadow().activeElement).toBe(first);
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(shadow().activeElement).toBe(last);
  });

  it('keeps its keys from the site, and Ctrl+K finds the search', async () => {
    stubChrome();
    await openMenu({ opener });
    const site = vi.fn();
    document.addEventListener('keydown', site);
    const home = shadow().querySelector<HTMLButtonElement>('[data-fk="nav:home"]')!;
    home.focus();
    home.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, composed: true }));
    expect(shadow().activeElement).toBe(shadow().querySelector('#search'));
    expect(site).not.toHaveBeenCalled();
    document.removeEventListener('keydown', site);
  });

  it('follows the Theme setting, and saves through the saver', async () => {
    const sync: Data = { [STORAGE_KEY]: { theme: 'light' } };
    stubChrome(sync);
    await openMenu({ opener });
    expect(shadow().querySelector<HTMLElement>('.cx')!.dataset.theme).toBe('light');
    shadow().querySelector<HTMLButtonElement>('[data-fk="nav:extension"]')!.click();
    const dark = [...shadow().querySelectorAll<HTMLButtonElement>('.seg button')].find((b) => b.value === 'dark')!;
    dark.click();
    await flush();
    expect(merge(sync[STORAGE_KEY]).theme).toBe('dark');
    expect(shadow().querySelector<HTMLElement>('.cx')!.dataset.theme).toBe('dark');
  });

  it('opens the welcome page through the background (a site page can’t)', async () => {
    const { sendMessage } = stubChrome();
    await openMenu({ opener });
    [...shadow().querySelectorAll<HTMLButtonElement>('#page button')].find((b) => b.textContent === 'Run setup again')!.click();
    expect(sendMessage).toHaveBeenCalledWith({ type: 'open-page', page: 'onboarding.html' });
  });

  it('has the settings file saved from our own page, so the site never sees it', async () => {
    const { sendMessage } = stubChrome();
    const made = vi.fn(() => 'blob:x');
    const URLs = URL as unknown as { createObjectURL?: unknown };
    const before = URLs.createObjectURL;
    URLs.createObjectURL = made;
    onTestFinished(() => void (URLs.createObjectURL = before));
    const links: Node[] = [];
    const seen = new MutationObserver((records) => links.push(...records.flatMap((r) => [...r.addedNodes])));
    await openMenu({ opener });
    seen.observe(document, { childList: true, subtree: true });
    shadow().querySelector<HTMLButtonElement>('[data-fk="nav:extension"]')!.click();
    const row = [...shadow().querySelectorAll('#page .row')].find((r) => r.querySelector('.name')?.textContent === 'Export')!;
    row.querySelector('button')!.click();
    await flush();
    expect(sendMessage).toHaveBeenCalledWith({ type: 'open-page', page: 'options.html#extension/backup' });
    expect(made).not.toHaveBeenCalled();
    expect(links).toEqual([]);
    seen.disconnect();
  });

  it('search filters every setting, grouped by category', async () => {
    stubChrome();
    await openMenu({ opener });
    const box = shadow().querySelector<HTMLInputElement>('#search')!;
    box.value = 'sidebar';
    box.dispatchEvent(new Event('input'));
    expect([...shadow().querySelectorAll('#page .sub-head h2')].map((h) => h.textContent)).toEqual(['Notifications', 'Twitch', 'Kick', 'Streamer mode']);
    expect(shadow().querySelectorAll('#page .switch').length).toBeGreaterThan(3);
    closeMenu();
  });
});

describe('the rail', () => {
  const css = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string } } }).process.getBuiltinModule('node:fs').readFileSync('src/menu/menu.css', 'utf8');
  afterEach(() => vi.unstubAllGlobals());

  async function inWindow(start: 'wide' | 'narrow') {
    stubChrome();
    let narrow = start === 'narrow';
    const heard: ((e: { matches: boolean }) => void)[] = [];
    vi.stubGlobal('matchMedia', (q: string) => ({ get matches() { return q.includes('640') && narrow; }, addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => q.includes('640') && heard.push(fn) }));
    document.body.replaceChildren();
    const menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '0.1.0', channel: () => null, openPage: () => {}, onTheme: () => {} });
    document.body.append(menu.element);
    await menu.start();
    return {
      menu,
      collapsed: () => menu.element.hasAttribute('data-collapsed'),
      press: () => menu.element.querySelector<HTMLButtonElement>('.collapse')!.click(),
      size: (to: 'wide' | 'narrow') => { narrow = to === 'narrow'; heard.forEach((fn) => fn({ matches: narrow })); },
    };
  }

  it('boxes every row of settings, and dims what its switch leaves without use', async () => {
    const { menu } = await inWindow('wide');
    const row = (key: string) => menu.element.querySelector(`[data-setting="${key}"]`)!;
    menu.element.querySelector<HTMLElement>('[data-fk="nav:highlights"]')!.click();
    expect(row('highlight.builtins.replies').parentElement!.className).toBe('panel');
    expect(row('highlight.builtins.subs').parentElement).toBe(row('highlight.builtins.replies').parentElement);
    menu.element.querySelector<HTMLElement>('[data-fk="nav:chat"]')!.click();
    expect([...row('links.thumbnails').querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
  });

  it('puts numbers, flags and a rule’s second field below the words on a phone', () => {
    const phone = css.slice(css.lastIndexOf('@media (max-width: 640px)'));
    expect(phone).toMatch(/\.text:has\(\+ :is\(\.unit, \.num\)\) \{ flex-basis: 160px/);
    expect(phone).toMatch(/\.flags \{ flex: 1 1 100%; justify-content: flex-start/);
    expect(phone).toMatch(/\.rule\.new > \.input \{ flex: 1 1 180px/);
    // A hint too long for its field ends in an ellipsis, and the link under a list starts where the text does.
    expect(css).toMatch(/\.input:placeholder-shown \{ text-overflow: ellipsis/);
    expect(css).toMatch(/\.block \.link \{[^}]*margin-left: -6px/);
  });

  it('comes back when a narrow window gets wide again', async () => {
    const w = await inWindow('wide');
    expect(w.collapsed()).toBe(false);
    w.size('narrow');
    expect(w.collapsed()).toBe(true);
    // Opened over the content and shut again: that is no choice for a wide window.
    w.press();
    w.press();
    w.size('wide');
    expect(w.collapsed()).toBe(false);
    expect((await inWindow('narrow')).collapsed()).toBe(true);
  });

  it('stays collapsed when it was collapsed by hand', async () => {
    const w = await inWindow('wide');
    w.press();
    w.size('narrow');
    w.press();
    w.size('wide');
    expect(w.collapsed()).toBe(true);
  });

  it('keeps focus in the rail when the search button makes way for the search', async () => {
    const w = await inWindow('narrow');
    w.menu.element.querySelector<HTMLButtonElement>('.search-btn')!.focus();
    w.size('wide');
    expect(document.activeElement).toBe(w.menu.search);
  });

  it('has a place for its scroll bar beside the items, not in them', () => {
    expect(css).toMatch(/\.rail-nav \{ padding-right: 0; scrollbar-gutter: stable; scrollbar-width: auto;/);
    expect(css).toContain('.rail-nav::-webkit-scrollbar { width: 4px; }');
  });

  it('draws no focus ring around a title, and puts a button below its text when there is no room', () => {
    expect(css).toContain('.view-head h1:focus { outline: none; }');
    expect(css.slice(css.indexOf('@media (max-width: 640px)'))).toContain('.row.static > .text:has(+ .btn, + span > .btn) { flex-basis: 160px; }');
  });
});

describe('the shadow styles', () => {
  it('put the tokens on the wrapper and turn rem into pixels', () => {
    const css = shadowCss(":root { --a: 1; } :root[data-theme='light'] { --a: 2; } .x { font-size: .75rem; margin: 1rem; }");
    expect(css).toContain(".cx { --a: 1; } .cx[data-theme='light'] { --a: 2; }");
    expect(css).toContain('font-size: 12px; margin: 16px;');
  });
});

describe('scroll-spy', () => {
  it('picks the last sub-page whose top has been reached, and the last one at the end', () => {
    const tops = [0, 300, 700, 1200];
    expect(pickInView(tops, 0, 500, 1500)).toBe(0);
    expect(pickInView(tops, 290, 500, 1500)).toBe(1);
    expect(pickInView(tops, 699, 500, 1500)).toBe(2);
    expect(pickInView(tops, 1000, 500, 1500)).toBe(3);
    expect(pickInView([], 0, 500, 1500)).toBe(-1);
  });

  it('keeps multiple categories open and folds the sidebar independently from the current settings', async () => {
    stubChrome();
    document.body.replaceChildren();
    const menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '0.1.0', channel: () => null, openPage: () => {}, onTheme: () => {} });
    document.body.append(menu.element);
    await menu.start({ view: 'category', id: 'twitch' });
    const click = (selector: string) => menu.element.querySelector<HTMLButtonElement>(selector)!.click();
    const expanded = () => menu.element.querySelectorAll('.nav-item[aria-expanded="true"]').length;
    click('[data-fk="nav:extension"]');
    expect(expanded()).toBe(2);
    click('[data-fk="nav:twitch"]');
    expect(expanded()).toBe(1);
    expect(menu.current).toMatchObject({ id: 'extension' });
    click('.nav-collapse');
    expect(expanded()).toBe(0);
    click('.fold-all');
    expect(menu.content.querySelectorAll('.sub-page:not([data-closed])')).toHaveLength(0);
    click('.fold-all');
    expect(menu.content.querySelectorAll('.sub-page[data-closed]')).toHaveLength(0);
    menu.jumpTo('twitch', 'player', false);
    expect(expanded()).toBe(1);
    expect(menu.element.querySelector('.nav-sub[aria-current="location"]')?.textContent).toBe('Player');
  });

  it('marks the sub-page in view in the rail, and a click jumps to it', async () => {
    stubChrome();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {} }));
    document.body.innerHTML = '';
    const menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '0.1.0', channel: () => null, openPage: () => {}, onTheme: () => {} });
    document.body.append(menu.element);
    await menu.start({ view: 'category', id: 'twitch' });
    const pages = [...menu.content.querySelectorAll<HTMLElement>('.sub-page')];
    expect(pages.map((p) => p.dataset.page)).toEqual(['navigation', 'sidebar', 'channel', 'player']);
    pages.forEach((p, i) => Object.defineProperty(p, 'offsetTop', { value: [60, 400, 900, 2000][i], configurable: true }));
    Object.defineProperties(menu.content, { clientHeight: { value: 600, configurable: true }, scrollHeight: { value: 2400, configurable: true } });
    const marked = () => menu.element.querySelector('.nav-sub[aria-current="location"]')?.textContent;
    menu.content.scrollTop = 950;
    menu.spy();
    expect(marked()).toBe('Channel and chat');
    menu.content.scrollTop = 395;
    menu.spy();
    expect(marked()).toBe('Side bar');
    // A click in the rail scrolls there (at once, with reduced motion) and marks it.
    menu.element.querySelector<HTMLButtonElement>('[data-fk="nav:twitch/player"]')!.click();
    expect(menu.content.scrollTop).toBe(2000);
    expect(marked()).toBe('Player');
    vi.unstubAllGlobals();
  });
});

it('keeps the box and the focus ring of Kick’s button inside its 48px place in the bar', () => {
  const css = menuButton(document, 'kick', () => {}).shadowRoot!.querySelector('style')!.textContent!;
  expect(css).toMatch(/:host \{[^}]*margin: 0 4px;/);
  expect(css).toMatch(/width: 40px; height: 40px;/);
  expect(css.lastIndexOf('outline-offset: -2px')).toBeGreaterThan(css.lastIndexOf('outline-offset: 1px'));
  expect(css).not.toContain('48px');
});
