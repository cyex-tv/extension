// @vitest-environment jsdom
// Page features (phase 5b): player tweaks, side bar previews, chat replay, whispers, drops,
// streamer mode and the compatibility check, against markup shaped like twitch.tv's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STYLES } from '../src/chat/render';
import { App } from '../src/content/app';
import { FEATURES } from '../src/features/index';
import { shouldNotifyMention } from '../src/features/notify/rules';
import { claimDrops, whispersCss, whispersHide } from '../src/features/page/misc';
import { CLICK_WAIT_MS, STATS_ID, parseStats, playerStats, skipMature, statRows, videoClick, videoStats } from '../src/features/page/player';
import { EXPAND_WAIT_MS, COLLAPSE_WAIT_MS, PREVIEW_ID, PREVIEW_WAIT_MS, liveCardLogin, previewUrl, sideExpand, sidePreview } from '../src/features/page/sidebar';
import { TICK_MS, onTick } from '../src/features/page/ui';
import { isShortcut, liveOnOwnChannel, streamerClass, streamerCss, streamerMode } from '../src/features/streamer/index';
import { streamer, streamerNote } from '../src/features/streamer/state';
import type { Feature, FeatureContext } from '../src/features/types';
import { checkHooks } from '../src/health/check';
import { contrast, parseColor, readableColors } from '../src/features/looks/readable';
import { statsText, twitchPlayerStats, twitchReplayChannel, twitchReplaySender } from '../src/main/react';
import { LEFT_TO, compatSummary, leftTo, parseOthers } from '../src/menu/compat';
import { BUTTON_LABEL, buttonOf, menuButton } from '../src/menu/button';
import { pageOf } from '../src/options/schema';
import { DEFAULTS, type Settings, merge } from '../src/settings';
import { PAGE_PARTS } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { TWITCH_PAGE, twitch } from '../src/sites/twitch';
import { TWITCH_CHAT, TWITCH_CLIP_CHAT, TWITCH_PAGE_FIXTURE, TWITCH_REPLAY, TWITCH_REPLAY_LIVE, twitchReplayProps } from './site-fixtures';

const withPage = (page: Partial<Settings['page']>, more: Partial<Settings> = {}): Settings => ({ ...DEFAULTS, ...more, page: { ...DEFAULTS.page, ...page } });
const ctx = (settings: Settings, site = twitch): FeatureContext => ({ doc: document, site, settings, index: null as never, now: Date.now, channel: () => null, others: () => [], local: null });

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.documentElement.className = '';
  for (const a of [...document.documentElement.attributes]) if (a.name.startsWith('data-')) document.documentElement.removeAttribute(a.name);
  streamer.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('settings', () => {
  it('start off, except chat replay, and streamer mode automatic', () => {
    expect(DEFAULTS.page).toEqual({ skipMature: false, stats: false, videoClick: 'none', sidePreview: false, sideExpand: false, replay: true, whispers: 'never', claimDrops: false, offlineScreens: 'animated' });
    expect(DEFAULTS.streamer.when).toBe('auto');
  });

  it('merge keeps good values and drops junk', () => {
    const s = merge({ page: { videoClick: 'mute', whispers: 'loud', stats: 'yes', replay: false }, streamer: { when: 'always', sounds: false, links: 1 } });
    expect(s.page).toMatchObject({ videoClick: 'mute', whispers: 'never', stats: false, replay: false });
    expect(s.streamer).toMatchObject({ when: 'always', sounds: false, links: true });
  });

  it('every new setting sits on its page in the menu', () => {
    expect(pageOf('page.skipMature')).toBe('twitch/player');
    expect(pageOf('page.videoClick')).toBe('twitch/player');
    expect(pageOf('page.sidePreview')).toBe('twitch/sidebar');
    expect(pageOf('page.sideExpand')).toBe('twitch/sidebar');
    expect(pageOf('page.whispers')).toBe('twitch/navigation');
    expect(pageOf('page.replay')).toBe('twitch/channel');
    expect(pageOf('chat.hide.replayTimes')).toBe('twitch/channel');
    expect(pageOf('chat.hide.pointsBits')).toBe('twitch/channel');
    expect(pageOf('page.claimDrops')).toBe('twitch/channel');
    expect(pageOf('streamer.when')).toBe('streamer/mode');
  });
});

describe('selector check', () => {
  it('finds every page part on a page that has them all', () => {
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const hooks = Object.fromEntries(checkHooks(twitch, document).map((h) => [h.key, h]));
    for (const p of PAGE_PARTS) expect(hooks[`page.${p}`]?.found, p).toBe(true);
    expect(Object.keys(TWITCH_PAGE).sort()).toEqual([...PAGE_PARTS].sort());
  });

  it('counts chat replay lines', () => {
    document.body.innerHTML = TWITCH_REPLAY;
    const hooks = Object.fromEntries(checkHooks(twitch, document).map((h) => [h.key, h]));
    expect(hooks.replayLines).toMatchObject({ found: true, count: 2 });
    expect(hooks.messages?.count).toBe(2);
  });

  it('marks the page parts unused on Kick', () => {
    expect(checkHooks(kick, document).filter((h) => h.key.startsWith('page.')).every((h) => h.unused)).toBe(true);
  });
});

describe('skip the mature-content warning', () => {
  it('clicks Twitch’s own button once', () => {
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const button = document.querySelector<HTMLElement>('[data-a-target="content-classification-gate-overlay-start-watching-button"]')!;
    const clicked = vi.fn();
    button.addEventListener('click', clicked);
    vi.useFakeTimers();
    const f = skipMature();
    f.start!(ctx(withPage({ skipMature: true })));
    vi.advanceTimersByTime(TICK_MS * 3);
    expect(clicked).toHaveBeenCalledTimes(1);
    f.stop!();
  });

  it('is off by default and left to 7TV', () => {
    const f = skipMature();
    expect(f.enabled(DEFAULTS)).toBe(false);
    expect(f.providedBy).toContain('7tv');
  });
});

describe('stats overlay', () => {
  it('reads only known keys with plain numbers', () => {
    expect(parseStats('latency:1.25;fps:60;evil:3;bitrate:6000000;width:1920;height:1080')).toEqual({ source: 'player', latency: 1.25, fps: 60, bitrate: 6000000, width: 1920, height: 1080 });
    expect(parseStats('latency:<b>')).toBeNull();
    expect(parseStats(null)).toBeNull();
    expect(parseStats('x'.repeat(400))).toBeNull();
  });

  it('labels an estimate from the video as a lower bound', () => {
    const rows = statRows({ source: 'video', buffer: 2.5, width: 1280, height: 720, fps: 30, dropped: 2 });
    expect(rows.map((r) => r[0])).toEqual(['Buffer (latency at least)', 'Resolution', 'Frames', 'Dropped']);
    expect(statRows({ source: 'player', latency: 1.234, bitrate: 6_000_000 })).toEqual([
      ['Latency', '1,23 s'],
      ['Bitrate', '6.000 kbps'],
    ]);
  });

  it('counts frames a second between two looks', () => {
    const video = document.createElement('video');
    let total = 100;
    Object.defineProperty(video, 'getVideoPlaybackQuality', { value: () => ({ totalVideoFrames: total, droppedVideoFrames: 1 }) });
    const first = videoStats(video, 1000, null);
    total = 160;
    const second = videoStats(video, 2000, first.frames);
    expect(second.stats.fps).toBe(60);
    expect(second.stats.dropped).toBe(1);
  });

  it('asks the page script for numbers, draws in the player, and tidies up', () => {
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    document.documentElement.setAttribute('data-cyextv-player-stats', 'latency:1.5;fps:60');
    const f = playerStats();
    f.start!(ctx(withPage({ stats: true })));
    expect(document.documentElement.hasAttribute('data-cyextv-want-stats')).toBe(true);
    const host = document.getElementById(STATS_ID)!;
    expect(host.parentElement?.classList.contains('video-player')).toBe(true);
    const text = host.shadowRoot!.textContent!;
    expect(text).toContain('1,50 s');
    expect(text).toContain('From Twitch’s player');
    f.stop!();
    expect(document.getElementById(STATS_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-cyextv-want-stats')).toBe(false);
  });
});

describe('clicking the video', () => {
  const setup = (mode: 'pause' | 'mute') => {
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const play = vi.fn();
    const mute = vi.fn();
    document.querySelector('[data-a-target="player-play-pause-button"]')!.addEventListener('click', play);
    document.querySelector('[data-a-target="player-mute-unmute-button"]')!.addEventListener('click', mute);
    const f = videoClick();
    f.start!(ctx(withPage({ videoClick: mode })));
    return { f, play, mute, area: document.querySelector<HTMLElement>('[data-a-target="player-overlay-click-handler"]')! };
  };

  it('pauses through Twitch’s own button, after the double-click wait', () => {
    vi.useFakeTimers();
    const { f, play, area } = setup('pause');
    const twitchOwn = vi.fn();
    document.body.addEventListener('click', (e) => e.target === area && twitchOwn());
    area.click();
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CLICK_WAIT_MS);
    expect(play).toHaveBeenCalledTimes(1);
    // Twitch's own click on the video area was held back.
    expect(twitchOwn).not.toHaveBeenCalled();
    f.stop!();
  });

  it('mutes, leaves a double click (full screen) alone, and never takes the controls’ clicks', () => {
    vi.useFakeTimers();
    const { f, mute, play, area } = setup('mute');
    area.click();
    area.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    vi.advanceTimersByTime(CLICK_WAIT_MS);
    expect(mute).not.toHaveBeenCalled();
    area.click();
    vi.advanceTimersByTime(CLICK_WAIT_MS);
    expect(mute).toHaveBeenCalledTimes(1);
    document.querySelector<HTMLElement>('[data-a-target="player-play-pause-button"]')!.click();
    vi.advanceTimersByTime(CLICK_WAIT_MS);
    expect(play).toHaveBeenCalledTimes(1);
    expect(mute).toHaveBeenCalledTimes(1);
    f.stop!();
  });

  it('runs only for pause or mute', () => {
    expect(videoClick().enabled(DEFAULTS)).toBe(false);
    expect(videoClick().enabled(withPage({ videoClick: 'mute' }))).toBe(true);
  });
});

describe('side bar', () => {
  it('builds Twitch’s preview address for logins only', () => {
    expect(previewUrl('Nora', 0)).toBe('https://static-cdn.jtvnw.net/previews-ttv/live_user_nora-320x180.jpg?t=0');
    expect(previewUrl('../evil', 0)).toBeNull();
  });

  it('knows live cards from offline ones', () => {
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const [live, off] = document.querySelectorAll('a.side-nav-card__link');
    expect(liveCardLogin(live!)).toBe('nora');
    expect(liveCardLogin(off!)).toBeNull();
  });

  it('shows the thumbnail after a rest on a live channel, by mouse or keyboard, and Escape closes it', () => {
    vi.useFakeTimers();
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const f = sidePreview();
    f.start!(ctx(withPage({ sidePreview: true })));
    const [live, off] = document.querySelectorAll<HTMLElement>('a.side-nav-card__link');
    live!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(PREVIEW_WAIT_MS);
    const host = document.getElementById(PREVIEW_ID)!;
    expect(host.shadowRoot!.querySelector('img')!.getAttribute('src')).toContain('live_user_nora-320x180.jpg');
    expect(host.shadowRoot!.querySelector('[role="tooltip"]')).not.toBeNull();
    // No picture: its place stays, so the note doesn't shrink.
    host.shadowRoot!.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(host.shadowRoot!.querySelector('.none')!.textContent).toBe('No preview');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById(PREVIEW_ID)).toBeNull();
    off!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(PREVIEW_WAIT_MS);
    expect(document.getElementById(PREVIEW_ID)).toBeNull();
    live!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(PREVIEW_WAIT_MS);
    expect(document.getElementById(PREVIEW_ID)).not.toBeNull();
    f.stop!();
    expect(document.getElementById(PREVIEW_ID)).toBeNull();
  });

  it('opens a collapsed side bar on hover with Twitch’s arrow, and closes it after', () => {
    vi.useFakeTimers();
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const nav = document.getElementById('side-nav')!;
    const arrow = nav.querySelector<HTMLElement>('[data-a-target="side-nav-arrow"]')!;
    // Twitch's arrow flips the side bar between collapsed and open.
    arrow.addEventListener('click', () => nav.setAttribute('data-a-target', nav.getAttribute('data-a-target') === 'side-nav-bar-collapsed' ? 'side-nav-bar' : 'side-nav-bar-collapsed'));
    const f = sideExpand();
    f.start!(ctx(withPage({ sideExpand: true })));
    nav.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(EXPAND_WAIT_MS);
    expect(nav.getAttribute('data-a-target')).toBe('side-nav-bar');
    nav.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(COLLAPSE_WAIT_MS);
    expect(nav.getAttribute('data-a-target')).toBe('side-nav-bar-collapsed');
    f.stop!();
  });
});

describe('whispers and drops', () => {
  it('hides whispers always, or only in full screen', () => {
    const css = whispersCss(['.whispers-open-threads']);
    expect(css).toContain('html.cyextv-whispers-always .whispers-open-threads');
    expect(css).toContain('html.cyextv-whispers-fullscreen:has(:fullscreen) .whispers-open-threads');
    const f = whispersHide();
    f.start!(ctx(withPage({ whispers: 'fullscreen' })));
    expect(document.documentElement.classList.contains('cyextv-whispers-fullscreen')).toBe(true);
    f.stop!();
    expect(document.documentElement.className).toBe('');
    expect(whispersHide().enabled(DEFAULTS)).toBe(false);
  });

  it('clicks Twitch’s claim for a finished drop, not too often', () => {
    vi.useFakeTimers();
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    const clicked = vi.fn();
    document.querySelector('[data-a-target="drops-claim-button"]')!.addEventListener('click', clicked);
    const f = claimDrops();
    let now = 0;
    f.start!({ ...ctx(withPage({ claimDrops: true })), now: () => now });
    vi.advanceTimersByTime(5000);
    now = 5000;
    vi.advanceTimersByTime(5000);
    expect(clicked).toHaveBeenCalledTimes(1);
    f.stop!();
  });
});

describe('the shared tick', () => {
  it('runs one interval for every listener and stops with the last', () => {
    vi.useFakeTimers();
    const a = vi.fn();
    const b = vi.fn();
    const offA = onTick(document, a);
    const offB = onTick(document, b);
    vi.advanceTimersByTime(TICK_MS);
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
    offA();
    offB();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('streamer mode', () => {
  it('is on always, never, or while live; the shortcut flips it for the tab', () => {
    streamer.configure({ ...DEFAULTS.streamer, when: 'auto' });
    expect(streamer.active()).toBe(false);
    streamer.setLive(true);
    expect(streamer.reason()).toBe('live');
    expect(streamer.toggle()).toBe(false);
    expect(streamer.active()).toBe(false);
    streamer.toggle();
    expect(streamer.reason()).toBe('manual');
    streamer.configure({ ...DEFAULTS.streamer, when: 'never', shortcut: false });
    expect(streamer.active()).toBe(false);
    streamer.configure({ ...DEFAULTS.streamer, when: 'always', sounds: false });
    expect(streamer.hides('links')).toBe(true);
    expect(streamer.hides('sounds')).toBe(false);
    expect(streamerNote('live')).toContain('live');
    expect(streamerNote(null)).toBe('');
  });

  it('knows you’re live on your own channel from the page', () => {
    document.cookie = 'login=nora';
    document.body.innerHTML = TWITCH_PAGE_FIXTURE;
    expect(liveOnOwnChannel({ site: twitch, doc: document }, '/nora')).toBe(true);
    expect(liveOnOwnChannel({ site: twitch, doc: document }, '/olga')).toBe(false);
    document.querySelector('.live-time')!.remove();
    expect(liveOnOwnChannel({ site: twitch, doc: document }, '/nora')).toBe(false);
    document.cookie = 'login=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('puts its classes on <html> while on, and Alt+Shift+S switches it', () => {
    const settings = { ...DEFAULTS, streamer: { ...DEFAULTS.streamer, when: 'never' as const } };
    const f = streamerMode();
    expect(f.enabled(settings)).toBe(true);
    f.start!(ctx(settings));
    const root = document.documentElement;
    expect(root.classList.contains(streamerClass('modNotes'))).toBe(false);
    const e = new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyS', key: 'S', cancelable: true });
    expect(isShortcut(e)).toBe(true);
    document.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(root.classList.contains(streamerClass('modNotes'))).toBe(true);
    expect(root.classList.contains('cyextv-streamer-avatars')).toBe(true);
    expect(document.getElementById('cyextv-notice')?.textContent).toContain('Streamer mode on');
    f.stop!();
    expect(root.classList.contains(streamerClass('modNotes'))).toBe(false);
    expect(streamerMode().enabled({ ...DEFAULTS, streamer: { ...DEFAULTS.streamer, when: 'never', shortcut: false } })).toBe(false);
  });

  it('hides link cards, avatars, mod notes and whispers with CSS', () => {
    const css = streamerCss({ site: twitch });
    expect(css).toContain('html.cyextv-streamer-links #cyextv-link-card');
    expect(css).toContain('html.cyextv-streamer-mod-notes .cyextv-mod-note');
    expect(css).toContain('html.cyextv-streamer-whispers .whispers-open-threads');
    expect(css).toContain('html.cyextv-streamer-avatars');
  });

  it('hides pictures of people on Kick: the side bar and the user card, not chat or banners', () => {
    const face = 'src="https://files.kick.com/images/user/1/profile_image/a.webp"';
    document.body.innerHTML = `<div id="sidebar-wrapper"><a><img data-want ${face}></a><span data-want data-slot="avatar"></span></div>
      <div id="user-identity"><img src="https://files.kick.com/images/user/1/banner.webp"><div data-want data-cyextv-kc="avatar"><img data-want ${face}></div></div>
      <div id="chatroom-messages"><div data-index="0"><img src="https://files.kick.com/emotes/1/fullsize"></div></div>`;
    const start = `html.${streamerClass('avatars')} `;
    const list = streamerCss({ site: kick }).split('\n').filter((l) => l.startsWith(start)).map((l) => l.slice(start.length, l.indexOf(' {')));
    expect([...document.querySelectorAll(list.join(', '))]).toEqual([...document.querySelectorAll('[data-want]')]);
  });

  it('keeps mention notifications quiet', () => {
    const base = { settings: { ...DEFAULTS.notify, mentions: true, onlyUnfocused: false }, at: 1, own: false, focused: false, now: 100_000, last: -Infinity };
    expect(shouldNotifyMention(base)).toBe(true);
    expect(shouldNotifyMention({ ...base, streamerMode: true })).toBe(false);
  });

  it('shows in the top bar button’s tooltip', () => {
    const host = menuButton(document, 'twitch', () => {});
    const tip = () => host.shadowRoot!.querySelector('.tip')!.textContent;
    expect(tip()).toBe(BUTTON_LABEL);
    streamer.configure({ ...DEFAULTS.streamer, when: 'always' });
    expect(tip()).toContain('Streamer mode on');
    expect(buttonOf(host)!.getAttribute('aria-label')).toContain('Streamer mode on');
  });
});

describe('chat replay', () => {
  it('the adapter reads replay lines: text, name, badge slot, no clock time', () => {
    document.body.innerHTML = TWITCH_REPLAY;
    const lines = twitch.messages(document);
    expect(lines).toHaveLength(2);
    const line = lines[0]!;
    expect(twitch.replay!(line)).toBe(true);
    expect(twitch.body(line)?.textContent).toBe('one KEKW');
    expect(twitch.nameElement(line)?.textContent).toBe('Nora');
    expect(twitch.badgeSlot(line)?.classList.contains('video-chat__message-author')).toBe(true);
    expect(twitch.timeSlot(line)).toBeNull();
    expect(twitch.login(line)).toBe('nora');
    expect(twitch.sender(line)).toBe('100');
  });

  it('takes the channel login from the page script on a /videos page', async () => {
    document.documentElement.dataset.cyextvChannel = '42';
    document.documentElement.dataset.cyextvChannelLogin = 'Nora';
    history.replaceState(null, '', '/videos/123');
    expect(await twitch.channel()).toEqual({ platform: 'twitch', id: '42', login: 'nora' });
    document.documentElement.dataset.cyextvChannelLogin = '<x>';
    expect(await twitch.channel()).toBeNull();
    history.replaceState(null, '', '/');
  });

  it('draws only our looks there: no chat features, and nothing at all when switched off', () => {
    document.body.innerHTML = TWITCH_REPLAY;
    const prepare = vi.fn();
    const feature: Feature = { id: 'spy', enabled: () => true, prepare };
    const fetch = vi.fn(async () => {
      throw new Error('offline');
    });
    const on = new App({ site: twitch, fetch, settings: DEFAULTS, sockets: null, features: [feature] });
    on.process(twitch.messages(document)[0]!);
    expect(prepare).not.toHaveBeenCalled();
    on.stop();
  });

  it('makes a dark name readable in the replay as in live chat, and gives its own colour back on stop', () => {
    document.body.innerHTML = TWITCH_REPLAY;
    const line = twitch.messages(document)[0]!;
    const name = twitch.nameElement(line)!;
    name.style.color = 'rgb(0, 0, 255)';
    const on = new App({ site: twitch, fetch: async () => null, settings: DEFAULTS, sockets: null, features: [readableColors()] });
    (on as unknown as { startFeatures(): void }).startFeatures();
    on.process(line);
    expect(contrast(parseColor(name.style.color)!, [24, 24, 27])).toBeGreaterThanOrEqual(4.5);
    on.stop();
    expect(name.style.color).toBe('rgb(0, 0, 255)');
  });

  it('the page script reads the author and the video’s owner from Twitch’s props', () => {
    const line = document.createElement('div');
    (line as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: {}, return: { memoizedProps: { comment: { commenter: { id: '77', login: 'nora' } } } } };
    expect(twitchReplaySender(line)).toBe('77');
    const list = document.createElement('div');
    (list as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: { video: { owner: { id: '42', login: 'Nora' } } } };
    expect(twitchReplayChannel(list)).toEqual({ id: '42', login: 'nora' });
  });

  it('reads them from the props twitch.tv has today (messageContext, and channelID with channelLogin far up)', () => {
    const props = twitchReplayProps();
    const line = document.createElement('div');
    const list = document.createElement('div');
    (line as unknown as Record<string, unknown>)['__reactFiber$t'] = props.line;
    (list as unknown as Record<string, unknown>)['__reactFiber$t'] = props.list;
    expect(twitchReplaySender(line)).toBe('1000001');
    // The nearer component with channelID alone is passed over for the one that also has the login.
    expect(twitchReplayChannel(list)).toEqual({ id: '2000002', login: 'nora_channel' });
  });

  it('takes the commenter ID alone when the author is missing, and checks every value', () => {
    const at = (props: Record<string, unknown>) => {
      const el = document.createElement('div');
      (el as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: props, return: null };
      return el;
    };
    expect(twitchReplaySender(at({ messageContext: { comment: { commenter: '55' } } }))).toBe('55');
    expect(twitchReplaySender(at({ messageContext: { author: { id: '12a' }, comment: { commenter: '<b>' } } }))).toBeNull();
    expect(twitchReplaySender(at({ comment: { commenter: '66' } }))).toBe('66');
    expect(twitchReplayChannel(at({ channelID: '42', channelLogin: 'bad login' }))).toBeNull();
    expect(twitchReplayChannel(at({ channelID: '4x2', channelLogin: 'nora' }))).toBeNull();
    expect(twitchReplayChannel(at({ channelID: '42', channelLogin: 'a'.repeat(26) }))).toBeNull();
  });

  it('finds the author, name, badge slot and words in a replay line as twitch.tv draws it', () => {
    document.body.innerHTML = TWITCH_REPLAY_LIVE;
    const [line] = twitch.messages(document);
    expect(line).toBeDefined();
    expect(twitch.replay?.(line!)).toBe(true);
    expect(twitch.body(line!)?.textContent).toBe('hello KEKW');
    expect(twitch.nameElement(line!)?.textContent).toBe('Nora_9');
    expect(twitch.badgeSlot(line!)?.classList.contains('video-chat__message-author')).toBe(true);
    expect(twitch.login(line!)).toBe('nora_9');
    expect(line!.querySelector(twitch.hide.replayTimes![0]!)?.textContent).toBe('59:51');
  });

  it('finds the lines, name, badge slot and words of the chat over a clip', () => {
    document.body.innerHTML = TWITCH_CLIP_CHAT;
    const list = document.querySelector('[aria-hidden]')!;
    const lines = twitch.messages(document);
    expect(lines).toEqual([...list.children]);
    // As they come in, one by one or with their list.
    expect(twitch.messages(lines[1]!)).toEqual([lines[1]]);
    expect(twitch.messages(list)).toEqual(lines);
    const line = lines[0]!;
    expect(twitch.replay!(line)).toBe(true);
    expect(twitch.body(line)?.textContent).toBe('hello KEKW ');
    expect(twitch.login(line)).toBe('nora_9');
    expect(twitch.nameElement(line)?.textContent).toBe('Nora_9');
    expect(twitch.badgeSlot(line)).toBe(twitch.nameElement(line));
    expect(twitch.timeSlot(line)).toBeNull();
    document.body.innerHTML = `<div aria-hidden="true">${TWITCH_CHAT}</div>`;
    expect(twitch.messages(document).map((m) => twitch.replay!(m))).toEqual([false, false]);
  });

  it('gives an emote over a clip its full height: Twitch cuts the words off at the lines’ edge there', () => {
    document.head.innerHTML = `<style>${STYLES}</style>`;
    document.body.innerHTML = TWITCH_CLIP_CHAT + TWITCH_CHAT;
    const margin = (line: Element) => {
      const emote = document.createElement('span');
      emote.className = 'cyextv-emote';
      twitch.body(line)!.append(emote);
      return getComputedStyle(emote).marginTop;
    };
    expect(margin(document.querySelector('[aria-hidden] > div')!)).toBe('0px');
    expect(margin(document.querySelector('.chat-line__message')!)).toBe('-0.3em');
    // No more weight than the plain margin, so that a wide emote that spins has its room there too, counted from the line's edge.
    expect(STYLES).toContain(':where([aria-hidden="true"] > div > span > span) .cyextv-emote { --cyextv-edge: 0px; ');
    expect(STYLES).not.toContain('margin-block: calc(-0.3em');
  });

  it('knows a clip’s page, where nothing is live', () => {
    const at = (path: string) => twitch.replayPage!({ location: { pathname: path } } as unknown as Document);
    expect(['/videos/123', '/nora/clip/Abc-1', '/clip/Abc'].map(at)).toEqual([true, true, true]);
    expect(['/nora', '/nora/clips', '/videos', '/clip', '/popout/nora/chat'].map(at)).toEqual([false, false, false, false, false]);
  });

  it('the page script reads a clip line’s author, and the clip’s channel from the line', () => {
    const line = document.createElement('div');
    const props = [{ message: { id: 'x', comment: { channelId: '42', commenter: '77' }, author: { id: '77', name: 'nora_9' } } }, {}, { clip: { video: { id: '5' }, broadcaster: { id: '42', login: 'olga' } } }];
    (line as unknown as Record<string, unknown>)['__reactFiber$t'] = props.reduceRight<unknown>((up, memoizedProps) => ({ memoizedProps, return: up }), null);
    expect(twitchReplaySender(line)).toBe('77');
    expect(twitchReplayChannel(line)).toEqual({ id: '42', login: 'olga' });
  });

  it('the page script reads the player’s numbers through its getters, and nothing else', () => {
    const video = document.createElement('video');
    const player = { getLiveLatency: () => 1.234, getBufferDuration: () => 2, getQuality: () => ({ width: 1920, height: 1080, framerate: 60, bitrate: 6e6 }), getDroppedFrames: () => { throw new Error('x'); } };
    (video as unknown as Record<string, unknown>)['__reactFiber$t'] = { memoizedProps: {}, return: { memoizedProps: { mediaPlayerInstance: player } } };
    const s = twitchPlayerStats(video)!;
    expect(s).toMatchObject({ latency: 1.234, buffer: 2, fps: 60, bitrate: 6e6, width: 1920, height: 1080 });
    expect(statsText(s)).toBe('latency:1.23;buffer:2;fps:60;bitrate:6000000;width:1920;height:1080');
    expect(parseStats(statsText(s))?.latency).toBe(1.23);
  });
});

describe('compatibility', () => {
  it('reads known extensions only', () => {
    expect(parseOthers('7tv,evil,ffz,7tv')).toEqual(['7tv', 'ffz']);
    expect(parseOthers(undefined)).toEqual([]);
  });

  it('lists what is left to each, and nothing with Draw anyway', () => {
    expect(leftTo('7tv', DEFAULTS)).toEqual(expect.arrayContaining(['7TV emotes', '7TV badges and paints', 'Emote menu', 'Video stats']));
    expect(leftTo('ffz', DEFAULTS)).not.toContain('Video stats');
    expect(leftTo('7tv', { ...DEFAULTS, overrideOthers: true })).toEqual([]);
    expect(compatSummary(null, DEFAULTS)).toContain('Open this on Twitch or Kick');
    expect(compatSummary([], DEFAULTS)).toContain('No other');
    expect(compatSummary(['bttv'], DEFAULTS)).toContain('BetterTTV found');
  });

  it('names every feature that steps aside for another extension, as the features say', () => {
    const features = FEATURES.map((f) => f()).filter((f) => f.providedBy?.length);
    const listed = Object.fromEntries(LEFT_TO.map((l) => [l.id, [...l.by].sort()]));
    expect(Object.fromEntries(features.map((f) => [f.id, [...f.providedBy!].sort()]))).toEqual(listed);
  });
});
