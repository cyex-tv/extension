// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { satorinoBadges, SATORINO_URL } from '../src/cosmetics/extra-badges';
import { SevenPresence } from '../src/live/presence';
import { seventvHandlers } from '../src/live/sources';
import { SeventvCosmetics } from '../src/cosmetics/seventv';
import { merge, compact } from '../src/settings';
import { active } from '../src/providers/seventv';
import { useSevenMirror, sevenImage } from '../src/providers/cdn';
import { twitchLayoutCss } from '../src/sites/twitch-appearance';
import { needsFor } from '../src/permissions';
import { twitchViewerId } from '../src/main/react';

it('recognizes the viewer independently of a message sender or channel ID', () => {
  const el = document.createElement('div');
  const props = { channelID: '12', message: { user: { userID: '1' } }, currentUserID: '' };
  Object.assign(el, { __reactFiber$mock: { memoizedProps: props } });
  expect(twitchViewerId(el)).toBeNull();
  props.currentUserID = '345';
  expect(twitchViewerId(el)).toBe('345');
});

it('drops a pending join after leaving the channel', async () => {
  const fetch = vi.fn(async () => ({ id: '123', username: 'Tester', user: { id: '1234567890' } }));
  const p = new SevenPresence(document, '987', fetch, () => 'tester', () => 100);
  document.documentElement.dataset.cyextvViewer = '123';
  p.hello('s1');
  p.stop();
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(1);
});

afterEach(() => {
  useSevenMirror(false);
  vi.restoreAllMocks();
});

it('keeps provider changes opt-in and round trips the preferences', () => {
  const defaults = merge({});
  expect([defaults.sevenMirror, defaults.sevenPresence, defaults.badgeSets.satorino]).toEqual([false, false, false]);
  const s = merge({ sevenMirror: true, sevenPresence: true, badgeSets: { satorino: true } });
  expect(merge(compact(s))).toEqual(s);
  expect(needsFor('badgeSets.satorino', s).origins).toEqual(['https://satorino.satos.cc/*']);
});

it('loads equipped Satorino badges in order and ignores duplicates and foreign artwork', async () => {
  const art = (name: string, url = 'https://satorino.satos.cc/badges/founder.webp') =>
    ({ name, image1x: url, image2x: url, image3x: url });
  const fetch = vi.fn(async () => ({
    version: 2, badges: { a: art('A'), b: art('B'), bad: art('C', 'https://example.org/1.webp') },
    users: { '123': ['b', 'b', 'bad', 'missing', 'a'], abc: ['a'] },
  }));
  const badges = await satorinoBadges(fetch);
  expect(fetch).toHaveBeenCalledWith(SATORINO_URL);
  expect(badges.size).toBe(1);
  expect(badges.get('123')?.map(b => b.title)).toEqual(['B', 'A']);
  await expect(satorinoBadges(async () => ({ version: 3 }))).rejects.toThrow();
});

it('routes 7TV animated and static assets to the mirror only on request', () => {
  const host = { url: '//cdn.7tv.app/emote/1', files: ['1x.webp','1x_static.webp'].map(name =>
    ({ name, format: 'WEBP', width: 28, height: 28 })) };
  const emote = () => active({ id: '1', name: 'Test', data: { animated: true, host } });
  expect(emote()?.images[0]?.url).toBe('https://cdn.7tv.app/emote/1/1x.webp');
  useSevenMirror(true);
  expect(emote()?.images[0]?.url).toBe('https://cdn.lilb.dev/emote/1/1x.webp');
  expect(emote()?.stills?.[0]?.url).toBe('https://cdn.lilb.dev/emote/1/1x_static.webp');
  expect(sevenImage('https://cdn.7tv.app.example/a')).toBe('https://cdn.7tv.app.example/a');
});

it('uses the session after subscriptions and shares active presence only for confirmed local chat', async () => {
  const fetch = vi.fn(async (_url: string, _init?: unknown) => ({ id: '123', username: 'Tester', user: { id: '1234567890' } }));
  let now = 1000;
  const listen = vi.spyOn(document, 'addEventListener');
  const presence = new SevenPresence(document, '987', fetch, () => 'tester', () => now);
  const click = listen.mock.calls.find(([type]) => type === 'click')![1] as EventListener;
  const target = document.createElement('button');
  target.dataset.aTarget = 'chat-send-button';
  const send = vi.fn();
  const handlers = seventvHandlers({ platform: 'twitch', channelId: '987', cosmetics: new SeventvCosmetics('twitch'),
    session: id => { expect(send).toHaveBeenCalledTimes(2); presence.hello(id); } }, vi.fn(), vi.fn());
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
  try {
    handlers.frame({ op: 1, d: { session_id: 'test-session' } }, send);
    expect(fetch).not.toHaveBeenCalled();
    document.documentElement.dataset.cyextvViewer = '123';
    presence.refresh();
    await flush();
    const endpoint = 'https://7tv.io/v3/users/1234567890/presences';
    const data = { platform: 'TWITCH', id: '987' };
    expect(fetch).toHaveBeenLastCalledWith(endpoint, { method: 'POST', body: { kind: 1, passive: true, session_id: 'test-session', data } });
    presence.refresh();
    presence.message('tester', '123', now);
    click({ isTrusted: true, target } as unknown as Event);
    presence.message('tester', '123', 0);
    presence.message('another', '456', now);
    expect(fetch).toHaveBeenCalledTimes(2);
    presence.message('tester', '123', now);
    await flush();
    expect(fetch).toHaveBeenLastCalledWith(endpoint, { method: 'POST', body: { kind: 1, data } });
    now += 500;
    click({ isTrusted: true, target } as unknown as Event);
    presence.message('tester', '123', now);
    expect(fetch).toHaveBeenCalledTimes(4);
    presence.hello('reconnected');
    await flush();
    expect(fetch).toHaveBeenCalledTimes(6);
  } finally { presence.stop(); }
  expect(document.documentElement.dataset.cyextvViewer).toBeUndefined();
});

it('overrides Twitch brand tokens independently of corners and rejects CSS injection', () => {
  const s = merge({ twitchAccent: true, twitchColor: '#efab12' });
  const css = twitchLayoutCss(s);
  expect(css).toContain('--color-twitch-purple-9: #efab12');
  expect(css).toContain('--color-background-button-primary-default: #efab12');
  expect(css).toContain('--color-text-button-primary: #000');
  expect(css).not.toContain('border-radius:');
  expect(twitchLayoutCss({ ...s, twitchColor: '#fff;}body{}' })).toBe('');
});
