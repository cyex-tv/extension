// The background script's message gate: who may ask for what.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT } from '../src/content/reporter';
import { OPEN_PAGE_MESSAGE } from '../src/menu/button';
import { STORAGE_KEY } from '../src/settings';
import { USAGE, storeKey } from '../src/usage';

type Listener = (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean;
const TWITCH = { id: 'ours', url: 'https://www.twitch.tv/lumen_fox', tab: { id: 7 } };

let listen: Listener;
let sync: Record<string, unknown>;
let local: Record<string, unknown>;
let created: string[];
const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

const store = (data: () => Record<string, unknown>) => ({
  get: async (keys?: string | string[] | null) =>
    structuredClone(keys == null ? data() : Object.fromEntries([keys].flat().filter((k) => k in data()).map((k) => [k, data()[k]]))),
  set: async (items: object) => void Object.assign(data(), structuredClone(items)),
});

/** What the sender gets back, or `silent` when the script never answers. */
const ask = (message: unknown, sender: unknown = TWITCH) =>
  new Promise<unknown>((resolve) => {
    if (!listen(message, sender, resolve)) resolve('silent');
  });

beforeEach(async () => {
  sync = {};
  local = {};
  created = [];
  fetched.mockReset().mockImplementation(async () => Response.json({ ok: 1 }));
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('chrome', {
    runtime: { id: 'ours', getURL: (p: string) => `chrome-extension://ours/${p}`, onInstalled: { addListener: () => {} }, onMessage: { addListener: (l: Listener) => (listen = l) } },
    commands: { onCommand: { addListener: () => {} } },
    storage: { sync: store(() => sync), local: store(() => local), onChanged: { addListener: () => {} } },
    permissions: { contains: async () => true, onRemoved: { addListener: () => {} }, onAdded: { addListener: () => {} } },
    notifications: { onClicked: { addListener: () => {} }, onClosed: { addListener: () => {} } },
    tabs: { create: async ({ url }: { url: string }) => void created.push(url), onRemoved: { addListener: () => {} } },
  });
  vi.resetModules();
  await import('../src/background/index');
});
afterEach(() => vi.unstubAllGlobals());

describe('background messages', () => {
  it('ignores every message from another sender', async () => {
    const other = { ...TWITCH, id: 'theirs' };
    for (const m of [
      { type: 'fetch', request: { url: 'https://api.cyex.tv/v1/emotes/global' } },
      { type: OPEN_PAGE_MESSAGE, page: 'onboarding.html' },
      { type: REPORT, channel: 'twitch:1', hits: [], leave: false },
      { type: USAGE, channel: 'twitch:1', action: 'read' },
      { type: 'release-unused' },
      { type: 'notify', request: {} },
    ]) expect(await ask(m, other)).toBe('silent');
    expect(fetched).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it('fetches only the addresses it knows', async () => {
    for (const url of ['https://evil.example/', 'http://api.cyex.tv/v1/emotes/global', 'https://api.cyex.tv.evil.example/v1/emotes/global', 'file:///c:/x']) {
      expect(await ask({ type: 'fetch', request: { url } })).toMatchObject({ ok: false });
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('opens only the setup page and a view of the settings page', async () => {
    await ask({ type: OPEN_PAGE_MESSAGE, page: 'https://evil.example/' });
    await ask({ type: OPEN_PAGE_MESSAGE, page: 'options.html' });
    await ask({ type: OPEN_PAGE_MESSAGE, page: 'options.html#chat/../x' });
    expect(created).toEqual([]);
    await ask({ type: OPEN_PAGE_MESSAGE, page: 'onboarding.html' });
    expect(created).toEqual(['chrome-extension://ours/onboarding.html']);
    await ask({ type: OPEN_PAGE_MESSAGE, page: 'options.html#chat/links' });
    expect(created[1]).toBe('chrome-extension://ours/options.html#chat/links');
  });

  it('sends emote counts only while they are shared, and only from the channel’s own site', async () => {
    const report = { type: REPORT, channel: 'twitch:1', hits: [['1', 2]], leave: false };
    expect(await ask(report)).toEqual({ retry: 180 });
    expect(fetched).not.toHaveBeenCalled();
    sync[STORAGE_KEY] = { shareEmoteCounts: true };
    expect(await ask({ ...report, channel: 'kick:1' })).toBe('silent');
    expect(await ask({ ...report, channel: 'twitch:1/../x' })).toBe('silent');
    expect(await ask(report, { ...TWITCH, url: 'https://www.twitch.tv.evil.example/' })).toBe('silent');
    expect(fetched).not.toHaveBeenCalled();
    expect(await ask(report)).toEqual({ ok: 1 });
    expect(fetched.mock.calls[0]![0]).toMatch(/\/v1\/usage\/report$/);
    expect(fetched.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
  });

  it('shows and changes the usage book on the dashboard only', async () => {
    const page = { id: 'ours', url: 'https://cyex.tv/me/settings/dashboard', tab: { id: 8 } };
    expect(await ask({ type: USAGE, channel: 'twitch:1', action: 'start' })).toBeNull();
    expect(await ask({ type: USAGE, channel: 'twitch:1', action: 'start' }, { ...page, url: 'https://cyex.tv/emotes' })).toBeNull();
    expect(local).toEqual({});
    expect(await ask({ type: USAGE, channel: 'twitch:1', action: 'start' }, page)).toMatchObject({ enabled: true, days: [] });
    expect(Object.keys(local)).toEqual([storeKey('twitch:1')]);
    expect(await ask({ type: USAGE, channel: 'twitch:1', action: 'record', since: 0, hits: [] })).toBe(false);
  });
});
