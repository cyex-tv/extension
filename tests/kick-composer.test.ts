// @vitest-environment jsdom
// Emote card, picker button, inline reply, recall and the countdown on Kick, on markup shaped as
// kick.com drew it (names made up). The composer's own markup wasn't captured: it is a guess.
import { afterEach, describe, expect, it, vi, onTestFinished } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { EMOTE_CLASS } from '../src/chat/render';
import { inlineReply } from '../src/features/actions/reply';
import { emoteMenu } from '../src/features/composer';
import { chatBox, readNotice } from '../src/features/composer/box';
import { emoteClick } from '../src/features/composer/emote-click';
import { boxText } from '../src/features/moderation/send';
import { INSERT_EVENT } from '../src/features/composer/insert-event';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { DEFAULTS, type Settings } from '../src/settings';
import { visibleSets } from '../src/site-emotes';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';

const KEKW = 'https://files.kick.com/emotes/5747996/fullsize';
const EMOTE = `<span class="relative mx-px inline-block" data-emote-id="5747996" data-emote-name="goldKEKW"><div data-state="closed"><img alt="goldKEKW" draggable="false" src="${KEKW}"></div></span>`;

const head = (name: string) =>
  `<div class="inline-flex max-w-full flex-nowrap items-baseline"><span>11:11 PM</span><div class="inline-flex min-w-0"><button class="inline font-bold truncate" title="${name}" data-prevent-expand="true">${name}</button></div><span class="inline-flex font-bold" aria-hidden="true">:&nbsp;</span></div>`;
const row = (index: number, inner: string) => `<div data-index="${index}" class="absolute inset-x-0 top-0"><div class="group/message relative px-2">${inner}</div></div>`;
const message = (index: number, name: string, text = `hello ${EMOTE}`) => row(index, `<div class="rounded-lg px-2">${head(name)}<span class="leading-[1.55] font-normal">${text}</span></div>`);
const PICKER = '<div class="actions"><div><button id="chat-emotes-btn">smile</button></div><button id="send-message-button">Chat</button></div>';
const COMPOSER = `<div id="footer"><div><div data-testid="chat-input" data-lexical-editor="true" contenteditable="true"></div></div>${PICKER}</div>`;

/** What the Kick adapter's nativeEmote hook answers. */
const nativeEmote = (el: Element) => {
  const e = el.closest<HTMLElement>('[data-emote-id]');
  return e ? { id: e.dataset.emoteId!, name: e.dataset.emoteName!, url: `https://files.kick.com/emotes/${e.dataset.emoteId}/fullsize` } : null;
};

function page(rows: string, composer = COMPOSER) {
  document.body.innerHTML = `<div id="channel-chatroom"><div data-chat-entries="true"><div id="chatroom-messages"><div>${rows}</div></div></div>${composer}</div>`;
}
const q = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const input = () => q('[data-testid="chat-input"]');
const list = () => q('#chatroom-messages > div');

let clock = 1000;
function context(site: Site = kick, settings: Settings = DEFAULTS): FeatureContext {
  return {
    doc: document,
    site,
    settings,
    index: new EmoteIndex(DEFAULT_ORDER),
    now: () => clock,
    channel: () => ({ platform: 'kick', id: '42', login: 'somechannel' }),
    others: () => [],
    local: null,
  };
}

const running: Feature[] = [];
function start(f: Feature, ctx = context()): Feature {
  running.push(f);
  f.start!(ctx);
  return f;
}

afterEach(() => {
  running.splice(0).forEach((f) => f.stop!());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('drafts when Kick changes channel', () => {
  const store = () => {
    const map = new Map<string, string>();
    return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } as unknown as Storage & { map: Map<string, string> };
  };
  const BOX = '<div data-testid="chat-input" contenteditable="true"></div>';
  const write = (text: string) => {
    input().textContent = text;
    input().dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('keeps each channel’s text to itself while the channel lookup is still on its way', () => {
    vi.useFakeTimers();
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    const go = (path: string) => {
      history.replaceState(null, '', path);
      navigation.dispatchEvent(new Event('currententrychange'));
    };
    const pass = (ms: number) => {
      for (let i = 0; i < ms; i += 100) {
        clock += 100;
        vi.advanceTimersByTime(100);
      }
    };
    history.replaceState(null, '', '/chan-a');
    page('', `<div id="slot">${BOX}</div>`);
    const s = store();
    // The lookup never answers with the new channel.
    start(chatBox({ storage: s }), { ...context(), channel: () => ({ platform: 'kick', id: '1', login: 'chan-a' }) });
    pass(1000);
    const old = input();
    write('for a');
    go('/chan-b');
    pass(300);
    expect(old.textContent).toBe('for a');
    // Kick draws the new channel's box.
    q('#slot').innerHTML = BOX;
    pass(1200);
    expect(input().textContent).toBe('');
    write('for b');
    pass(2000);
    expect(input().textContent).toBe('for b');
    expect([s.map.get('cyextv-draft:chan-a'), s.map.get('cyextv-draft:chan-b')]).toEqual(['for a', 'for b']);
    // Back again, in a new box: its own draft.
    go('/chan-a');
    q('#slot').innerHTML = BOX;
    pass(1200);
    expect(input().textContent).toBe('for a');
    history.replaceState(null, '', '/');
  });

  it('reads Kick’s own emotes in the box as their names', () => {
    document.body.innerHTML = '<div id="b"><span>hi </span><div><img data-emote-id="1" data-emote-name="KEKW"></div><span>  there</span></div>';
    expect(boxText(document.getElementById('b')!)).toBe('hi KEKW there');
  });
});

describe('the card of Kick’s own emotes', () => {
  const site: Site = { ...kick, nativeEmote };
  const click = () => q('#chatroom-messages img').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  const card = () => document.querySelector<HTMLElement>('.cyextv-emote-card');
  const button = (label: string) => [...card()!.querySelectorAll('button')].find((b) => b.textContent === label)!;

  it('shows name, picture, source and set, and keeps Kick’s tooltip away while open', () => {
    page(message(0, 'viewer1'));
    visibleSets.set(document, [{ owner: null, title: 'Some Channel subscribers', emotes: [{ id: '5747996', name: 'goldKEKW' }] }]);
    start(emoteClick(), context(site));
    const onRow = vi.fn();
    list().addEventListener('click', onRow);
    click();
    expect(card()!.dataset.site).toBe('kick');
    expect(card()!.querySelector('.cyextv-tip-name')!.textContent).toBe('goldKEKW');
    expect(card()!.querySelector('.cyextv-tip-by')!.textContent).toBe('Kick');
    expect(card()!.querySelector('img')!.src).toBe(KEKW);
    expect(card()!.querySelector('dl')!.textContent).toBe('SetSome Channel subscribers');
    expect(card()!.textContent).toContain('Copy name');
    expect(card()!.textContent).not.toContain('Hide');
    expect(onRow).not.toHaveBeenCalled();
    expect('cyextvEmoteCard' in document.documentElement.dataset).toBe(true);
    click();
    expect(card()).toBeNull();
    expect('cyextvEmoteCard' in document.documentElement.dataset).toBe(false);
    visibleSets.delete(document);
  });

  it('closes on a channel switch (Kick keeps features running) and gives Kick its tooltips back', () => {
    vi.useFakeTimers();
    history.replaceState(null, '', '/chan-a');
    page(message(0, 'viewer1'));
    start(emoteClick(), context(site));
    click();
    vi.advanceTimersByTime(1000);
    expect(card()).not.toBeNull();
    history.pushState(null, '', '/chan-b');
    vi.advanceTimersByTime(1000);
    expect(card()).toBeNull();
    expect('cyextvEmoteCard' in document.documentElement.dataset).toBe(false);
    history.replaceState(null, '', '/');
  });

  it('gives focus back to the message box when it closes', () => {
    page(message(0, 'viewer1'));
    start(emoteClick(), context(site));
    input().focus();
    // As in a browser: pressing a non-focusable emote blurs the message box before the click.
    const img = q('#chatroom-messages img');
    img.addEventListener('mousedown', () => input().blur(), { once: true });
    img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(document.body);
    click();
    expect(card()!.contains(document.activeElement)).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(input());
  });

  const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(e);
    return e;
  };
  /** Ours and one of Kick's own, in one line. */
  const OURS = `<span class="${EMOTE_CLASS}" data-name="catJAM" data-provider="7tv" data-id="abc"><img alt="catJAM" src="x.webp"></span>`;
  const TAB_STOPS = 'button, input, a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  const name = () => q<HTMLButtonElement>('#chatroom-messages button');
  const marked = () => [...document.querySelectorAll<HTMLElement>('[data-cyextv-key]')];

  it('walks a line’s emotes with the arrows, without adding a Tab stop', () => {
    page(message(0, 'viewer1', `${OURS} hi ${EMOTE}`) + message(1, 'viewer2'));
    start(emoteClick(), context(site));
    const stops = document.querySelectorAll(TAB_STOPS).length;
    expect(marked()).toHaveLength(0);
    name().focus();
    // Only the focused line is touched.
    expect(marked().map((el) => [el.getAttribute('tabindex'), el.getAttribute('role'), el.getAttribute('aria-label')])).toEqual([
      ['-1', 'button', 'catJAM'],
      ['-1', 'button', 'goldKEKW'],
    ]);
    expect(document.querySelectorAll(TAB_STOPS)).toHaveLength(stops);
    const [ours, own] = marked();
    key(name(), 'ArrowRight');
    expect(document.activeElement).toBe(ours);
    key(ours!, 'ArrowRight');
    expect(document.activeElement).toBe(own);
    key(own!, 'ArrowLeft');
    key(ours!, 'ArrowLeft');
    expect(document.activeElement).toBe(name());
  });

  it.each(['Enter', ' '])('opens the card with %j and gives focus back to the emote on Escape or Close', (press) => {
    page(message(0, 'viewer1', `${OURS} hi ${EMOTE}`));
    start(emoteClick(), context(site));
    name().focus();
    expect(marked()).toHaveLength(2);
    for (const emote of marked()) {
      emote.focus();
      expect(key(emote, press).defaultPrevented).toBe(true);
      expect(card()!.getAttribute('aria-label')).toBe(emote.getAttribute('aria-label'));
      key(document.activeElement!, 'Escape');
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(emote);
      key(emote, press);
      card()!.querySelector<HTMLButtonElement>('.cx-dismiss')!.click();
      expect(document.activeElement).toBe(emote);
    }
  });

  it('leaves the mouse as it was, and takes its attributes back when stopped', () => {
    page(message(0, 'viewer1'));
    const f = start(emoteClick(), context(site));
    name().focus();
    const img = q('#chatroom-messages img');
    expect(img.hasAttribute('tabindex')).toBe(true);
    img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(img.hasAttribute('tabindex')).toBe(false);
    expect(img.hasAttribute('role')).toBe(false);
    name().blur();
    name().focus();
    f.stop!();
    expect(marked()).toHaveLength(0);
    expect(img.hasAttribute('tabindex')).toBe(false);
  });

  it('inserts it as an emote, or as its code when the editor won’t take it', () => {
    page(message(0, 'viewer1'));
    start(emoteClick(), context(site));
    const got: unknown[] = [];
    const take = (e: Event) => (got.push(JSON.parse((e as CustomEvent<string>).detail)), e.preventDefault());
    document.addEventListener(INSERT_EVENT, take);
    click();
    button('Insert').click();
    document.removeEventListener(INSERT_EVENT, take);
    expect(got).toEqual([{ emote: { id: '5747996', name: 'goldKEKW' } }]);
    click();
    button('Insert').click();
    expect(input().textContent).toBe('[emote:5747996:goldKEKW] ');
  });

  it('keeps Twitch’s look, takes Kick’s colours on Kick, and keeps sharp corners there', () => {
    start(emoteClick(), context(site));
    const css = q('#cyextv-emoteClick').textContent!;
    // Both sites' colours and corners come from the shared properties (tests/site-look.test.ts).
    expect(css).toContain('background: var(--cx-surface)');
    expect(css).toContain('border-radius: var(--cx-r-s)');
    expect(css).not.toContain('[data-site="kick"]{--cx-');
    expect(css).toContain('[data-radix-popper-content-wrapper]:has([role="tooltip"]){display:none!important}');
  });
});

describe('the picker on Kick', () => {
  const raw = [{ id: 'Global', name: 'Global', emotes: [{ id: 5747996, name: 'goldKEKW' }] }];
  const answer = () => vi.spyOn(window, 'fetch').mockResolvedValue({ ok: true, json: async () => raw } as Response);

  it('sits before Kick’s own emote button, hides that one only and leaves Send alone', async () => {
    page('');
    const fetched = answer();
    start(emoteMenu());
    const ours = q('.cyextv-em-btn');
    // Beside Kick's button, not inside its wrapper.
    expect(ours.parentElement).toBe(q('.actions'));
    expect(ours.nextElementSibling).toBe(q('#chat-emotes-btn').parentElement);
    expect(q('#chat-emotes-btn').hasAttribute('data-cyextv-site-picker')).toBe(true);
    expect(q('#send-message-button').hasAttribute('data-cyextv-site-picker')).toBe(false);
    await vi.waitFor(() => expect(visibleSets.get(document)?.[0]?.emotes[0]?.name).toBe('goldKEKW'));
    fetched.mockRestore();
  });

  it('never takes the send button for Kick’s emote button', () => {
    page('', '<div><div><div data-testid="chat-input" contenteditable="true"></div></div><button id="send-message-button">Chat</button></div>');
    const fetched = answer();
    start(emoteMenu());
    expect(q('.cyextv-em-btn').nextElementSibling).toBe(q('#send-message-button'));
    expect(q('#send-message-button').hasAttribute('data-cyextv-site-picker')).toBe(false);
    fetched.mockRestore();
  });

  it('is lined up with a one-line message box on Kick too', () => {
    page('');
    const fetched = answer();
    let resized: () => void = () => {};
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized = cb; } observe() {} disconnect() {} });
    start(emoteMenu());
    const ours = q('.cyextv-em-btn');
    input().getBoundingClientRect = () => ({ top: 106, height: 20 }) as DOMRect;
    ours.getBoundingClientRect = () => ({ top: 96, height: 30 }) as DOMRect;
    resized();
    expect(ours.style.translate).toBe('0 5px');
    fetched.mockRestore();
  });
});

describe('inline reply on Kick', () => {
  const ours = () => document.querySelector<HTMLButtonElement>('[data-cyextv-reply-action]')!;
  function say(f: Feature, html: string): Element {
    list().insertAdjacentHTML('beforeend', html);
    const m = list().lastElementChild!;
    f.message!(m, {} as MessageInfo);
    return m;
  }

  it('puts the button after the text and skips rows nobody sent', () => {
    page('');
    const f = start(inlineReply());
    const m = say(f, message(0, 'Viewer1'));
    expect(kick.body(m)!.nextElementSibling).toBe(ours());
    const divider = say(f, row(1, '<div class="flex"><div class="h-px"></div><div>New messages</div></div>'));
    expect(divider.querySelector('[data-cyextv-reply-action]')).toBeNull();
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    expect(css).toContain('#chatroom-messages [data-index]:is(:hover,:focus-within) button[data-cyextv-reply-action]');
    // Over the line's corner, out of the text: a nearly full line never wraps it onto a blank line of its own.
    expect(css).toMatch(/\[data-index\] button\[data-cyextv-reply-action\]\{[^}]*position:absolute/);
    // Beside a moderator's Pin button (top right), not on it.
    expect(css).toContain('[data-cyextv-pinnable] button[data-cyextv-reply-action]{inset-inline-end:40px}');
    f.stop!();
    running.pop();
    expect(ours()).toBeNull();
  });

  it('sits in the middle of a one-line message and a fixed step from the bottom of a longer one', () => {
    page('');
    start(inlineReply());
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    expect(css).toContain('bottom:min(calc(50% - 10px),7px);width:20px;height:20px');
    // The larger one on touch screens as well.
    expect(css).toContain('bottom:min(calc(50% - 12px),5px);width:24px;height:24px');
  });

  it('uses Kick’s own reply button, never ours with the same label', () => {
    page('');
    const f = start(inlineReply());
    const m = say(f, message(0, 'viewer1'));
    const native = document.createElement('button');
    native.setAttribute('aria-label', 'Reply');
    const act = vi.fn();
    native.onclick = act;
    m.append(native);
    ours().click();
    expect(act).toHaveBeenCalledOnce();
    expect(ours().getAttribute('aria-label')).toBe('Reply');
    expect(input().textContent).toBe('');
  });

  it('types @name where Kick offers no reply button', () => {
    page('');
    const f = start(inlineReply());
    say(f, message(0, 'Viewer1'));
    input().textContent = 'yes';
    ours().click();
    expect(input().textContent).toBe('yes @Viewer1 ');
  });
});

describe('recalling sent messages on Kick', () => {
  const sent = (f: Feature, login: string, text: string) => f.message!(document.createElement('div'), { sender: null, login, text, at: 1 });
  const up = () => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    return input().textContent;
  };
  const named = { ...DEFAULTS, chat: { ...DEFAULTS.chat, myNames: ['@Viewer1'] } };

  it('knows your lines by “Your other names” while the site can’t tell who you are', () => {
    page('');
    const f = start(chatBox({ storage: null }), context({ ...kick, self: () => null }, named));
    sent(f, 'viewer2', 'not mine');
    expect(up()).toBe('');
    sent(f, 'viewer1', 'mine');
    expect(up()).toBe('mine');
  });

  it('knows them by the signed-in login once the site tells it', () => {
    page('');
    const f = start(chatBox({ storage: null }), context({ ...kick, self: () => 'viewer2' }, named));
    sent(f, 'viewer1', 'another account');
    expect(up()).toBe('');
    sent(f, 'viewer2', 'mine');
    expect(up()).toBe('mine');
  });
});

describe('slow mode and timeouts on Kick', () => {
  it('reads Kick-like wording', () => {
    expect(readNotice('Slow mode enabled. Send a message every 2 minutes.')).toEqual({ slow: 120 });
    expect(readNotice('Slow mode is on (10s)')).toEqual({ slow: 10 });
    expect(readNotice('Slow mode has been disabled')).toEqual({ slow: 0 });
    expect(readNotice('You are timed out for 5 minutes.')).toEqual({ timeout: 300 });
    expect(readNotice('You’ve been timed out from this chat for 30s')).toEqual({ timeout: 30 });
    expect(readNotice('Please wait 7 seconds before sending another message.')).toEqual({ wait: 7 });
    expect(readNotice('wait 7 seconds and he will do it')).toBeNull();
    expect(readNotice('This room is in slow mode and you are sending messages too quickly. You will be able to talk again in 25 seconds.')).toBeNull();
  });

  const chip = () => document.querySelector('.cyextv-boxinfo')?.textContent ?? null;
  const notice = (text: string, index = 9) => row(index, `<div><span>${text}</span></div>`);

  it('counts down from a notice row in the list, not from what someone typed or text elsewhere', async () => {
    page('');
    start(chatBox({ storage: null }));
    document.body.insertAdjacentHTML('beforeend', '<div>You are timed out for 9 minutes.</div>');
    list().insertAdjacentHTML('beforeend', message(1, 'viewer1', 'You are timed out for 9 minutes.'));
    await Promise.resolve();
    expect(chip()).toBeNull();
    list().insertAdjacentHTML('beforeend', notice('You are timed out for 2 minutes.'));
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 2m');
  });

  it('reads a notice whose words Kick draws after its row', async () => {
    page(message(8, 'viewer1'));
    start(chatBox({ storage: null }));
    list().insertAdjacentHTML('beforeend', notice('', 9));
    await Promise.resolve();
    list().lastElementChild!.querySelector('span')!.insertAdjacentHTML('beforeend', '<span>You are timed out for 1 minute.</span>');
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 1m');
  });

  it('ignores an old notice Kick draws again when you scroll back up', async () => {
    page(message(40, 'viewer1') + message(41, 'viewer2'));
    start(chatBox({ storage: null }));
    list().insertAdjacentHTML('afterbegin', notice('You are timed out for 9 minutes.', 12));
    await Promise.resolve();
    expect(chip()).toBeNull();
    list().insertAdjacentHTML('beforeend', notice('You are timed out for 2 minutes.', 42));
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 2m');
  });

  it('still reads new notices once Kick’s list is full and every new row takes the last index', async () => {
    page(message(298, 'viewer1') + message(299, 'viewer2'));
    start(chatBox({ storage: null }));
    for (const r of list().querySelectorAll('[data-index]')) r.setAttribute('data-index', String(Number(r.getAttribute('data-index')) - 1));
    list().insertAdjacentHTML('beforeend', notice('You are timed out for 1 minute.', 299));
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 1m');
  });

  it('does not count again from a notice whose row Kick makes anew, but does from the next one', async () => {
    page(message(7, 'viewer1') + message(8, 'viewer2'));
    start(chatBox({ storage: null }));
    const words = 'You are timed out for 2 minutes.';
    list().insertAdjacentHTML('beforeend', notice(words, 9));
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 2m');
    // Scrolled up a little, it stays the last row drawn while messages come in below.
    const parent = list().querySelector('[data-index]')!.parentElement!;
    const anew = (...more: string[]) => {
      clock += 60_000;
      const rows = [...parent.children].map((r) => r.outerHTML);
      parent.innerHTML = [...rows, ...more].join('');
      return Promise.resolve();
    };
    // The chip is only drawn again on a tick or a notice; one that says nothing new leaves it.
    await anew();
    expect(chip()).toBe('Timed out: 2m');
    list().insertAdjacentHTML('beforeend', notice('Please wait 8 seconds before sending another message.', 10));
    await Promise.resolve();
    expect(chip()).toBe('Timed out: 1m');
    // The same words again, under the one made anew, are a new notice.
    list().lastElementChild!.remove();
    await anew(notice(words, 10));
    expect(chip()).toBe('Timed out: 2m');
  });

  describe('after a jump up the list', () => {
    /** A row as the page script tags it: its message's time and ID. */
    const tagged = (index: number, sent: number, name = 'viewer1') => message(index, name).replace('data-index', `data-cyextv-sent="${1_790_000_000_000 + sent * 1000} m${index}" data-index`);
    const jump = async (...rows: string[]) => {
      // Two steps, as the rows before are out of the page by then.
      list().innerHTML = '';
      await Promise.resolve();
      list().innerHTML = rows.join('');
      await Promise.resolve();
    };
    const WORDS = 'You are timed out for 2 minutes.';
    const info = (sent: number, login = 'viewer1'): MessageInfo => ({ sender: null, login, text: 'hi', at: clock, sent: 1_790_000_000_000 + sent * 1000 });

    it('does not read an old notice as the last row drawn', async () => {
      page(tagged(200, 900));
      const f = start(chatBox({ storage: null }));
      f.message!(list().lastElementChild!, info(900));
      await jump(tagged(11, 100), notice(WORDS, 12));
      expect(chip()).toBeNull();
      // Newer ones Kick doesn't draw count too.
      await jump(tagged(200, 900), notice(WORDS, 201));
      expect(chip()).toBe('Timed out: 2m');
    });

    it('reads a timeout in a quiet channel opened after a busy one', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      onTestFinished(() => {
        vi.useRealTimers();
        history.replaceState(null, '', '/');
      });
      history.replaceState(null, '', '/busy');
      page(tagged(200, 900));
      const f = start(chatBox({ storage: null }));
      f.message!(list().lastElementChild!, info(900));
      history.replaceState(null, '', '/quiet');
      vi.advanceTimersByTime(1000);
      await jump(tagged(8, 100));
      list().insertAdjacentHTML('beforeend', notice(WORDS, 9));
      await Promise.resolve();
      expect(chip()).toBe('Timed out: 2m');
    });

    it('does not read a notice twice when nothing was said since', async () => {
      page(tagged(8, 100));
      start(chatBox({ storage: null }));
      list().insertAdjacentHTML('beforeend', notice(WORDS, 9));
      await Promise.resolve();
      clock += 60_000;
      await jump(tagged(1, 50));
      await jump(tagged(8, 100), notice(WORDS, 9));
      // One with nothing new to say draws the time left.
      list().insertAdjacentHTML('beforeend', notice('Please wait 8 seconds before sending another message.', 10));
      await Promise.resolve();
      expect(chip()).toBe('Timed out: 1m');
      // The same words on a row below are a new one.
      list().insertAdjacentHTML('beforeend', notice(WORDS, 11));
      await Promise.resolve();
      expect(chip()).toBe('Timed out: 2m');
    });

    it('reads a timeout although it took your own last messages away', async () => {
      page(tagged(8, 100));
      const f = start(chatBox({ storage: null }), context({ ...kick, self: () => 'viewer2' }));
      f.heard!({ ...info(100), id: 'm8', badges: [], replyTo: null, name: 'viewer1', color: '', sent: 1_790_000_100_000 });
      f.heard!({ ...info(160, 'viewer2'), id: 'm9', badges: [], replyTo: null, name: 'viewer2', color: '', sent: 1_790_000_160_000 });
      list().insertAdjacentHTML('beforeend', notice(WORDS, 9));
      await Promise.resolve();
      expect(chip()).toBe('Timed out: 2m');
    });
  });

  it('follows a chat list that mounts after it started', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = COMPOSER;
    start(chatBox({ storage: null }));
    document.body.insertAdjacentHTML('afterbegin', '<div id="chatroom-messages"><div></div></div>');
    vi.advanceTimersByTime(1000);
    list().insertAdjacentHTML('beforeend', notice('Please wait 8 seconds before sending another message.'));
    await Promise.resolve();
    expect(chip()).toBe('Slow mode: 8s');
  });
});
