// Firefox's built-in data consent: website content is asked for with the features that send what's
// on the page elsewhere, given back with the last of them, and never sent to Chrome.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { presenceRefused } from '../src/background/pages';
import { manifest } from '../scripts/manifest.mjs';
import { SYNC_DATA, askForSync, dataNeeds, hasSync, releaseSync, releaseUnused, requestFor } from '../src/permissions';
import { DEFAULTS, type Settings, merge } from '../src/settings';

const settings = (over: Partial<{ [K in keyof Settings]: Partial<Settings[K]> }> = {}): Settings =>
  merge({ ...DEFAULTS, ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, { ...((DEFAULTS as unknown as Record<string, object>)[k] ?? {}), ...(v as object) }])) });

function stub(name: 'browser' | 'chrome', scheme: string) {
  const permissions = { request: vi.fn(async () => true), contains: vi.fn(async () => true), remove: vi.fn(async (_p: { data_collection?: string[] }) => true) };
  vi.stubGlobal(name, { runtime: { getURL: (p: string) => `${scheme}://abc/${p}` }, permissions });
  return permissions;
}

afterEach(() => vi.unstubAllGlobals());

describe('Firefox data consent', () => {
  it('only the features that send page content need it', () => {
    expect(dataNeeds('translate', settings({ translate: { enabled: true } }))).toEqual(['websiteContent']);
    expect(dataNeeds('translate', settings({ translate: { enabled: false } }))).toEqual([]);
    expect(dataNeeds('history', settings({ history: { enabled: true } }))).toEqual([]);
    expect(dataNeeds('notify', settings({ notify: { mentions: true } }))).toEqual([]);
  });

  it('Firefox asks for it with the switch', async () => {
    const p = stub('browser', 'moz-extension');
    await requestFor('translate.enabled', settings({ translate: { enabled: true } }));
    expect(p.request).toHaveBeenCalledWith({ origins: ['https://translate.googleapis.com/*'], data_collection: ['websiteContent'] });
  });

  it('Chrome never gets the key', async () => {
    const p = stub('chrome', 'chrome-extension');
    await requestFor('translate.enabled', settings({ translate: { enabled: true } }));
    expect(p.request).toHaveBeenCalledWith({ origins: ['https://translate.googleapis.com/*'] });
  });

  it('7TV presence asks for it too, on Firefox only', async () => {
    let p = stub('browser', 'moz-extension');
    await requestFor('sevenPresence', merge({ sevenPresence: true }));
    expect(p.request).toHaveBeenCalledWith({ data_collection: ['websiteContent'] });
    vi.unstubAllGlobals();
    p = stub('chrome', 'chrome-extension');
    await expect(requestFor('sevenPresence', merge({ sevenPresence: true }))).resolves.toBe(true);
    expect(p.request).not.toHaveBeenCalled();
    await releaseUnused(merge({ sevenPresence: false }));
    expect(p.remove.mock.calls[0]?.[0].data_collection).toBeUndefined();
  });

  it('keeps it while presence is on', async () => {
    const p = stub('browser', 'moz-extension');
    await releaseUnused(merge({ sevenPresence: true, card: { ivr: false, roles: false } }));
    expect(p.remove.mock.calls[0]?.[0].data_collection).toBeUndefined();
  });

  it('a presence post is not sent without it', async () => {
    const area = (sevenPresence: boolean): ExtStorageArea => ({ get: async () => ({ settings: { sevenPresence } }), set: async () => {} });
    const post = { url: 'https://7tv.io/v3/users/abc123/presences', method: 'POST' };
    const p = stub('browser', 'moz-extension');
    await expect(presenceRefused(post, area(true))).resolves.toBe(false);
    p.contains.mockResolvedValue(false);
    await expect(presenceRefused(post, area(true))).resolves.toBe(true);
    await expect(presenceRefused({ url: 'https://7tv.io/v3/users/twitch/1' }, area(true))).resolves.toBe(false);
  });

  it('goes back when no content feature is on, and stays while one is', async () => {
    let p = stub('browser', 'moz-extension');
    const off = settings({ translate: { enabled: false }, links: { enabled: false }, card: { ivr: false, roles: false }, chat: { usercardMessages: false } });
    await releaseUnused(off);
    expect(p.remove.mock.calls[0]?.[0].data_collection).toEqual(['websiteContent']);
    vi.unstubAllGlobals();
    p = stub('browser', 'moz-extension');
    await releaseUnused(settings({ translate: { enabled: true } }));
    expect(p.remove.mock.calls[0]?.[0].data_collection).toBeUndefined();
  });
});

describe('favorites sync consent', () => {
  const want = { data_collection: ['authenticationInfo', 'websiteActivity'] };

  it('Firefox asks on the connect click, before anything else', () => {
    const p = stub('browser', 'moz-extension');
    void askForSync();
    expect(p.request).toHaveBeenCalledWith(want);
  });

  it('a refusal, or a page that cannot ask, is a no', async () => {
    const p = stub('browser', 'moz-extension');
    p.request.mockResolvedValue(false);
    await expect(askForSync()).resolves.toBe(false);
    p.request.mockRejectedValue(new Error('not a user gesture'));
    await expect(askForSync()).resolves.toBe(false);
    vi.stubGlobal('browser', { runtime: { getURL: () => 'moz-extension://abc/' } });
    await expect(askForSync()).resolves.toBe(false);
    await expect(hasSync()).resolves.toBe(false);
  });

  it('sees it taken back, and gives it back on disconnect', async () => {
    const p = stub('browser', 'moz-extension');
    p.contains.mockResolvedValue(false);
    await expect(hasSync()).resolves.toBe(false);
    expect(p.contains).toHaveBeenCalledWith(want);
    await releaseSync();
    expect(p.remove).toHaveBeenCalledWith(want);
  });

  it('Chrome asks nothing', async () => {
    const p = stub('chrome', 'chrome-extension');
    await expect(askForSync()).resolves.toBe(true);
    await expect(hasSync()).resolves.toBe(true);
    await releaseSync();
    for (const call of [p.request, p.contains, p.remove]) expect(call).not.toHaveBeenCalled();
  });

  it('is optional in the manifest, so an update prompts nobody', () => {
    const data = manifest('firefox', '0.1.8').browser_specific_settings as { gecko: { data_collection_permissions: { required: string[]; optional: string[] } } };
    expect(data.gecko.data_collection_permissions.required).toEqual(['browsingActivity']);
    expect(data.gecko.data_collection_permissions.optional).toEqual(expect.arrayContaining(SYNC_DATA));
  });
});
