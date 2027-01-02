// Who may ask the background for what about favorites sync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_MESSAGE } from '../src/options/sync-messages';

type Listener = (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean;
const PAGE = { id: 'ours', url: 'chrome-extension://ours/options.html#writing/emote-menu' };
const POPUP = { id: 'ours', url: 'chrome-extension://ours/popup.html' };
const CONTENT = { id: 'ours', url: 'https://www.twitch.tv/lumen_fox', tab: { id: 7 } };

const account = vi.hoisted(() => ({
  connect: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}),
  disconnect: vi.fn(async () => true),
  status: vi.fn(async (): Promise<Record<string, unknown>> => ({})),
  call: vi.fn(),
  isCurrent: vi.fn(() => false),
  resume: vi.fn(async () => {}),
  onAccountChange: vi.fn(() => () => {}),
}));
vi.mock('../src/background/account', () => account);

let listen: Listener;
let local: Record<string, unknown>;
const store = (data: () => Record<string, unknown>) => ({
  get: async (keys?: string | string[] | null) =>
    structuredClone(keys == null ? data() : Object.fromEntries([keys].flat().filter((k) => k in data()).map((k) => [k, data()[k]]))),
  set: async (items: object) => void Object.assign(data(), structuredClone(items)),
});

const ask = (action: string, sender: unknown) =>
  new Promise<any>((resolve) => {
    if (!listen({ type: SYNC_MESSAGE, action }, sender, resolve)) resolve('silent');
  });

beforeEach(async () => {
  vi.clearAllMocks();
  local = {};
  account.status.mockResolvedValue({ state: 'connecting', connection: 1, code: 'ABCD-EFGH' });
  vi.stubGlobal('chrome', {
    runtime: { id: 'ours', getURL: (p: string) => `chrome-extension://ours/${p}`, onInstalled: { addListener: () => {} }, onMessage: { addListener: (l: Listener) => (listen = l) } },
    commands: { onCommand: { addListener: () => {} } },
    storage: { sync: store(() => ({})), local: store(() => local), onChanged: { addListener: () => {} } },
    permissions: { contains: async () => true, remove: async () => true, onRemoved: { addListener: () => {} }, onAdded: { addListener: () => {} } },
    notifications: { onClicked: { addListener: () => {} }, onClosed: { addListener: () => {} } },
    tabs: { create: async () => {}, onRemoved: { addListener: () => {} } },
  });
  vi.resetModules();
  await import('../src/background/index');
});
afterEach(() => vi.unstubAllGlobals());

describe('favorites sync messages', () => {
  it('wakes the sign-in at the top level', () => {
    expect(account.resume).toHaveBeenCalledOnce();
    expect(account.onAccountChange).toHaveBeenCalledOnce();
  });

  it('lets only the popup and the settings page change the sign-in', async () => {
    const others = [CONTENT, { id: 'ours', url: 'chrome-extension://ours/permission.html' }, { id: 'ours' }, { ...PAGE, id: 'theirs' },
      { id: 'ours', url: 'https://evil.example/chrome-extension://ours/options.html' }];
    for (const sender of others) for (const action of ['connect', 'cancel', 'disconnect', 'choose', 'restore', 'dismiss', 'tokens']) {
      expect(await ask(action, sender)).toBe('silent');
    }
    expect(account.connect).not.toHaveBeenCalled();
    expect(account.cancel).not.toHaveBeenCalled();
    expect(account.disconnect).not.toHaveBeenCalled();
    await ask('connect', PAGE);
    await ask('cancel', PAGE);
    expect((await ask('disconnect', POPUP)).signedOut).toBe(true);
    expect([account.connect, account.cancel, account.disconnect].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('answers a content script with a status that holds no code', async () => {
    for (const action of ['status', 'refresh']) {
      const view = await ask(action, CONTENT);
      expect(view.phase).toBeTypeOf('string');
      expect(JSON.stringify(view)).not.toContain('ABCD-EFGH');
    }
    expect((await ask('status', PAGE)).code).toBe('ABCD-EFGH');
    expect(await ask('status', { ...CONTENT, id: 'theirs' })).toBe('silent');
  });

  it('tells a content script no names', async () => {
    local.favoritesSync = { origin: 'https://api.cyex.tv', link: 'connected', conn: 1, owner: { id: '1', name: 'lumen_fox' }, other: { id: '2', name: 'ember_owl', keys: [] }, version: 1 };
    account.status.mockResolvedValue({ state: 'connected', connection: 1 });
    account.isCurrent.mockReturnValue(true);
    const own = await ask('status', PAGE);
    expect(own.phase).toBe('other_account');
    expect(own.otherName).toBe('ember_owl');
    for (const action of ['status', 'refresh']) expect(await ask(action, CONTENT)).toMatchObject({ phase: 'other_account', name: null, otherName: null });
  });

  it('asks for the connection a request was planned for, though the account changed during the consent check', async () => {
    let answer = (_: boolean) => {};
    const contains = vi.fn(() => new Promise<boolean>((done) => (answer = done)));
    const api = (globalThis as unknown as { chrome: { runtime: { getURL: unknown }; permissions: { contains: unknown } } }).chrome;
    api.runtime.getURL = (p: string) => `moz-extension://ours/${p}`;
    api.permissions.contains = contains;
    local.favoritesSync = { origin: 'https://api.cyex.tv', link: 'connected', conn: 1, owner: { id: '1', name: 'lumen_fox' }, version: 1, limit: 1000 };
    account.status.mockResolvedValue({ state: 'connected', connection: 1 });
    account.isCurrent.mockReturnValue(true);
    account.call.mockResolvedValue({ ok: false, kind: 'signed_out', connection: 2 });
    void listen({ type: SYNC_MESSAGE, action: 'refresh' }, CONTENT, () => {});
    await vi.waitFor(() => expect(contains).toHaveBeenCalled());
    account.status.mockResolvedValue({ state: 'connected', connection: 2 });
    // The view asks for the consent too: answer whoever asks.
    api.permissions.contains = async () => true;
    await vi.waitFor(() => {
      answer(true);
      expect(account.call).toHaveBeenCalled();
    });
    expect(account.call.mock.calls[0]![2]).toBe(1);
  });

  it('forgets the copy to restore from when it is dismissed', async () => {
    local.favoritesBackup = { for: 'x', keys: ['7tv:a'] };
    await ask('dismiss', PAGE);
    expect(local.favoritesBackup).toBeNull();
  });
});
