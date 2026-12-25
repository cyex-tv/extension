// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { App } from '../src/content/app';
import { compact, merge } from '../src/settings';
import { contrast, parseColor } from '../src/features/looks/readable';
import { accentOn } from '../src/sites/accent';
import { twitchChatCss, twitchLayoutCss } from '../src/sites/twitch-appearance';
import { twitch, TWITCH_HIDE_SELECTORS } from '../src/sites/twitch';
import { kick } from '../src/sites/kick';

it.each([twitch, kick])('scopes Sharp to Twitch even before channel detection on $platform', (site) => {
  const settings = merge({ corners: 'sharp' });
  const app = new App({ site, settings, features: [], fetch: async () => null, sockets: null });
  const fixture = document.createElement('div');
  fixture.innerHTML = `<nav class="channel-info-content"><input type="search"><div class="outer"><div><div><div><div class="inner"><button data-a-target="follow-button"><div><span>Follow</span></div></button></div></div></div></div></div></nav>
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

it('keeps any accent readable: as text, under black or white, and under the white text Twitch puts on it', () => {
  const value = (css: string, name: string, theme: 'dark' | 'light') => {
    const all = [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{3,6})`, 'g'))].map((m) => m[1]!);
    expect(all).toHaveLength(2);
    return parseColor(all[theme === 'dark' ? 0 : 1]!)!;
  };
  for (const twitchColor of ['#ffe08a', '#12081f', '#ffffff', '#000000', '#abcdef', '#9147ff']) {
    const css = twitchLayoutCss(merge({ twitchAccent: true, twitchColor }));
    for (const [theme, page] of [['dark', [24, 24, 27]], ['light', [239, 239, 241]]] as const) {
      const fill = value(css, 'color-background-button-primary-default', theme);
      expect(contrast(fill, [...page])).toBeGreaterThanOrEqual(2);
      expect(contrast(fill, value(css, 'color-text-button-primary', theme))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(value(css, 'color-background-accent', theme), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(value(css, 'cyextv-link', theme), [...page])).toBeGreaterThanOrEqual(4.5);
    }
  }
  // A colour that already works stays as picked.
  expect(accentOn('#FFE08A', [24, 24, 27])).toMatchObject({ fill: '#FFE08A', text: '#FFE08A', ink: '#000' });
});

it('leaves native chat alone by default and round trips custom settings', () => {
  expect(twitchChatCss(merge({}))).toBe('');
  const s = merge({ corners: 'sharp', twitchAccent: true, twitchColor: '#abcdef', twitchCorners: true });
  expect(merge(compact(s))).toEqual(s);
  expect(twitchChatCss(s)).toContain('border-radius: 3px');
  expect(twitchChatCss(s)).toContain(' color: var(--color-text-button-primary, #000)');
  expect(twitchChatCss({ ...s, twitchColor: '#131313' })).toContain(' color: var(--color-text-button-primary, #fff)');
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

it('squares Streaming Together and stories in Sharp, and hides both pictures with Avatars off', () => {
  const nav = document.createElement('div');
  nav.id = 'side-nav';
  // As Twitch draws them (2026/12/24): two pictures in one wrapper, and rings around the story pictures.
  nav.innerHTML = `<div class="storiesLeftNavSection--TTJzc"><button><div class="row"><div class="ring"></div><div class="tw-avatar"><img class="tw-image-avatar"></div></div></button></div>
    <a class="side-nav-card__link" href="/nora"><div class="pictures"><div><div class="tw-avatar"><img></div><div class="primary-with-small-avatar__mini-avatar"><div class="primary-with-small-avatar__mini-outer-border"><div class="primary-with-small-avatar__mini-inner-border"></div></div></div></div></div><div class="words"><p>nora +1</p></div></a>
    <a class="side-nav-card__link" href="/lumen_fox"><div class="hype-train"><div><div class="tw-avatar"><img></div></div></div><div class="words"><p>lumen_fox</p></div></a>
    <a class="side-nav-card" href="/quietoak"><div class="collapsed"><div class="tw-avatar"><img></div></div></a>`;
  const style = document.createElement('style');
  style.textContent = `.ring { border-radius: 1.9rem; } ${twitchLayoutCss(merge({ corners: 'sharp' }))}`;
  document.body.append(nav, style);
  try {
    for (const part of ['.ring', '.primary-with-small-avatar__mini-avatar', '.primary-with-small-avatar__mini-outer-border', '.primary-with-small-avatar__mini-inner-border']) {
      expect(getComputedStyle(nav.querySelector(part)!).borderRadius, part).toBe('3px');
    }
    const hide = TWITCH_HIDE_SELECTORS.sidebarAvatars!.join(',');
    const hidden = [...nav.querySelectorAll(hide)].map((e) => e.className);
    // Every card's picture with its gap: with guests, on a Hype Train, and in the collapsed bar. Never the words.
    expect(hidden).toEqual(expect.arrayContaining(['pictures', 'hype-train', 'collapsed']));
    expect(hidden).not.toContain('words');
    expect([...nav.querySelectorAll('a img')].filter((i) => !i.closest(hide))).toEqual([]);
  } finally {
    nav.remove();
    style.remove();
  }
});
