// @vitest-environment jsdom
// The card a click on a badge opens, and a channel's own FFZ mod and VIP badges.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/content/app';
import { ffzRoomBadges, roomBadgeCss } from '../src/cosmetics/ffz-room';
import { badgeCard } from '../src/features/composer/badge-card';
import { badgeHover } from '../src/features/people/badge-hover';
import type { Feature, FeatureContext } from '../src/features/types';
import { badgeInfo } from '../src/main/react';
import { DEFAULTS, merge } from '../src/settings';
import { twitch } from '../src/sites/twitch';

const MOD = 'https://static-cdn.jtvnw.net/badges/v1/3267646d-33f0-4b17-b3df-f923a41db1d0';
const SUB = 'https://static-cdn.jtvnw.net/badges/v1/f5588d98-b24d-4c9b-a845-793f5cd1ace5';
const FFZ = 'https://cdn.frankerfacez.com/room-badge';
const ctx = (): FeatureContext => ({ doc: document, site: twitch, settings: DEFAULTS, index: null as never, now: () => 0, channel: () => null, others: () => [], local: null });
let running: Feature | null = null;
const start = () => { running = badgeCard(); running.start!(ctx()); };
const card = () => document.querySelector<HTMLElement>('.cyextv-badge-card');
const shown = () => card()!.querySelector<HTMLElement>('.cx-badge[data-on]')!;
const native = (src: string, alt: string) => `<button data-a-target="chat-badge"><img class="chat-badge" alt="${alt}" src="${src}/1"></button>`;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = `<div class="chat-line__message" data-a-target="chat-line-message">${native(MOD, 'Moderator badge')}${native(SUB, '82-Month Subscriber (6.5-Year Badge) badge')}
    <span class="cyextv-badges"><img alt="Arctic" data-provider="7tv" src="https://cdn.7tv.app/badge/1/1x.webp" srcset="https://cdn.7tv.app/badge/1/1x.webp 1x, https://cdn.7tv.app/badge/1/4x.webp 4x"></span><b>nora</b></div>`;
});
afterEach(() => { running?.stop!(); running = null; });

describe('badge card', () => {
  it('opens instead of Twitch’s badge panel, for a click on the badge’s button too', () => {
    start();
    const twitchClick = vi.fn();
    const button = document.querySelector<HTMLElement>('[data-a-target="chat-badge"]')!;
    button.addEventListener('click', twitchClick);
    button.click();
    expect(twitchClick).not.toHaveBeenCalled();
    expect(shown().textContent).toBe('ModeratorTwitch');
    expect(shown().querySelector('img')!.src).toBe(MOD + '/3');
    button.click();
    expect(card()).toBeNull();
  });

  it('opens for other providers’ badges, and flips through all the wearer has', () => {
    start();
    document.querySelector<HTMLElement>('.cyextv-badges img')!.click();
    expect(shown().textContent).toBe('Arctic7TV');
    expect(shown().querySelector('img')!.src).toContain('4x.webp');
    const picks = card()!.querySelectorAll<HTMLButtonElement>('.cx-strip button');
    expect(picks).toHaveLength(3);
    picks[0]!.click();
    expect(shown().textContent).toContain('Moderator');
    expect([...picks].map((p) => p.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    picks[0]!.focus();
    picks[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(shown().textContent).toContain('82-Month Subscriber');
  });

  it('uses the title the page knows, and keeps what the label adds', () => {
    start();
    const img = document.querySelectorAll<HTMLImageElement>('img.chat-badge')[1]!;
    Object.assign(img, { __reactFiber$test: { memoizedProps: { badge: { __typename: 'Badge', setID: 'subscriber', version: '78', title: '6.5-Year Subscriber' } } } });
    img.addEventListener('cyextv-badge-info', () => badgeInfo(img));
    img.click();
    expect(shown().querySelector('.cyextv-tip-name')!.textContent).toBe('6.5-Year Subscriber');
    expect(shown().querySelector('.cx-detail')!.textContent).toBe('82-Month Subscriber (6.5-Year Badge)');
  });

  it('opens on a user card too, where our label takes the site’s click', () => {
    document.body.insertAdjacentHTML('beforeend', `<div class="viewer-card"><div class="cyextv-native-badges"><button><img src="${MOD}/2" alt="Moderator"></button><div class="cyextv-cf-badges"><img src="https://cdn.betterttv.net/badges/dev.svg" alt="BTTV Developer"></div></div></div>`);
    const stop = badgeHover(document);
    start();
    document.querySelector<HTMLElement>('.viewer-card button')!.click();
    expect(shown().textContent).toBe('ModeratorTwitch');
    document.querySelector<HTMLElement>('.cyextv-cf-badges img')!.click();
    expect(shown().textContent).toBe('BTTV DeveloperBTTV');
    stop();
  });

  it('closes with Escape or a click elsewhere, leaves other clicks alone, and can be switched off', () => {
    start();
    const name = vi.fn();
    document.querySelector('b')!.addEventListener('click', name);
    document.querySelector<HTMLElement>('img')!.click();
    expect(card()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(card()).toBeNull();
    document.querySelector<HTMLElement>('img')!.click();
    document.querySelector('b')!.click();
    expect(card()).toBeNull();
    expect(name).toHaveBeenCalledOnce();
    expect(badgeCard().enabled(DEFAULTS)).toBe(true);
    expect(badgeCard().enabled(merge({ chat: { badgeCards: false } }))).toBe(false);
  });
});

describe('a channel’s FFZ mod and VIP badges', () => {
  const room = (extra: object) => async () => ({ room: { mod_urls: null, vip_badge: null, ...extra }, sets: {} });
  const mod = { mod_urls: { 1: `${FFZ}/mod/id/1/v/a/1` } };
  const vip = { vip_badge: { 1: `${FFZ}/vip/id/1/v/b/1`, 4: `${FFZ}/vip/id/1/v/b/4` } };

  it('reads the largest picture, and only FFZ’s own addresses', async () => {
    expect(await ffzRoomBadges(room({ ...mod, ...vip }), '1')).toEqual({ moderator: `${FFZ}/mod/id/1/v/a/1`, vip: `${FFZ}/vip/id/1/v/b/4` });
    expect(await ffzRoomBadges(room({ mod_urls: { 1: 'https://evil.test/a' }, vip_badge: { 1: `${FFZ}/vip/a");x{` } }), '1')).toEqual({});
    expect(await ffzRoomBadges(async () => null, '1')).toEqual({});
  });

  it('draws them over Twitch’s, not on shared chat lines from another channel', () => {
    const css = roomBadgeCss({ moderator: `${FFZ}/mod/id/1/v/a/1` }, '.line');
    expect(css).toContain('3267646d-33f0-4b17-b3df-f923a41db1d0');
    expect(css).toContain('#34ae0a');
    expect(css).toContain(':not([data-cyextv-shared])');
    expect(css).not.toContain('b817aba4');
    expect(roomBadgeCss({}, '.line')).toBe('');
  });

  it('follows the channel, and the FrankerFaceZ switch', async () => {
    const style = () => document.getElementById('cyextv-ffz-room');
    const run = async (ffz: boolean) => {
      let id = '1';
      const app = new App({
        site: { ...twitch, channel: async () => ({ platform: 'twitch', id, login: 'c' + id }) }, features: [], sockets: null,
        settings: { ...DEFAULTS, cosmetics: { ...DEFAULTS.cosmetics, ffz } },
        fetch: async (url: string) => (url.endsWith('/room/id/1') ? { room: mod, sets: {} } : url.includes('/room/id/') ? { room: {}, sets: {} } : null),
      });
      await app.syncChannel();
      await vi.waitFor(() => { if (ffz && !style()) throw new Error('not yet'); });
      const first = style()?.textContent;
      id = '2';
      await app.syncChannel();
      expect(style()).toBeNull();
      app.stop();
      return first;
    };
    expect(await run(true)).toContain(`${FFZ}/mod/id/1/v/a/1`);
    expect(await run(false)).toBeUndefined();
  });
});
