// @vitest-environment jsdom
// The second feature group: clean text, line looks, emote clicks, sounds, the mentions list,
// nicknames and notes, and their settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamer } from '../src/features/streamer/state';
import { EmoteIndex } from '../src/chat/index';
import { EMOTE_CLASS, renderEmotes } from '../src/chat/render';
import { chatLayout } from '../src/features/scroll/chat-layout';
import { richTooltips } from '../src/features/cleanup/rich-tooltips';
import { clickedEmote, emoteClick } from '../src/features/composer/emote-click';
import { SOUNDS, gainFor } from '../src/features/highlights/chime';
import { INBOX_KEY, INBOX_MAX, Inbox, type Mention, addToInbox, readInbox } from '../src/features/highlights/inbox';
import { cleanMessages, cleanText } from '../src/features/looks/clean';
import { lineCss } from '../src/features/looks/lines';
import { usercardNotes } from '../src/features/people/notes-card';
import { NOTES_KEY, NotesStore, applyNick, nicknames, readNotes } from '../src/features/people/notes';
import { FEATURES } from '../src/features/index';
import type { FeatureContext } from '../src/features/types';
import { channelUrl, mentionTime } from '../src/popup/model';
import { DEFAULTS, type Settings, merge } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const withChat = (chat: Partial<Settings['chat']>): Settings => ({ ...DEFAULTS, chat: { ...DEFAULTS.chat, ...chat } });
const ctx = (settings: Settings = DEFAULTS, site: Site = twitch, local: ExtStorageArea | null = null): FeatureContext => ({
  doc: document,
  site,
  settings,
  index: null as never,
  now: () => 1000,
  channel: () => ({ platform: site.platform, id: '1', login: 'chan' }),
  others: () => [],
  local,
});

/** An in-memory storage area. */
function memory(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const area: ExtStorageArea = {
    get: async (k) => (typeof k === 'string' ? (k in data ? { [k]: data[k] } : {}) : { ...data }),
    set: async (items) => void Object.assign(data, items),
  };
  return { area, data };
}

const raf = async () => {
  await Promise.resolve();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
};

const twitchLine = (login: string, body: string) =>
  `<div data-a-target="chat-line-message" data-a-user="${login}"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}">${login}</span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${body}</span></span></div>`;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});
afterEach(() => vi.useRealTimers());

describe('cleanText', () => {
  const both = { invisible: true, zalgo: true };
  it('drops zero-width spaces, word joiners, BOM and 7TV’s duplicate bypass', () => {
    expect(cleanText('KEKW\u{E0000}', both)).toBe('KEKW');
    expect(cleanText('a​b⁠c﻿d­e', both)).toBe('abcde');
  });
  it('keeps joiners letters and emoji need', () => {
    expect(cleanText('👨‍👩‍👧', both)).toBe('👨‍👩‍👧');
    expect(cleanText('می‌خواهم', both)).toBe('می‌خواهم');
    expect(cleanText('a‍b', both)).toBe('ab');
    expect(cleanText('‏שלום', both)).toBe('‏שלום');
  });
  it('cuts stacks of combining marks to three', () => {
    const zalgo = `Z${'́̂̃̄̅̆'}a`;
    expect(cleanText(zalgo, both)).toBe('Ź̂̃a');
    expect(cleanText('café Việt', both)).toBe('café Việt');
    expect(cleanText(zalgo, { invisible: true, zalgo: false })).toBe(zalgo);
  });
  it('cleans the message body before the rest see it, and says so', () => {
    document.body.innerHTML = twitchLine('a', 'KEKW\u{E0000}');
    const m = document.querySelector('[data-a-target="chat-line-message"]')!;
    const f = cleanMessages();
    f.start!(ctx());
    const info = { sender: null, login: 'a', text: 'KEKW\u{E0000}', at: 1 };
    expect(f.prepare!(m, info)).toBe(true);
    expect(m.querySelector('.text-fragment')!.textContent).toBe('KEKW');
    expect(info.text).toBe('KEKW');
    expect(f.prepare!(m, info)).toBeUndefined();
  });
  it('runs first of all the features', () => {
    expect(FEATURES[0]!().id).toBe('cleanText');
  });
});

describe('lineCss', () => {
  const base = { alternate: false, separators: false, fontSize: 0 };
  it('adds font, line height, compact lines and emote size only when set', () => {
    expect(lineCss('.m', base)).toBe('');
    const css = lineCss('.m', { ...base, font: 'mono', lineHeight: 150, compact: true, emoteScale: 200 });
    expect(css).toContain('.m{font-family:ui-monospace');
    expect(css).toContain('.m{line-height:1.5}');
    expect(css).toContain('padding-top:1px');
    expect(css).toContain(`.m .${EMOTE_CLASS}>img{max-height:none;height:calc(var(--cyextv-h,28px)*2);width:auto}`);
    expect(lineCss('.m', { ...base, font: 'site' })).toBe('');
  });

  it('makes Kick’s lines tighter through its own spacing, never with padding on top of it', () => {
    const css = lineCss('.m', { ...base, compact: true }, 'kick');
    expect(css).toBe('.m{--chatroom-message-spacing:1px}');
    expect(lineCss('.m', { ...base, compact: true }, 'twitch')).toContain('padding-top:1px');
  });

  it('grows emotes above 100% with a height (a max-height alone never grows them), and caps at or below 100% as before', () => {
    expect(lineCss('.m', { ...base, emoteScale: 150 })).toBe(`.m .${EMOTE_CLASS}>img{max-height:none;height:calc(var(--cyextv-h,28px)*1.5);width:auto}`);
    expect(lineCss('.m', { ...base, emoteScale: 100 })).toBe(`.m .${EMOTE_CLASS}>img{max-height:28px}`);
    expect(lineCss('.m', { ...base, emoteScale: 50 })).toBe(`.m .${EMOTE_CLASS}>img{max-height:14px}`);
    // The 1x height the size multiplies, capped like the 28px the styles cap at; the attributes keep the room.
    const index = new EmoteIndex([]);
    const images = (h: number) => [{ scale: 1, url: 'https://cdn.7tv.app/emote/e/1x.webp', width: h * 2, height: h }, { scale: 2, url: 'https://cdn.7tv.app/emote/e/2x.webp', width: h * 4, height: h * 2 }];
    index.setSets([{ provider: '7tv', scope: 'global', id: 's', emotes: [{ provider: '7tv', id: 'e', name: 'Wide', animated: false, images: images(32) }, { provider: '7tv', id: 'f', name: 'Tiny', animated: false, images: images(18) }] } as never]);
    const body = document.createElement('span');
    body.textContent = 'Wide Tiny';
    renderEmotes(body, (w) => index.find(w), '', { animations: 'on', tooltips: false });
    const [wide, tiny] = [...body.querySelectorAll<HTMLImageElement>(`.${EMOTE_CLASS}>img`)];
    expect(wide!.style.getPropertyValue('--cyextv-h')).toBe('28px');
    expect(tiny!.style.getPropertyValue('--cyextv-h')).toBe('18px');
    expect([wide!.width, wide!.height]).toEqual([64, 32]);
  });

  it('sets Kick’s own font-size variable and beats its message leading, leaving Twitch as it was', () => {
    const sel = kick.messageSelector;
    const k = lineCss(sel, { ...base, fontSize: 18, lineHeight: 150 }, 'kick');
    expect(k).toContain(`${sel}{font-size:18px;--chatroom-font-size:18px}`);
    expect(k).toContain(`${sel},${sel} [class*="leading-"]{line-height:1.5}`);
    expect(lineCss('.m', { ...base, fontSize: 18, lineHeight: 150 }, 'twitch')).toBe('.m{font-size:18px}\n.m{line-height:1.5}');
  });
});

describe('emote clicks', () => {
  const setup = (mode: Settings['chat']['emoteClick']) => {
    document.body.innerHTML = `${twitchLine('a', '')}<div data-a-target="chat-input" contenteditable="true"></div>`;
    const body = document.querySelector('[data-a-target="chat-line-message-body"]')!;
    const e = document.createElement('span');
    e.className = EMOTE_CLASS;
    e.dataset.name = 'catJAM';
    e.append(document.createElement('img'));
    body.append(e);
    const f = emoteClick();
    f.start!(ctx(withChat({ emoteClick: mode })));
    return { f, img: e.querySelector('img')! };
  };

  it('opens a card without typing, links the provider and dismisses on Escape', () => {
    const { f, img } = setup('card');
    Object.assign(img.parentElement!.dataset, { provider: '7tv', owner: 'Ada', id: 'abc123' });
    img.click();
    const card = document.querySelector('.cyextv-emote-card')!;
    expect(card.textContent).toContain('catJAM');
    expect(card.textContent).toContain('Ada');
    expect(card.textContent).toContain('Hide');
    expect(card.textContent).toContain('Insert');
    expect(card.querySelector('a')?.href).toBe('https://7tv.app/emotes/abc123');
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('');
    document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
    expect(card.isConnected).toBe(false);
    img.click();
    img.click();
    expect(document.querySelector('.cyextv-emote-card')).toBeNull();
    f.stop!();
  });

  it('holds a clicked card during scroll, pointer movement and hover until an outside click', () => {
    const {f,img} = setup('card');
    const hover = richTooltips();
    hover.start!(ctx());
    const other = img.parentElement!.cloneNode(true) as HTMLElement;
    img.parentElement!.after(other);
    img.click();
    const panel = document.querySelector('.cyextv-emote-card')!;
    img.dispatchEvent(new MouseEvent('mouseout', {bubbles:true}));
    document.dispatchEvent(new Event('scroll'));
    other.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));
    other.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    expect(panel.isConnected).toBe(true);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    document.body.click();
    expect(panel.isConnected).toBe(false);
    other.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    hover.stop!();
    f.stop!();
  });

  it('opens a Twitch emote card only inside a chat line', () => {
    const {f,img} = setup('card');
    const native = document.createElement('img');
    native.alt = 'Kappa';
    native.src = 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0';
    img.parentElement!.after(native);
    native.click();
    expect(document.querySelector('.cyextv-emote-card')?.textContent).toContain('Twitch');
    document.body.append(native);
    native.click();
    expect(document.querySelector('.cyextv-emote-card')).toBeNull();
    f.stop!();
  });

  it('uses the same sharp styling for scroll, hover and unread notices and skips chat messages', async () => {
    document.body.innerHTML = '<div class="chat-list--default"><div data-test-selector="chat-scrollable-area__message-container"><button>Chat paused</button></div><button>Chat paused due to scroll</button></div>';
    const f = chatLayout();
    f.start!(ctx({...DEFAULTS,corners:'sharp'}));
    const notice = document.querySelector('.chat-list--default > button')!;
    expect(notice.hasAttribute('data-cx-scroll-notice')).toBe(true);
    expect(document.querySelectorAll('[data-cx-scroll-notice]')).toHaveLength(1);
    const css = [...document.querySelectorAll('style')].find(s => s.textContent.includes('cyextv-chat-grip'))!.textContent;
    expect(css).toContain('.cyextv-paused>button');
    expect(css).toContain('border-radius:var(--cx-r-c)!important');
    notice.insertAdjacentHTML('afterend','<button>Chat paused due to scroll</button>');
    await Promise.resolve();
    expect(document.querySelectorAll('[data-cx-scroll-notice]')).toHaveLength(2);
    notice.insertAdjacentHTML('afterend','<div data-a-target="chat-paused-footer"><button><span>Chat paused due to scroll</span></button></div>');
    await Promise.resolve();
    const footer = document.querySelector('[data-a-target="chat-paused-footer"]')!;
    expect(footer.hasAttribute('data-cx-scroll-notice')).toBe(false);
    expect(footer.querySelector('button')?.hasAttribute('data-cx-scroll-notice')).toBe(true);
    expect(footer.hasAttribute('data-cx-scroll-wrap')).toBe(true);
    f.stop!();
    expect(document.querySelector('[data-cx-scroll-wrap]')).toBeNull();
    expect(document.querySelectorAll('[data-cx-scroll-notice]')).toHaveLength(0);
  });

  it('resizes Twitch chat, persists the choice and restores the native layout', async () => {
    document.body.innerHTML = '<div id="live-page-chat"><div class="channel-root__right-column channel-root__right-column--expanded"></div></div>';
    const f = chatLayout();
    const set = vi.fn(async () => {});
    f.start!(ctx(DEFAULTS,twitch,{get:async()=>({twitchChatWidth:360}),set}));
    await Promise.resolve();
    const grip = document.querySelector<HTMLElement>('.cyextv-chat-grip')!;
    expect(grip.getAttribute('aria-valuenow')).toBe('360');
    grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));
    expect(set).toHaveBeenCalledWith({twitchChatWidth:376});
    grip.dispatchEvent(new MouseEvent('dblclick'));
    expect(set).toHaveBeenCalledWith({twitchChatWidth:0});
    f.stop!();
    expect(grip.isConnected).toBe(false);
    expect(document.documentElement.hasAttribute('data-cx-width')).toBe(false);
  });

  it('starts without asking the page for sizes, and keeps the newest line in view when chat gets shorter', () => {
    let report: () => void = () => {};
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { report = cb; } observe() {} disconnect() {} });
    document.body.innerHTML = '<div id="live-page-chat"><div class="channel-root__right-column channel-root__right-column--expanded"></div></div><div class="chat-list--default"><div data-a-target="chat-scroller"><div data-test-selector="chat-scrollable-area__message-container"></div></div></div>';
    const box = document.querySelector('[data-a-target="chat-scroller"]')!;
    let height = 300, reads = 0;
    Object.defineProperty(box, 'clientHeight', { get: () => { reads++; return height; } });
    Object.defineProperty(box, 'scrollHeight', { get: () => 1000 });
    const inner = vi.spyOn(window, 'innerWidth', 'get').mockImplementation(() => { reads++; return 1600; });
    const f = chatLayout();
    f.start!(ctx(DEFAULTS));
    expect(reads).toBe(0);
    box.scrollTop = 700;
    report();
    height = 260;
    report();
    expect(box.scrollTop).toBe(1000);
    const grip = document.querySelector<HTMLElement>('.cyextv-chat-grip')!;
    grip.focus();
    expect(grip.getAttribute('aria-valuemax')).toBe('720');
    f.stop!();
    inner.mockRestore();
    vi.unstubAllGlobals();
  });

  it('lets the whole width grip take the pointer, and moves Twitch’s arrow with the chat, in theatre mode too', () => {
    document.body.innerHTML = '<div id="live-page-chat"><div class="channel-root__right-column channel-root__right-column--expanded"></div></div>';
    const f = chatLayout();
    f.start!(ctx(DEFAULTS));
    const css = document.getElementById('cyextv-chat-layout')!.textContent!;
    // Twitch's chat has z-index 10 beside the grip.
    expect(Number(/cursor:ew-resize;z-index:(\d+)/.exec(css)![1])).toBeGreaterThan(10);
    expect(css).toMatch(/\.toggle-visibility__right-column--expanded\{\s*transform:translateX\(calc\(-1 \* var\(--cx-chat\)\)\)/);
    expect(css).toMatch(/\.persistent-player--theatre\{width:calc\(100% - var\(--cx-chat\)\)/);
    f.stop!();
  });

  it('finds our emote inside a chat message only', () => {
    const { f, img } = setup('insert');
    expect(clickedEmote(img, twitch.messageSelector)).toBe('catJAM');
    const loose = document.createElement('span');
    loose.className = EMOTE_CLASS;
    loose.dataset.name = 'x';
    document.body.append(loose);
    expect(clickedEmote(loose, twitch.messageSelector)).toBeNull();
    f.stop!();
  });

  it('puts the name in the message box', () => {
    const { f, img } = setup('insert');
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toContain('catJAM');
    f.stop!();
    expect(document.getElementById('cyextv-emoteClick')).toBeNull();
  });

  it('copies the name and says so', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { f, img } = setup('copy');
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    await Promise.resolve();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('catJAM');
    expect(document.getElementById('cyextv-toast')?.textContent).toBe('Copied catJAM');
    expect(document.getElementById('cyextv-toast')?.getAttribute('role')).toBe('status');
    f.stop!();
    expect(document.getElementById('cyextv-toast')).toBeNull();
  });

  it('leaves modified clicks and "off" alone', () => {
    const { f, img } = setup('insert');
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, ctrlKey: true }));
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('');
    f.stop!();
    expect(emoteClick().enabled(withChat({ emoteClick: 'off' }))).toBe(false);
  });
});

describe('sounds', () => {
  it('has notes for each choice and a volume scale with 60 at the earlier level', () => {
    for (const k of ['chime', 'ping', 'pop'] as const) expect(SOUNDS[k].length).toBeGreaterThan(0);
    expect(gainFor(60)).toBeCloseTo(0.15);
    expect(gainFor(0)).toBe(0);
    expect(gainFor(500)).toBeCloseTo(0.25);
  });
});

describe('mentions list', () => {
  const m = (text: string, at = 1): Mention => ({ platform: 'twitch', channel: 'chan', login: 'a', text, at });
  it('reads only well-formed entries, newest first, capped', () => {
    expect(readInbox(null)).toEqual([]);
    expect(readInbox([m('x'), { nope: 1 }, 'y'])).toEqual([m('x')]);
    const many = addToInbox([], Array.from({ length: 80 }, (_, i) => m(String(i), i)));
    expect(many).toHaveLength(INBOX_MAX);
    expect(many[0]!.text).toBe('79');
    expect(addToInbox([], [m('z'.repeat(900))])[0]!.text).toHaveLength(500);
  });

  it('batches writes to the device storage', async () => {
    vi.useFakeTimers();
    const { area, data } = memory({ [INBOX_KEY]: [m('old')] });
    const inbox = new Inbox(area);
    inbox.add(m('one'));
    inbox.add(m('two'));
    expect((data[INBOX_KEY] as Mention[]).length).toBe(1);
    await vi.advanceTimersByTimeAsync(1100);
    expect((data[INBOX_KEY] as Mention[]).map((x) => x.text)).toEqual(['two', 'one', 'old']);
  });

  it('formats popup times and links', () => {
    const now = new Date(2026, 10, 17, 12, 0).getTime();
    expect(mentionTime(now - 10_000, now)).toBe('now');
    expect(mentionTime(now - 5 * 60_000, now)).toBe('5 min');
    expect(mentionTime(now - 3 * 3600_000, now)).toBe('3 h');
    expect(mentionTime(new Date(2026, 0, 2).getTime(), now)).toBe('2026/01/02');
    expect(channelUrl('twitch', 'Chan')).toBe('https://www.twitch.tv/chan');
    expect(channelUrl('kick', 'x/../evil')).toBe('https://kick.com/');
    expect(channelUrl('kick', 'Some-Name')).toBe('https://kick.com/some-name');
    expect(channelUrl('twitch', 'some-name')).toBe('https://www.twitch.tv/');
  });
});

describe('nicknames and notes', () => {
  it('reads stored notes safely', () => {
    expect(readNotes(null)).toEqual({});
    expect(readNotes({ Lumen_Fox: { nick: '  Fox  ', note: '' }, 'bad name': { nick: 'x' }, empty: { nick: '', note: ' ' }, n: { nick: 'a'.repeat(40), note: 'b'.repeat(900) } })).toEqual({
      'twitch:lumen_fox': { nick: 'Fox', note: '' },
      'twitch:n': { nick: 'a'.repeat(25), note: 'b'.repeat(500) },
    });
  });

  it('saves to the device, removes empty entries and tells listeners', async () => {
    const { area, data } = memory();
    const store = new NotesStore();
    await store.load(area);
    const seen = vi.fn();
    store.subscribe(seen);
    await store.set('twitch', 'Lumen_Fox', { nick: 'Fox', note: 'met at the meetup' });
    expect(data[NOTES_KEY]).toEqual({ 'twitch:lumen_fox': { nick: 'Fox', note: 'met at the meetup' } });
    expect(store.get('twitch', 'LUMEN_FOX')?.nick).toBe('Fox');
    await store.set('twitch', 'lumen_fox', { nick: '', note: '' });
    expect(data[NOTES_KEY]).toEqual({});
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('shows the nickname in chat without touching the name’s text, and undoes it', async () => {
    document.body.innerHTML = twitchLine('lumen_fox', 'hi');
    const store = new NotesStore();
    const f = nicknames(store);
    f.start!(ctx());
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    await store.set('twitch', 'lumen_fox', { nick: 'Fox', note: 'a note' });
    expect(name.getAttribute('data-cyextv-nick')).toBe('Fox');
    expect(name.textContent).toBe('lumen_fox');
    expect(name.title).toBe('lumen_fox (your nickname: Fox)\na note');
    expect(document.getElementById('cyextv-nicknames')!.textContent).toContain('content:attr(data-cyextv-nick)');
    f.stop!();
    expect(name.hasAttribute('data-cyextv-nick')).toBe(false);
    expect(name.hasAttribute('title')).toBe(false);
  });

  it('keeps the note out of the tooltip in streamer mode', async () => {
    document.body.innerHTML = twitchLine('lumen_fox', 'hi');
    const store = new NotesStore();
    const f = nicknames(store);
    f.start!(ctx());
    await store.set('twitch', 'lumen_fox', { nick: 'Fox', note: 'a note' });
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    streamer.toggle();
    expect(name.title).not.toContain('a note');
    expect(name.getAttribute('data-cyextv-nick')).toBe('Fox');
    streamer.toggle();
    expect(name.title).toContain('a note');
    f.stop!();
    streamer.reset();
  });

  it('never changes a title the site uses (Kick reads the login from it)', () => {
    const b = document.createElement('button');
    b.title = 'Lumen_Fox';
    b.textContent = 'Lumen_Fox';
    applyNick(b, { nick: 'Fox', note: 'n' });
    expect(b.title).toBe('Lumen_Fox');
    expect(b.getAttribute('data-cyextv-nick')).toBe('Fox');
    applyNick(b, null);
    expect(b.title).toBe('Lumen_Fox');
    expect(b.hasAttribute('data-cyextv-nick')).toBe(false);
    expect(kick.login(Object.assign(document.createElement('div'), { innerHTML: b.outerHTML }))).toBe('lumen_fox');
  });

  it('adds nickname and note fields to the user card, once, above the messages, and saves them', async () => {
    const { area, data } = memory();
    const store = new NotesStore();
    await store.load(area);
    const f = usercardNotes(store);
    f.start!(ctx());
    document.body.innerHTML = '<div data-a-target="viewer-card"><h4><a href="/lumen_fox">L</a></h4><div data-cyextv-usercard="lumen_fox"></div></div>';
    await raf();
    await raf();
    const section = document.querySelectorAll('[data-cyextv-usercard-notes]');
    expect(section).toHaveLength(1);
    expect(section[0]!.nextElementSibling?.hasAttribute('data-cyextv-usercard')).toBe(true);
    const input = section[0]!.querySelector('input')!;
    input.value = 'Fox';
    input.dispatchEvent(new Event('change'));
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect((data[NOTES_KEY] as Record<string, { nick: string }>)['twitch:lumen_fox']!.nick).toBe('Fox');
    f.stop!();
    expect(document.querySelector('[data-cyextv-usercard-notes]')).toBeNull();
  });
});

describe('settings', () => {
  it('has the new defaults', () => {
    const c = DEFAULTS.chat;
    expect([c.font, c.lineHeight, c.compact, c.emoteScale, c.emoteClick]).toEqual(['site', 0, false, 0, 'card']);
    expect([c.cleanInvisible, c.cleanZalgo, c.sound, c.volume, c.mentionsInbox, c.nicknames, c.usercardNotes]).toEqual([true, true, 'chime', 60, true, true, true]);
  });
  it('clamps and checks what is stored', () => {
    const c = merge({ chat: { font: 'comic', lineHeight: 900, emoteScale: 10, emoteClick: 'eat', sound: 'boom', volume: -5, compact: 'yes' } }).chat;
    expect([c.font, c.lineHeight, c.emoteScale, c.emoteClick, c.sound, c.volume, c.compact]).toEqual(['site', 200, 50, 'card', 'chime', 0, false]);
    expect(merge({ chat: { lineHeight: 0, volume: 0 } }).chat.volume).toBe(0);
  });
});
