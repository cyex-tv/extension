// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { App } from '../src/content/app';
import { compact, merge } from '../src/settings';
import { twitchChatCss } from '../src/sites/twitch-appearance';
import { twitch } from '../src/sites/twitch';

it('leaves native chat alone by default and round trips custom settings', () => {
  expect(twitchChatCss(merge({}))).toBe('');
  const s = merge({ corners: 'sharp', twitchAccent: true, twitchColor: '#abcdef', twitchCorners: true });
  expect(merge(compact(s))).toEqual(s);
  expect(twitchChatCss(s)).toContain('border-radius: 3px');
  expect(twitchChatCss(s)).toContain(' color: #000');
  expect(twitchChatCss({ ...s, twitchColor: '#131313' })).toContain(' color: #fff');
  expect(twitchChatCss(s)).toContain(':not(:disabled)');
  expect(twitchChatCss(s)).toContain('forced-colors: none');
  const bad = '#123456;}body{display:none';
  expect(merge({ twitchColor: bad }).twitchColor).toBe('#9147ff');
  expect(twitchChatCss({ ...s, twitchColor: bad })).not.toContain('body');
});

it('restores native styles on toggle, disabled channels and teardown without a new app', async () => {
  let ch = { platform: 'twitch' as const, id: '1', login: 'one' };
  const settings = merge({ disabledChannels: ['twitch:two'] });
  const app = new App({ site: { ...twitch, channel: async () => ch }, settings, fetch: async () => null, sockets: null });
  const styled = () => [...document.querySelectorAll('style')].some(s => s.textContent?.includes('chat-send-button'));
  await app.syncChannel();
  expect(styled()).toBe(false);
  expect(app.updateAppearance({ ...settings, twitchAccent: true })).toBe(true);
  expect(styled()).toBe(true);
  expect(app.updateAppearance(settings)).toBe(true);
  expect(styled()).toBe(false);
  expect(app.updateAppearance({ ...settings, theme: 'dark' })).toBe(false);
  app.updateAppearance({ ...settings, twitchCorners: true });
  ch = { ...ch, id: '2', login: 'two' };
  await app.syncChannel();
  expect(styled()).toBe(false);
  ch = { ...ch, id: '3', login: 'three' };
  await app.syncChannel();
  expect(styled()).toBe(true);
  app.stop();
  expect(styled()).toBe(false);
});
