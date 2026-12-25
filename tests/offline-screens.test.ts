// @vitest-environment jsdom
// Offline screens: the lookup's answer, the file choice, and the layer over Twitch's offline
// picture, against the player's markup as twitch.tv drew it on 2026/12/23.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetcher } from '../src/background/fetcher';
import { type OfflineScreen, parseScreen, pickFile } from '../src/features/page/offline-media';
import { LOAD_MS, OFFLINE_BUTTON_ID, OFFLINE_ID, SETTLE_MS, offlineScreens } from '../src/features/page/offline';
import { TICK_MS } from '../src/features/page/ui';
import type { Feature, FeatureContext } from '../src/features/types';
import { twitchOffline } from '../src/main/react';
import { pageOf } from '../src/options/schema';
import { DEFAULTS, type OfflineScreens, merge } from '../src/settings';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const M = 'https://media.cyex.tv/offline-screens/abc';
const FILES = [2160, 1080, 720].map((height) => ({ height, url: `${M}/${height}.mp4`, bytes: 1 }));
const raw = (over: object = {}) => ({ screen: { id: 's1', animated: true, width: 3840, height: 2160, duration_ms: 4000, flashing: false, poster_url: `${M}/poster.webp`, files: FILES, ...over } });

describe('the lookup’s answer', () => {
  it('reads a screen, and nothing from a missing or odd one', () => {
    expect(parseScreen(raw())).toMatchObject({ id: 's1', animated: true, flashing: false, files: [{ height: 720 }, { height: 1080 }, { height: 2160 }] });
    for (const bad of [null, undefined, {}, { screen: null }, 'x', raw({ width: 0 }), raw({ id: 4 }), raw({ files: 'x', poster_url: null })]) expect(parseScreen(bad)).toBeNull();
  });

  it('only takes files from the media host', () => {
    const s = parseScreen(raw({ poster_url: 'https://evil.example/p.webp', files: [{ height: 720, url: 'http://media.cyex.tv/a.mp4' }, { height: 1080, url: 'https://media.cyex.tv.evil.example/a.mp4' }, FILES[1]] }));
    expect(s).toMatchObject({ poster: null, files: [{ height: 1080 }] });
  });

  it('treats an unclear flashing flag as flashing, and no files as still', () => {
    expect(parseScreen(raw({ flashing: undefined }))?.flashing).toBe(true);
    expect(parseScreen(raw({ files: [] }))?.animated).toBe(false);
  });
});

describe('the file', () => {
  const screen = parseScreen(raw()) as OfflineScreen;
  const pick = async (width: number, height: number, dpr = 1, smooth = true, s = screen) => (await pickFile(s, { width, height }, dpr, async () => smooth))?.height;

  it('is the smallest that covers the player, 1080 at most', async () => {
    expect(await pick(533, 300)).toBe(720);
    expect(await pick(1340, 754)).toBe(1080);
    expect(await pick(1920, 1080)).toBe(1080);
    expect(await pick(2200, 1238)).toBe(1080);
  });

  it('is 4K only on a player that large that plays it smoothly', async () => {
    expect(await pick(2560, 1440)).toBe(2160);
    expect(await pick(1340, 754, 2)).toBe(2160);
    expect(await pick(2560, 1440, 1, false)).toBe(1080);
    expect(await pick(2560, 1440, 1, true, { ...screen, files: screen.files.filter((f) => f.height < 2160) })).toBe(1080);
  });

  it('goes by the picture, not its bars', async () => {
    expect(await pick(2560, 1000, 1, true, { ...screen, width: 1080, height: 1920 })).toBe(1080);
  });
});

describe('the channel of a picture', () => {
  type F = { memoizedProps: object; return: F | null };
  const el = (props: object[]) => {
    const e = document.createElement('div');
    (e as unknown as Record<string, unknown>)['__reactFiber$x'] = props.reduceRight<F | null>((up, p) => ({ memoizedProps: p, return: up }), null);
    return e;
  };
  const chat = (login: string, id = '27') => el([{ channelID: id }, { channelID: id, channelLogin: login }]);
  const player = (content: object) => el([{ className: 'x' }, { content: { $$typeof: 1, type: 'div' } }, { content }]);

  it('needs the player and the chat to agree', () => {
    expect(twitchOffline(player({ type: 'live', channelLogin: 'Nora' }), chat('nora'))).toBe('nora:27');
    expect(twitchOffline(player({ type: 'live', channelLogin: 'olga' }), chat('nora'))).toBeNull();
    expect(twitchOffline(player({ type: 'vod', vodID: '1' }), chat('nora'))).toBeNull();
    expect(twitchOffline(player({ type: 'live', channelLogin: 'nora' }), el([]))).toBeNull();
  });
});

describe('on the page', () => {
  let running: Feature | null = null;
  let plays: string[] = [];
  let hidden = false;
  let reduced = false;
  const page = (login = 'nora') => {
    history.replaceState(null, '', `/${login}`);
    document.body.innerHTML =
      '<div class="video-player" data-a-target="video-player"><div data-a-target="video-ref"><video></video><div class="video-player__default-player"><div class="video-player__overlay">' +
      `<div style="background-color: rgb(25, 23, 28); background-image: url(&quot;https://static-cdn.jtvnw.net/jtv_user_pictures/x-channel_offline_image-1920x1080.png&quot;)" data-cyextv-offline="${login}:27"></div>` +
      '<div class="click-handler"></div></div></div></div></div>';
  };
  const picture = () => document.querySelector<HTMLElement>('.video-player__overlay > div')!;
  const host = () => document.getElementById(OFFLINE_ID);
  const shown = () => !!host()?.hasAttribute('data-on');
  const clip = () => host()?.shadowRoot?.querySelector('video') ?? null;
  const poster = () => host()?.shadowRoot?.querySelector('img') ?? null;
  const button = () => document.getElementById(OFFLINE_BUTTON_ID)?.shadowRoot?.querySelector('button') ?? null;
  const fetch = vi.fn();
  const start = async (mode: OfflineScreens = 'animated', site = twitch) => {
    running = offlineScreens();
    running.start!({ doc: document, site, settings: { ...DEFAULTS, page: { ...DEFAULTS.page, offlineScreens: mode } }, index: null as never, now: Date.now, channel: () => null, others: () => [], local: null, fetch } as FeatureContext);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
  };
  const frame = () => {
    const v = clip()!;
    v.currentTime = 0.1;
    v.dispatchEvent(new Event('timeupdate'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    plays = [];
    hidden = reduced = false;
    fetch.mockReset().mockResolvedValue(raw());
    const paused = new WeakMap<object, boolean>();
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) { return paused.get(this) ?? true; });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) { paused.set(this, false); plays.push('play'); });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { paused.set(this, true); plays.push('pause'); });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} })) as never;
    page();
  });
  afterEach(() => {
    running?.stop?.();
    running = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    history.replaceState(null, '', '/');
  });

  it('asks once and shows the clip only once it has a frame, silent and out of the way', async () => {
    await start();
    expect(fetch.mock.calls).toEqual([['https://api.cyex.tv/v1/offline-screens/twitch/27']]);
    expect(clip()).toMatchObject({ muted: true, loop: true, playsInline: true });
    expect(shown()).toBe(false);
    frame();
    expect(shown()).toBe(true);
    expect(host()!.parentElement).toBe(picture());
    expect(document.querySelectorAll('.video-player video')).toHaveLength(1);
    expect(host()!.shadowRoot!.querySelector('style')!.textContent).toContain('pointer-events: none');
    expect(button()).toBeNull();
    await vi.advanceTimersByTimeAsync(TICK_MS * 5);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([['no screen', async () => ({ screen: null })], ['404', async () => null], ['an error', async () => { throw new Error('offline (0)'); }]])('%s means nothing, once and quietly', async (_n, answer) => {
    const noise = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    fetch.mockImplementation(answer);
    await start();
    await vi.advanceTimersByTimeAsync(TICK_MS * 60);
    expect(host()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    for (const n of noise) expect(n).not.toHaveBeenCalled();
  });

  it('never asks without a picture, with a source, with another channel’s tag or on Kick', async () => {
    const cases: (() => void)[] = [
      () => picture().remove(),
      () => document.querySelector('.video-player video')!.setAttribute('src', 'blob:x'),
      () => Object.defineProperty(document.querySelector('.video-player video')!, 'srcObject', { value: {} }),
      () => picture().removeAttribute('data-cyextv-offline'),
      () => picture().setAttribute('data-cyextv-offline', 'olga:28'),
      () => document.querySelector('.video-player video')!.remove(),
      () => document.body.insertAdjacentHTML('beforeend', '<div class="channel-info-content"><span class="live-time">1:00</span></div>'),
    ];
    for (const change of cases) {
      page();
      change();
      await start();
      await vi.advanceTimersByTimeAsync(TICK_MS * 2);
      running!.stop!();
    }
    page();
    await start('animated', kick);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips a picture that is only there for a moment (a past video follows)', async () => {
    const p = picture();
    setTimeout(() => p.remove(), SETTLE_MS / 2);
    await start();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('goes at once when Twitch’s video starts', async () => {
    await start();
    frame();
    const v = document.querySelector('.video-player video')!;
    v.setAttribute('src', 'blob:x');
    v.dispatchEvent(new Event('loadstart'));
    expect(host()).toBeNull();
  });

  it('goes at once when the page moves to another channel, and looks that one up', async () => {
    await start();
    frame();
    history.pushState(null, '', '/olga');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(host()).toBeNull();
    picture().setAttribute('data-cyextv-offline', 'olga:28');
    await vi.advanceTimersByTimeAsync(TICK_MS + SETTLE_MS);
    expect(fetch).toHaveBeenLastCalledWith('https://api.cyex.tv/v1/offline-screens/twitch/28');
    expect(clip()).not.toBeNull();
  });

  it('drops an answer that comes after the page moved on', async () => {
    let answer: (v: unknown) => void = () => {};
    fetch.mockReturnValueOnce(new Promise((r) => (answer = r)));
    await start();
    picture().remove();
    await vi.advanceTimersByTimeAsync(0);
    answer(raw());
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(host()).toBeNull();
  });

  it.each(['error', 'slow'])('leaves Twitch’s picture when the file fails (%s), without another try', async (how) => {
    await start();
    if (how === 'error') clip()!.dispatchEvent(new Event('error'));
    else await vi.advanceTimersByTimeAsync(LOAD_MS);
    expect(host()).toBeNull();
    await vi.advanceTimersByTimeAsync(TICK_MS * 30);
    expect(host()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('pauses while the tab is hidden', async () => {
    await start();
    frame();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clip()!.paused).toBe(true);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clip()!.paused).toBe(false);
  });

  it.each([['reduced motion', true, {}], ['flashing', false, { flashing: true }]])('%s: the poster, and a button that plays and pauses', async (_n, motion, over) => {
    reduced = motion;
    fetch.mockResolvedValue(raw(over));
    await start();
    expect(clip()).toBeNull();
    expect(poster()!.src).toBe(`${M}/poster.webp`);
    expect(shown()).toBe(false);
    poster()!.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toBe(true);
    expect(button()!.getAttribute('aria-label')).toMatch(/^Play offline screen/);
    const outside = vi.fn();
    picture().parentElement!.addEventListener('click', outside);
    button()!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(outside).not.toHaveBeenCalled();
    expect(clip()!.paused).toBe(false);
    expect(clip()!.hasAttribute('data-on')).toBe(false);
    frame();
    expect(clip()!.hasAttribute('data-on')).toBe(true);
    expect(button()!.getAttribute('aria-label')).toBe('Pause offline screen');
    button()!.click();
    expect(clip()!.paused).toBe(true);
    picture().remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(button()).toBeNull();
  });

  it('data saver and Still: the poster only', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    await start();
    expect([!!poster(), !!clip(), !!button()]).toEqual([true, false, false]);
    running!.stop!();
    delete (navigator as { connection?: unknown }).connection;
    fetch.mockResolvedValue(raw({ flashing: true }));
    await start('still');
    poster()!.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(0);
    expect([!!poster(), !!clip(), !!button()]).toEqual([true, false, false]);
  });

  it('falls back to 1080 when 4K drops frames, without a gap', async () => {
    let q = { totalVideoFrames: 0, droppedVideoFrames: 0 };
    Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', { value: () => q, configurable: true });
    Object.defineProperty(navigator, 'mediaCapabilities', { value: { decodingInfo: async () => ({ supported: true, smooth: true }) }, configurable: true });
    picture().getBoundingClientRect = () => ({ width: 2560, height: 1440 }) as DOMRect;
    await start();
    expect(clip()!.src).toBe(`${M}/2160.mp4`);
    frame();
    q = { totalVideoFrames: 90, droppedVideoFrames: 30 };
    await vi.advanceTimersByTimeAsync(3000);
    const [big, small] = [...host()!.shadowRoot!.querySelectorAll('video')];
    expect(small!.src).toBe(`${M}/1080.mp4`);
    expect(big!.isConnected).toBe(true);
    small!.currentTime = 0.1;
    small!.dispatchEvent(new Event('timeupdate'));
    expect(big!.isConnected).toBe(false);
    expect(shown()).toBe(true);
    delete (HTMLVideoElement.prototype as { getVideoPlaybackQuality?: unknown }).getVideoPlaybackQuality;
    delete (navigator as { mediaCapabilities?: unknown }).mediaCapabilities;
  });
});

describe('setting and requests', () => {
  it('is Animated unless changed, and sits with the player’s settings', () => {
    expect(merge({ page: { offlineScreens: 'loud' } }).page.offlineScreens).toBe('animated');
    expect(merge({ page: { offlineScreens: 'still' } }).page.offlineScreens).toBe('still');
    expect(pageOf('page.offlineScreens')).toBe('twitch/player');
    expect(offlineScreens().enabled({ ...DEFAULTS, page: { ...DEFAULTS.page, offlineScreens: 'off' } })).toBe(false);
  });

  it('remembers a 404 for a while and sends no credentials', async () => {
    let now = 0;
    const net = vi.fn(async () => new Response('', { status: 404 }));
    const get = createFetcher(net as never, () => now);
    const url = 'https://api.cyex.tv/v1/offline-screens/twitch/27';
    expect(await get({ url })).toEqual({ ok: true, data: null });
    await get({ url });
    expect(net).toHaveBeenCalledTimes(1);
    expect(net.mock.calls[0]).toMatchObject([url, { credentials: 'omit' }]);
    now = 31_000;
    await get({ url });
    expect(net).toHaveBeenCalledTimes(2);
  });
});
