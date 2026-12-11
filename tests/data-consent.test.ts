// Firefox's built-in data consent: website content is asked for with the features that send what's
// on the page elsewhere, given back with the last of them, and never sent to Chrome.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataNeeds, releaseUnused, requestFor } from '../src/permissions';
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
