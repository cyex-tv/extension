// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROVIDERS } from '../src/providers';
import { channelKey, move, providerHint, setChannel, setEmotes, siteAccess } from '../src/popup/model';
import { DEFAULTS } from '../src/settings';

describe('the popup', () => {
  it('knows the channel of a Twitch or Kick tab', () => {
    expect(channelKey('https://www.twitch.tv/Lumen_Fox')).toBe('twitch:lumen_fox');
    expect(channelKey('https://www.twitch.tv/popout/lumen_fox/chat')).toBe('twitch:lumen_fox');
    expect(channelKey('https://kick.com/nora-byte')).toBe('kick:nora-byte');
    expect(channelKey('https://www.twitch.tv/directory/all')).toBeNull();
    expect(channelKey('https://example.com/lumen_fox')).toBeNull();
    expect(channelKey(undefined)).toBeNull();
    expect(channelKey('not a url')).toBeNull();
  });

  it('knows which site access a tab needs', () => {
    expect(siteAccess('https://www.twitch.tv/directory')).toEqual({ name: 'Twitch', origin: 'https://www.twitch.tv/*' });
    expect(siteAccess('https://kick.com/nora')).toEqual({ name: 'Kick', origin: 'https://kick.com/*' });
    expect(siteAccess('https://example.com/')).toBeNull();
    expect(siteAccess(undefined)).toBeNull();
  });

  it('moves providers in the order and stops at the ends', () => {
    expect(move(DEFAULTS, 'bttv', -1).order).toEqual(['cyextv', 'bttv', '7tv', 'ffz']);
    expect(move(DEFAULTS, 'cyextv', -1)).toBe(DEFAULTS);
    expect(move(DEFAULTS, 'ffz', 1)).toBe(DEFAULTS);
  });

  it('says which providers have emotes on Twitch only, as the providers themselves do', () => {
    for (const id of DEFAULTS.order) expect(providerHint(id)).toBe(PROVIDERS[id].platforms.includes('kick') ? undefined : 'Twitch only');
  });

  it('switches providers and channels without touching the rest', () => {
    const off = setEmotes(DEFAULTS, '7tv', false);
    expect(off.emotes).toEqual({ ...DEFAULTS.emotes, '7tv': false });
    expect(DEFAULTS.emotes['7tv']).toBe(true);
    const out = setChannel(DEFAULTS, 'twitch:a', false);
    expect(out.disabledChannels).toEqual(['twitch:a']);
    expect(setChannel(setChannel(out, 'twitch:a', false), 'twitch:a', true).disabledChannels).toEqual([]);
  });
});

describe('site access taken back', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function open(granted: boolean) {
    vi.resetModules();
    const request = vi.fn(async () => true);
    const area = { get: async () => ({}), set: async () => {} };
    vi.stubGlobal('chrome', {
      runtime: { id: 'x', getURL: (p: string) => p, sendMessage: vi.fn() },
      tabs: { query: async () => [{ id: 1, url: 'https://kick.com/nora' }] },
      storage: { sync: area, local: area, onChanged: { addListener() {} } },
      permissions: { contains: async () => granted, request },
    });
    document.body.innerHTML = ['channel', 'emotes', 'cosmetics', 'animations', 'mentions-section', 'mentions', 'more', 'toast']
      .map((id) => `<div id="${id}"></div>`).join('') + '<button id="mentions-clear"></button>';
    await import('../src/popup/index');
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return request;
  }
  const allow = () => [...document.querySelectorAll<HTMLButtonElement>('#channel button')].find((b) => b.textContent!.startsWith('Allow'));

  it('offers to allow it again', async () => {
    const request = await open(false);
    expect(document.querySelector('#channel')!.textContent).toContain('no access to Kick');
    allow()!.click();
    expect(request).toHaveBeenCalledWith({ origins: ['https://kick.com/*'] });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(allow()!.disabled).toBe(true);
    expect(document.querySelector('#channel')!.textContent).toContain('Reload the Kick tab');
  });

  it('says nothing while access is there', async () => {
    await open(true);
    expect(allow()).toBeUndefined();
  });
});
