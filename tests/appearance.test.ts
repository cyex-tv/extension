// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { App } from '../src/content/app';
import { compact, merge } from '../src/settings';
import { twitchChatCss } from '../src/sites/twitch-appearance';
import { twitch } from '../src/sites/twitch';
import { kick } from '../src/sites/kick';

it.each([twitch, kick])('scopes Sharp to Twitch even before channel detection on $platform', (site) => {
  const settings = merge({ corners: 'sharp' });
  const app = new App({ site, settings, features: [], fetch: async () => null, sockets: null });
  const fixture = document.createElement('div');
  fixture.innerHTML = `<nav><input type="search"><div class="outer"><div><div><div><div class="inner"><button data-a-target="follow-button"><div><span>Follow</span></div></button></div></div></div></div></div></nav>
    <div class="analytics-highlights-no-data-card"></div><span class="tw-pill"></span><div class="vertical-selector__wrapper"></div>
    <figure class="tw-avatar"><img></figure><a data-a-target="preview-card-image-link"><img></a>
    <div role="dialog"></div><div class="chat-input__textarea"></div>
    <button role="switch"></button><input type="range"><span class="status"></span>`;
  document.body.append(fixture);
  const radius = (selector: string) => getComputedStyle(fixture.querySelector(selector)!).borderRadius;
  try {
    app.start();
    for (const selector of ['.inner', '.outer', '.analytics-highlights-no-data-card', '.tw-pill', '.vertical-selector__wrapper', 'nav input', 'nav button', 'nav button div', 'nav button span', 'figure', 'figure img', 'a img', '[role=dialog]', '.chat-input__textarea']) {
      expect(radius(selector) === '3px', selector).toBe(site === twitch);
    }
    for (const selector of ['[role=switch]', '[type=range]', '.status']) expect(radius(selector)).not.toBe('3px');
    app.updateAppearance({ ...settings, corners: 'rounded' });
    expect(radius('nav button')).not.toBe('3px');
    app.updateAppearance(settings);
    expect(radius('nav button') === '3px').toBe(site === twitch);
  } finally {
    app.stop();
    fixture.remove();
  }
  expect(document.documentElement.dataset.cyextvCorners).toBeUndefined();
});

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
