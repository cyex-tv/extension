// @vitest-environment jsdom
// The settings menu's permission flow: on the options page a switch that needs an optional
// permission asks the browser straight from the click and saves only once granted; over a site's
// page (no permissions API there) it waits, with a way to the options page at that setting.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONS_DEEP_LINK } from '../src/menu/button';
import { MENU_ID, openMenu, resetMenuForTests } from '../src/menu/index';
import { PERMISSION_DENIED, PERMISSION_ELSEWHERE } from '../src/menu/items';
import { Menu } from '../src/menu/view';
import { pageOf } from '../src/options/schema';
import { HISTORY_ORIGIN, LOGS_ORIGIN } from '../src/permissions';
import { STORAGE_KEY, merge } from '../src/settings';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

type Data = Record<string, unknown>;
const area = (d: Data): ExtStorageArea => ({
  get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
  set: async (items) => void Object.assign(d, items),
});

function stubChrome(sync: Data, permissions?: { granted: boolean }) {
  const sendMessage = vi.fn(async () => undefined);
  const api = permissions && {
    request: vi.fn(async () => permissions.granted),
    contains: vi.fn(async () => permissions.granted),
    remove: vi.fn(async () => true),
  };
  vi.stubGlobal('chrome', {
    runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0.1.0' }), sendMessage, openOptionsPage: vi.fn(), onMessage: { addListener() {} } },
    tabs: { query: async () => [], create: vi.fn() },
    storage: { sync: area(sync), local: area({}), onChanged: { addListener() {} } },
    ...(api ? { permissions: api } : {}),
  });
  return { sendMessage, api };
}

describe('deep links to the options page', () => {
  it('know where each permission setting is drawn', () => {
    expect(pageOf('history.enabled')).toBe('chat/history');
    expect(pageOf('links.resolver')).toBe('chat/links');
    expect(pageOf('translate.enabled')).toBe('chat/translate');
    expect(pageOf('notify.live')).toBe('notifications/desktop');
    expect(pageOf('nope')).toBeNull();
  });

  it('the background opens only plain category and sub-page addresses', () => {
    expect(OPTIONS_DEEP_LINK.test('options.html#chat/history')).toBe(true);
    expect(OPTIONS_DEEP_LINK.test('options.html#notifications')).toBe(true);
    expect(OPTIONS_DEEP_LINK.test('options.html')).toBe(false);
    expect(OPTIONS_DEEP_LINK.test('https://example.com/#chat')).toBe(false);
    expect(OPTIONS_DEEP_LINK.test('options.html#chat/history?x=1')).toBe(false);
  });
});

describe('on the options page', () => {
  let sync: Data;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  async function page() {
    const menu = new Menu({
      doc: document,
      root: document,
      mode: 'page',
      storage: chrome!.storage,
      version: '0.1.0',
      channel: () => null,
      openPage: vi.fn(),
      onTheme: () => {},
    });
    document.body.append(menu.element, menu.toastElement);
    await menu.start({ view: 'category', id: 'chat', page: 'history' });
    return menu;
  }
  const historySwitch = () => document.querySelector<HTMLInputElement>('#sp-chat-history .switch')!;

  beforeEach(() => {
    sync = {};
  });

  it('asks from the click itself, saves once granted, and gives back what is unused', async () => {
    const { api } = stubChrome(sync, { granted: true });
    await page();
    historySwitch().click();
    // Before any await: the browser shows its prompt only for a user gesture.
    expect(api!.request).toHaveBeenCalledWith({ origins: [HISTORY_ORIGIN, LOGS_ORIGIN] });
    await flush();
    expect(merge(sync[STORAGE_KEY]).history.enabled).toBe(true);
    expect(historySwitch().checked).toBe(true);
    // Everything the saved settings don't use goes back, history's own hosts not among them.
    expect(api!.remove).toHaveBeenCalled();
    const given = (api!.remove.mock.calls.at(-1) as unknown as [ExtPermissions])[0];
    expect(given.origins).not.toContain(HISTORY_ORIGIN);
    expect(given.permissions).toEqual(['notifications']);
  });

  it('turned down: nothing saved, the switch back off, and a short note', async () => {
    const { api } = stubChrome(sync, { granted: false });
    await page();
    historySwitch().click();
    expect(api!.request).toHaveBeenCalledTimes(1);
    await flush();
    expect(sync[STORAGE_KEY]).toBeUndefined();
    expect(historySwitch().checked).toBe(false);
    const note = document.querySelector('#sp-chat-history .perm-note')!;
    expect(note.textContent).toBe(PERMISSION_DENIED);
    expect(note.querySelector('button')).toBeNull();
    expect(api!.remove).not.toHaveBeenCalled();
  });

  it('switching off asks nothing, saves, and gives the access back', async () => {
    sync[STORAGE_KEY] = { history: { enabled: true } };
    const { api } = stubChrome(sync, { granted: true });
    await page();
    expect(historySwitch().checked).toBe(true);
    historySwitch().click();
    await flush();
    expect(merge(sync[STORAGE_KEY]).history.enabled).toBe(false);
    expect(api!.request).not.toHaveBeenCalled();
    const given = (api!.remove.mock.calls.at(-1) as unknown as [ExtPermissions])[0];
    expect(given.origins).toContain(HISTORY_ORIGIN);
  });
});

describe('in the menu over a site', () => {
  let sync: Data;
  beforeEach(() => {
    resetMenuForTests();
    document.body.innerHTML = '<button id="opener">open</button>';
    sync = {};
  });
  afterEach(() => {
    resetMenuForTests();
    vi.unstubAllGlobals();
  });
  const shadow = () => document.getElementById(MENU_ID)!.shadowRoot!;
  const historySwitch = () => shadow().querySelector<HTMLInputElement>('#sp-chat-history .switch')!;

  async function open() {
    await openMenu({ opener: document.querySelector<HTMLButtonElement>('#opener') });
    shadow().querySelector<HTMLButtonElement>('[data-fk="nav:chat"]')!.click();
  }

  it('doesn’t flip the switch; offers the options page at that setting instead', async () => {
    const { sendMessage } = stubChrome(sync);
    await open();
    historySwitch().click();
    await flush();
    expect(sync[STORAGE_KEY]).toBeUndefined();
    expect(historySwitch().checked).toBe(false);
    const note = shadow().querySelector('#sp-chat-history .perm-note')!;
    expect(note.textContent).toContain(PERMISSION_ELSEWHERE);
    const go = note.querySelector<HTMLButtonElement>('button')!;
    expect(go.textContent).toBe('Open settings');
    // The background was asked whether it is granted already (it isn't here), nothing opened yet.
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect((sendMessage.mock.calls[0] as unknown as [{ type: string; key: string }])[0]).toMatchObject({ type: 'has-permission', key: 'history.enabled' });
    sendMessage.mockClear();
    go.click();
    expect(sendMessage).toHaveBeenCalledWith({ type: 'open-page', page: 'options.html#chat/history' });
  });

  it('a change that needs nothing (switching off, other settings) saves as usual', async () => {
    sync[STORAGE_KEY] = { history: { enabled: true } };
    stubChrome(sync);
    await open();
    historySwitch().click();
    await flush();
    expect(merge(sync[STORAGE_KEY]).history.enabled).toBe(false);
    expect(shadow().querySelector('.perm-note')).toBeNull();
  });
});
