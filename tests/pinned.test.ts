// @vitest-environment jsdom
// The message pinned over chat: emotes, the sender's personal ones, paint and font, on both sites.
// Markup and React props as read on twitch.tv and kick.com, 2027/01/01.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/content/app';
import { FONT_MESSAGE } from '../src/cosmetics/cyextv';
import { watchPins } from '../src/main/pins';
import { kickPinSender, twitchPinSender } from '../src/main/react';
import { API } from '../src/providers/cyextv';
import { type Settings, merge } from '../src/settings';
import { kick, KICK_HIDE_SELECTORS } from '../src/sites/kick';
import { PIN_EVENT } from '../src/sites/pins';
import { twitch } from '../src/sites/twitch';
import * as F from './fixtures';

const FONT = { id: 'retro', name: 'Retro', url: `https://cdn.cyex.tv/cosmetics/fonts/${'7'.padStart(64, '0')}/font.woff2` };
const PAINT = { id: 'P1', name: 'Sunset', kind: 'linear_gradient', angle: 90, repeat: false, shape: 'circle', stops: [{ at: 0, color: '#FF8800' }, { at: 1, color: '#AA00FF' }], shadows: [] };
const member = (id: string, name: string, zero = false) => ({ ...F.CYEX_SET.emotes[0]!, name, zero_width: zero, emote: { ...F.CYEX_SET.emotes[0]!.emote, id, name } });
const GREEN = 'rgb(1, 2, 3)';

const twitchCard = (text: string, sender: { uid?: string; name: string } | null) =>
  `<div class="pinned-chat__highlight-card${sender ? '' : ' pinned-chat__highlight-card__collapsed'}"${sender?.uid ? ` data-cyextv-uid="${sender.uid}"` : ''}>` +
  `<div class="pinned-chat__pinned-by"><p>Pinned by <span><div><img class="chat-badge" alt="Moderator badge"></div></span>modname</p></div>` +
  `<p class="pinned-chat__message tw-title"><span class="text-fragment" data-a-target="chat-message-text">${text}</span></p>` +
  (sender ? twitchFoot(sender.name) : '') + '</div>';
const twitchFoot = (name: string) => `<div class="foot"><p><span><div><img class="chat-badge" alt="Moderator badge"></div></span><span class="chatter-name" role="button"><span><span style="color: ${GREEN}">${name}</span></span></span> sent at 12:38 AM</p></div>`;
const kickCard = (text: string, sender: { uid?: string; name: string } | null) =>
  `<div role="group" aria-labelledby="island-detail-title-pinned_message"><div class="card"${sender?.uid ? ` data-cyextv-uid="${sender.uid}"` : ''}>` +
  (sender ? `<div data-testid="sent-by">Sent by <div><div><div data-testid="identity-badge-moderator"><svg></svg></div></div><button style="color: ${GREEN}">${sender.name}</button></div></div>` : '') +
  `<div dir="auto" data-testid="pinned-message-content">${text}</div></div></div>`;

const SITES = {
  twitch: { site: twitch, card: twitchCard, pin: '.pinned-chat__highlight-card', text: '.pinned-chat__message', name: '.chatter-name span span', wrap: (card: string) => `<div id="over">${card}</div><div class="chat-scrollable-area__message-container" data-test-selector="chat-scrollable-area__message-container"></div>` },
  kick: { site: kick, card: kickCard, pin: '.card', text: '[data-testid="pinned-message-content"]', name: '[data-testid="sent-by"] button', wrap: (card: string) => `<div data-island id="over">${card}</div><div id="chatroom-messages"></div>` },
} as const;

describe.each(['twitch', 'kick'] as const)('the pinned message on %s', (platform) => {
  const S = SITES[platform];
  let app: App | null = null;
  let answers: Record<string, unknown> = {};
  let calls: { url: string; body?: unknown }[] = [];
  let channel = '1';
  const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
  const text = () => $(S.text);
  const name = () => $(S.name);
  const emotes = () => [...text().querySelectorAll<HTMLElement>('.cyextv-emote')].map((e) => e.dataset.name);
  const settle = async () => { for (let i = 0; i < 12; i++) await vi.advanceTimersByTimeAsync(300); };
  const show = (words: string, sender: { uid?: string; name: string } | null) => { document.body.innerHTML = S.wrap(S.card(words, sender)); };
  const settings = (over: object = {}): Settings => merge({ emotes: { '7tv': false, bttv: false, ffz: false }, cosmetics: { cyexdeck: false, '7tv': false, bttv: false, ffz: false }, ...over });
  const make = (s: Settings, known: unknown = null) => new App({
    site: { ...S.site, channel: async () => ({ platform, id: channel, login: `c${channel}` }) },
    settings: s, sockets: null, known: known as never,
    fetch: (async (url: string, init?: { body?: unknown }) => {
      calls.push({ url, body: init?.body });
      if (url.endsWith('/v1/cosmetics')) return { badges: [{ id: 'B1', name: 'Early', tooltip: 'Early', image: null }], paints: [PAINT], fonts: [FONT] };
      const ids = new URL(url).searchParams.get('ids');
      if (ids) return { users: ids.split(',').filter((i) => i === '7').map((i) => ({ platform_user_id: i, paint_id: 'P1', font_id: 'retro', badge_id: 'B1' })) };
      return answers[url] ?? null;
    }) as never,
    send: async (m) => ((m as { type: string }).type === FONT_MESSAGE ? btoa('wOF2') : null),
  });
  const run = async (s = settings()) => {
    app = make(s);
    void app.loadGlobals();
    app.start();
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    channel = '1';
    calls = [];
    answers = {
      [`${API}/channels/${platform}/1`]: { ...F.CYEX_CHANNEL, allow_personal_emotes: true },
      [`${API}/channels/${platform}/2`]: { ...F.CYEX_CHANNEL, active_set_id: 'S2', allow_personal_emotes: true },
      [`${API}/sets/S1`]: { ...F.CYEX_SET, emotes: [...F.CYEX_SET.emotes, member('Z1', 'hat', true)] },
      [`${API}/sets/S2`]: { ...F.CYEX_SET, id: 'S2', emotes: [member('E9', 'other')] },
      [`${API}/personal-sets/lookup`]: { sets: [{ platform_user_id: '7', set: { emotes: [member('P7', 'mine')] } }, { platform_user_id: '8', set: { emotes: [member('P8', 'theirs')] } }] },
    };
    vi.stubGlobal('FontFace', class { constructor(readonly family: string) {} async load() { return this; } });
    Object.defineProperty(document, 'fonts', { configurable: true, value: new Set() });
  });
  afterEach(() => {
    app?.stop({ restoreText: true });
    app = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('draws channel emotes, the sender’s own, their paint and font, and no badge of ours', async () => {
    show('pogHop mine theirs hi', { uid: '7', name: 'Nora' });
    const html = document.documentElement;
    html.dataset.cyextvSelfId = '8';
    await run();
    delete html.dataset.cyextvSelfId;
    // `theirs` is the viewer's: it isn't the sender's.
    expect(emotes()).toEqual(['pogHop', 'mine']);
    expect(text().textContent).toContain('theirs hi');
    expect(name().dataset.cyextvPaint).toBe('cyextv:P1');
    expect(name().dataset.cyextvFont).toBe('name');
    expect(document.querySelector('.cyextv-badges, [data-cyextv="badge-slot"]')).toBeNull();
  });

  it('a pin with no sender known still gets the channel’s emotes, and the rest when the sender comes', async () => {
    show('pogHop mine', { name: 'Nora' });
    await run();
    expect(emotes()).toEqual(['pogHop']);
    $(S.pin).setAttribute('data-cyextv-uid', '7');
    await settle();
    expect(emotes()).toEqual(['pogHop', 'mine']);
    expect(name().dataset.cyextvPaint).toBe('cyextv:P1');
  });

  it('shows at once when a pin comes later, and for the next one too', async () => {
    show('', null);
    $('#over').innerHTML = '';
    await run();
    for (const [words, uid, want] of [['mine theirs', '7', ['mine']], ['mine theirs', '8', ['theirs']]] as const) {
      $('#over').innerHTML = S.card(words, { uid, name: 'Nora' });
      $(S.pin).dispatchEvent(new Event(PIN_EVENT, { bubbles: true }));
      await settle();
      expect(emotes()).toEqual(want);
    }
    expect(name().dataset.cyextvPaint).toBeUndefined();
    // Gone again: nothing is held on to.
    $('#over').innerHTML = '';
    await settle();
    expect((app as unknown as { pins: Element[] }).pins).toEqual([]);
  });

  it('an edited pin is drawn anew, in the same card', async () => {
    show('pogHop one', { uid: '7', name: 'Nora' });
    await run();
    const node = (text().querySelector('.text-fragment') ?? text()).firstChild as Text;
    node.data = 'mine two';
    await settle();
    expect(emotes()).toEqual(['mine']);
    expect(text().textContent).toBe(' two');
  });

  it('someone else’s message in the same card keeps nothing of the last sender', async () => {
    show('mine theirs', { uid: '7', name: 'Nora' });
    await run();
    expect(emotes()).toEqual(['mine']);
    // The site writes the new name and colour; the words happen to be the same.
    (name().firstChild as Text).data = 'Olga';
    name().style.color = 'rgb(9, 9, 9)';
    $(S.pin).setAttribute('data-cyextv-uid', '8');
    await settle();
    expect(emotes()).toEqual(['theirs']);
    expect(name().dataset.cyextvPaint).toBeUndefined();
    expect(name().dataset.cyextvFont).toBeUndefined();
    expect(name().style.color).toBe('rgb(9, 9, 9)');
    expect(name().style.backgroundImage).toBe('');
    // No longer known whose it is.
    $(S.pin).removeAttribute('data-cyextv-uid');
    await settle();
    expect(emotes()).toEqual([]);
  });

  it('follows the settings: emotes, paints and fonts off, and the site’s own words back', async () => {
    show('pogHop mine', { uid: '7', name: 'Nora' });
    await run();
    app!.stop({ restoreText: true });
    expect(text().textContent).toBe('pogHop mine');
    expect(name().style.color).toBe(GREEN);
    expect(name().dataset.cyextvFont).toBeUndefined();
    await run(settings({ nameFonts: false }));
    expect(name().dataset.cyextvPaint).toBe('cyextv:P1');
    expect(name().dataset.cyextvFont).toBeUndefined();
    app!.stop({ restoreText: true });
    await run(merge({ emotes: { cyextv: false, '7tv': false, bttv: false, ffz: false }, cosmetics: { cyextv: false, cyexdeck: false, '7tv': false, bttv: false, ffz: false } }));
    expect(emotes()).toEqual([]);
    expect(name().dataset.cyextvPaint).toBeUndefined();
    app!.stop({ restoreText: true });
    await run(settings({ disabledChannels: [`${platform}:c1`] }));
    expect(emotes()).toEqual([]);
  });

  it('stays drawn through a settings change that leaves emotes alone', async () => {
    show('pogHop mine', { uid: '7', name: 'Nora' });
    await run();
    const next = settings({ nameFonts: false });
    const known = app!.known(next);
    app!.stop({ restoreText: true, keepDrawn: true });
    app = make(next, known);
    app.start();
    expect(emotes()).toEqual(['pogHop', 'mine']);
    expect(name().dataset.cyextvPaint).toBe('cyextv:P1');
  });

  it('another channel’s pin gets that channel’s emotes', async () => {
    show('pogHop other', { uid: '9', name: 'Nora' });
    await run();
    expect(emotes()).toEqual(['pogHop']);
    channel = '2';
    $('#over').innerHTML = S.card('pogHop other', { uid: '9', name: 'Nora' });
    await settle();
    expect(emotes()).toEqual(['other']);
  });

  it('overlays, emoji, links, mentions and the site’s emotes behave as in a line', async () => {
    show('pogHop hat 🎉 <a href="https://x.test/pogHop">pogHop</a><button class="mention-fragment">@pogHop</button><span data-emote-id="5"><img alt="pogHop"></span>', { uid: '9', name: 'Nora' });
    await run();
    expect(emotes()).toEqual(['pogHop']);
    expect(text().querySelector('.cyextv-emote')!.querySelectorAll('img.cyextv-over')).toHaveLength(1);
    expect(text().querySelector('a')!.textContent).toBe('pogHop');
    expect(text().querySelector('.mention-fragment')!.textContent).toBe('@pogHop');
    expect(text().textContent).toContain('🎉');
  });

  // Attacks.
  it('markup in the message or the name stays words', async () => {
    const bad = '&lt;img src=x onerror=alert(1)&gt; pogHop &lt;script&gt;1&lt;/script&gt;';
    show(bad, { uid: '7', name: '&lt;b&gt;x&lt;/b&gt;' });
    await run();
    expect(emotes()).toEqual(['pogHop']);
    expect(text().querySelector('script, [onerror]')).toBeNull();
    expect(name().children).toHaveLength(0);
    expect(name().textContent).toBe('<b>x</b>');
    expect(name().dataset.cyextvFont).toBeUndefined();
  });

  it('a sender ID that isn’t a number is asked about nowhere', async () => {
    show('pogHop', { uid: '7,8&x=1', name: 'Nora' });
    await run();
    expect(emotes()).toEqual(['pogHop']);
    expect(calls.some((c) => c.url.includes('x=1') || JSON.stringify(c.body ?? '').includes('x=1'))).toBe(false);
  });

  it('hundreds of emotes and a huge text are drawn once, without going round in circles', async () => {
    show(`${'pogHop '.repeat(600)}${'a'.repeat(50_000)}`, { uid: '7', name: 'Nora' });
    await run();
    expect(emotes()).toHaveLength(600);
    const draws = vi.spyOn(app as never as { processPin: () => void }, 'processPin');
    await settle();
    expect(draws).not.toHaveBeenCalled();
  });

  it('pins replaced in a burst cost a few batched lookups, and leave one card watched', async () => {
    show('pogHop', { uid: '7', name: 'Nora' });
    await run();
    calls = [];
    for (let i = 0; i < 200; i++) {
      $('#over').innerHTML = S.card('pogHop', { uid: String(1000 + i), name: 'Nora' });
      $(S.pin).dispatchEvent(new Event(PIN_EVENT, { bubbles: true }));
      await vi.advanceTimersByTimeAsync(5);
    }
    await settle();
    expect(emotes()).toEqual(['pogHop']);
    expect(calls.length).toBeLessThanOrEqual(8);
    expect((app as unknown as { pins: Element[] }).pins).toEqual([$(S.pin)]);
  });

  it('a stopped app no longer touches pins', async () => {
    show('', { name: 'Nora' });
    await run();
    app!.stop();
    $('#over').innerHTML = S.card('pogHop', { uid: '7', name: 'Nora' });
    $(S.pin).dispatchEvent(new Event(PIN_EVENT, { bubbles: true }));
    await settle();
    expect(emotes()).toEqual([]);
  });
});

it('opening Twitch’s folded card paints the name that appears', async () => {
  vi.useFakeTimers();
  document.body.innerHTML = SITES.twitch.wrap(twitchCard('hi', null));
  const pin = document.querySelector('.pinned-chat__highlight-card')!;
  pin.setAttribute('data-cyextv-uid', '7');
  const app = new App({
    site: { ...twitch, channel: async () => ({ platform: 'twitch', id: '1', login: 'c' }) }, settings: merge({}), sockets: null,
    fetch: async (u) => (u.endsWith('/v1/cosmetics') ? { badges: [], paints: [PAINT] } : u.includes('ids=') ? { users: [{ platform_user_id: '7', paint_id: 'P1' }] } : null),
  });
  app.start();
  await vi.advanceTimersByTimeAsync(3000);
  pin.insertAdjacentHTML('beforeend', twitchFoot('Nora'));
  await vi.advanceTimersByTimeAsync(50);
  expect(pin.querySelector<HTMLElement>('.chatter-name span span')!.dataset.cyextvPaint).toBe('cyextv:P1');
  app.stop();
  vi.useRealTimers();
});

describe('whose message it is (page script)', () => {
  type Fiber = { type?: unknown; memoizedProps: unknown; memoizedState?: unknown; return?: Fiber | null; alternate?: Fiber | null };
  const put = (el: Element, fiber: Fiber) => { (el as unknown as Record<string, unknown>)['__reactFiber$t'] = fiber; };
  const message = (id: string, sender: string, words: string) => ({ id, content: { text: words, fragments: [] }, sender: { id: sender, login: 'x' } });
  /** A component's list of hooks: nothing, a ref, then an effect that depends on the message. */
  const hooks = (m: unknown) => ({ memoizedState: null, next: { memoizedState: { current: null }, next: { memoizedState: { tag: 9, deps: [m], next: null }, next: null } } });
  const card = (id: string, m: unknown, viewer = '99'): Fiber => ({ memoizedProps: { userID: viewer, channelID: '1', event: { eventID: id, type: 'pinned_chat' } }, memoizedState: hooks(m) });
  const pinOf = (words: string) => { document.body.innerHTML = SITES.twitch.wrap(twitchCard(words, { name: 'Nora' })); return document.querySelector('.pinned-chat__highlight-card')!; };
  afterEach(() => { document.body.innerHTML = ''; });

  it('Twitch: the message with the card’s ID, never the viewer or another message', () => {
    const pin = pinOf('hi');
    const text = pin.querySelector('.pinned-chat__message')!;
    put(text, { memoizedProps: {}, return: card('a', message('a', '7', 'hi')) });
    expect(twitchPinSender(pin)).toBe('7');
    put(text, { memoizedProps: {}, return: card('a', message('b', '7', 'hi')) });
    expect(twitchPinSender(pin)).toBeNull();
    put(text, { memoizedProps: {}, return: card('a', { id: 'a', sender: { id: '7<x>' } }) });
    expect(twitchPinSender(pin)).toBeNull();
    put(text, { memoizedProps: {}, return: card('a', null) });
    expect(twitchPinSender(pin)).toBeNull();
  });

  it('Twitch: of React’s two versions, the one whose words are shown', () => {
    const pin = pinOf('new <span class="cyextv-emote" data-text="mine"><img alt="other"></span>');
    const old = card('a', message('a', '7', 'old words'));
    old.alternate = card('b', message('b', '8', 'new mine'));
    put(pin.querySelector('.pinned-chat__message')!, { memoizedProps: {}, return: old });
    expect(twitchPinSender(pin)).toBe('8');
    // Neither: unknown rather than a guess.
    old.alternate = card('b', message('b', '8', 'third'));
    expect(twitchPinSender(pin)).toBeNull();
  });

  it('Kick: only the sender whose name is shown', () => {
    document.body.innerHTML = SITES.kick.wrap(kickCard('hi', { name: 'Nora' }));
    const pin = kick.pins!(document)[0]!;
    const sender = (id: unknown, username: string) => ({ memoizedProps: { sender: { id, username } } });
    const button = pin.querySelector('button')!;
    put(button, { memoizedProps: {}, return: sender(7, 'Nora') });
    expect(kickPinSender(pin)).toBe('7');
    put(button, { memoizedProps: {}, return: { ...sender(7, 'Olga'), alternate: sender(8, 'nora') } });
    expect(kickPinSender(pin)).toBe('8');
    put(button, { memoizedProps: {}, return: sender(7, 'Olga') });
    expect(kickPinSender(pin)).toBeNull();
  });

  it('tags the card, tells once, and takes the ID back when the sender is no longer known', async () => {
    const pin = pinOf('hi');
    const text = pin.querySelector('.pinned-chat__message')!;
    put(text, { memoizedProps: {}, return: card('a', message('a', '7', 'hi')) });
    const told = vi.fn();
    document.addEventListener(PIN_EVENT, told);
    const pins = watchPins(document, false);
    pins.look();
    expect(pin.getAttribute('data-cyextv-uid')).toBe('7');
    expect(told).toHaveBeenCalledTimes(1);
    put(text, { memoizedProps: {} });
    text.append('!');
    await Promise.resolve();
    expect(pin.hasAttribute('data-cyextv-uid')).toBe(false);
    expect(told).toHaveBeenCalledTimes(2);
    // Another channel: the old card is let go.
    pin.remove();
    pins.look();
    pin.append('later');
    await Promise.resolve();
    expect(told).toHaveBeenCalledTimes(2);
    pins.stop();
    document.removeEventListener(PIN_EVENT, told);
  });
});

it('hides Kick’s pinned message: its button and its text, not the way back', () => {
  document.body.innerHTML = `<button data-activity="pinned_message" id="open"></button><button aria-label="Back" id="back"></button>${kickCard('hi', { name: 'Nora' })}`;
  const hit = KICK_HIDE_SELECTORS.pinned!.flatMap((s) => [...document.querySelectorAll(s)]);
  expect(hit).toContain(document.querySelector('#open'));
  expect(hit).toContain(document.querySelector('[role="group"]'));
  expect(hit).not.toContain(document.querySelector('#back'));
  document.body.innerHTML = '';
});
