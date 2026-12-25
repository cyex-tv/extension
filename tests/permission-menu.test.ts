// @vitest-environment jsdom
// The settings menu's permission flow: on the options page a switch that needs an optional
// permission asks the browser straight from the click and saves only once granted; over a site's
// page the background asks, with a packaged button when another click is needed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MENU_ID, openMenu, resetMenuForTests } from '../src/menu/index';
import { PERMISSION_DENIED, PERMISSION_ELSEWHERE, PERMISSION_ON_PAGE } from '../src/menu/items';
import { Menu } from '../src/menu/view';
import { pageOf } from '../src/options/schema';
import { CHATSEN_ORIGIN, FFZAP_ORIGIN, HISTORY_ORIGIN, LOGS_ORIGIN, IVR_ORIGIN, PERMISSION_KEYS, TRANSLATE_ORIGIN } from '../src/permissions';
import { menuPermissions } from '../src/background/pages';
import { STORAGE_KEY, merge } from '../src/settings';
import { backupFile } from '../src/options/model';
import { SAVE_GAP_MS } from '../src/ui/saver';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

type Data = Record<string, unknown>;
const area = (d: Data): ExtStorageArea => ({
  get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
  set: async (items) => void Object.assign(d, items),
});

function stubChrome(sync: Data, permissions?: { granted: boolean }) {
  const sendMessage = vi.fn(async (): Promise<unknown> => undefined);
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
    // The background opens only addresses of this shape.
    for (const key of PERMISSION_KEYS) expect(`options.html#${pageOf(key)}`, key).toMatch(/^options\.html#[a-z-]{1,30}\/[a-z-]{1,30}$/);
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
    sync = { [STORAGE_KEY]: {history:{enabled:false,fromLogs:true}} };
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
    expect(sync[STORAGE_KEY]).toEqual({history:{enabled:false,fromLogs:true}});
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
    // The recent usercard source still needs the same permission.
    expect(given.origins).not.toContain(HISTORY_ORIGIN);
  });
});

describe('access for something already on', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('a badge set on without access: allowing it tells open tabs, which save nothing to hear of', async () => {
    const sync: Data = { [STORAGE_KEY]: { badgeSets: { ffzap: true } } };
    const local: Data = {};
    const { api } = stubChrome(sync, { granted: false });
    chrome!.storage.local = area(local);
    const menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '1', channel: () => null, openPage: vi.fn(), onTheme: () => {} });
    document.body.replaceChildren(menu.element, menu.toastElement);
    const [id, page] = pageOf('badgeSets.ffzap')!.split('/') as [string, string];
    await menu.start({ view: 'category', id, page });
    await flush();
    api!.request.mockResolvedValue(true);
    api!.contains.mockResolvedValue(true);
    document.querySelector<HTMLButtonElement>('[data-setting="badgeSets.ffzap"] .perm-note button')!.click();
    await flush();
    expect(local.accessGranted).toEqual(expect.any(Number));
  });
});

describe('access on the options page', () => {
  let sync: Data;
  let menu: Menu;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });
  const settle = async () => {
    await flush();
    await new Promise((r) => setTimeout(r, SAVE_GAP_MS + 20));
    await flush();
  };
  async function show(key: string) {
    const [id, page] = pageOf(key)!.split('/') as [string, string];
    menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '1', channel: () => null, openPage: vi.fn(), onTheme: () => {} });
    document.body.replaceChildren(menu.element, menu.toastElement);
    await menu.start({ view: 'category', id, page });
    await flush();
  }
  const row = (key: string) => document.querySelector<HTMLElement>(`[data-setting="${key}"]`)!;
  const noteOf = (key: string) => {
    const n = row(key).querySelector<HTMLElement>('.perm-note');
    return n && !n.hidden ? n.textContent : null;
  };
  const saved = () => merge(sync[STORAGE_KEY]);

  it('switches one badge set off while the other has no access, without asking', async () => {
    sync = { [STORAGE_KEY]: { badgeSets: { ffzap: true, chatsen: true } } };
    const { api } = stubChrome(sync, { granted: false });
    await show('badgeSets.ffzap');
    row('badgeSets.ffzap').querySelector('input')!.click();
    await flush();
    expect(saved().badgeSets).toMatchObject({ ffzap: false, chatsen: true });
    expect(api!.request).not.toHaveBeenCalled();
  });

  it('switching one on asks for its own host only', async () => {
    sync = { [STORAGE_KEY]: { badgeSets: { ffzap: true } } };
    const { api } = stubChrome(sync, { granted: true });
    await show('badgeSets.chatsen');
    row('badgeSets.chatsen').querySelector('input')!.click();
    await flush();
    expect(api!.request).toHaveBeenCalledWith({ origins: [CHATSEN_ORIGIN] });
    expect(saved().badgeSets).toMatchObject({ ffzap: true, chatsen: true });
  });

  it('picking a source that needs less never asks, and switching on what shares a missing access does', async () => {
    sync = { [STORAGE_KEY]: { links: { enabled: true }, notify: { mentions: true } } };
    const { api } = stubChrome(sync, { granted: false });
    await show('links.resolver');
    [...row('links.resolver').querySelectorAll('button')].find((b) => b.textContent === 'Chatterino')!.click();
    await flush();
    expect(saved().links.resolver).toBe('chatterino');
    expect(api!.request).not.toHaveBeenCalled();
    await show('notify.live');
    row('notify.live').querySelector('input')!.click();
    await flush();
    expect(api!.request).toHaveBeenCalledWith({ permissions: ['notifications'] });
    expect(saved().notify.live).toBe(false);
  });

  it('every feature that is on without access says so and offers it', async () => {
    sync = { [STORAGE_KEY]: { links: { enabled: true }, translate: { enabled: true }, notify: { mentions: true, live: true }, alerts: { bell: true }, card: { ivr: true, roles: true }, badgeSets: { ffzap: true, homies: true } } };
    const { api } = stubChrome(sync, { granted: false });
    for (const key of ['history.enabled', 'links.enabled', 'translate.enabled', 'notify.mentions', 'notify.live', 'alerts.bell', 'card.ivr', 'card.roles', 'badgeSets.ffzap', 'badgeSets.homies', 'chat.usercardLogs']) {
      await show(key);
      expect(noteOf(key), key).toContain('Browser access required for ');
    }
    await show('badgeSets.ffzap');
    expect(noteOf('badgeSets.chatsen')).toBeNull();
    api!.request.mockResolvedValue(true);
    api!.contains.mockResolvedValue(true);
    row('badgeSets.ffzap').querySelector<HTMLButtonElement>('.perm-note button')!.click();
    expect(api!.request).toHaveBeenLastCalledWith({ origins: [FFZAP_ORIGIN] });
    await settle();
    expect(noteOf('badgeSets.ffzap')).toBeNull();
    expect(saved().badgeSets.ffzap).toBe(true);
  });

  it('one that has its access says nothing', async () => {
    sync = { [STORAGE_KEY]: { translate: { enabled: true } } };
    stubChrome(sync, { granted: true });
    await show('translate.enabled');
    expect(noteOf('translate.enabled')).toBeNull();
  });

  const givenBack = (api: { remove: { mock: { calls: unknown[][] } } }) => (api.remove.mock.calls.at(-1)?.[0] as ExtPermissions | undefined)?.origins ?? [];

  it('Reset and Reset everything give the access back', async () => {
    sync = { [STORAGE_KEY]: { badgeSets: { ffzap: true }, translate: { enabled: true } } };
    const { api } = stubChrome(sync, { granted: true });
    await show('badgeSets.ffzap');
    document.querySelector<HTMLButtonElement>('[aria-label="Reset More badge sets to the defaults"]')!.click();
    await settle();
    expect(givenBack(api!)).toContain(FFZAP_ORIGIN);
    expect(givenBack(api!)).not.toContain(TRANSLATE_ORIGIN);
    menu.go({ view: 'category', id: 'extension', page: 'backup' });
    const reset = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Reset everything')!;
    reset.click();
    reset.click();
    await settle();
    expect(givenBack(api!)).toContain(TRANSLATE_ORIGIN);
  });

  it('Reset everything asks again after a redraw, as its label says', async () => {
    sync = { [STORAGE_KEY]: { translate: { enabled: true } } };
    stubChrome(sync, { granted: true });
    await show('translate.enabled');
    menu.go({ view: 'category', id: 'extension', page: 'backup' });
    const reset = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Reset everything')!;
    reset().click();
    menu.render();
    reset().click();
    await settle();
    expect(saved().translate.enabled).toBe(true);
  });

  it('an import gives back what it no longer uses, and says when something needs access', async () => {
    sync = { [STORAGE_KEY]: { translate: { enabled: true } } };
    const { api } = stubChrome(sync, { granted: false });
    menu = new Menu({ doc: document, root: document, mode: 'page', storage: chrome!.storage, version: '1', channel: () => null, openPage: vi.fn(), onTheme: () => {} });
    document.body.replaceChildren(menu.element, menu.toastElement);
    await menu.start({ view: 'category', id: 'extension', page: 'backup' });
    const picker = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const text = backupFile(merge({ badgeSets: { ffzap: true } }), {}, new Date()).text;
    Object.defineProperty(picker, 'files', { value: [{ text: async () => text }], configurable: true });
    picker.dispatchEvent(new Event('change'));
    await flush();
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Click again to replace')!.click();
    await settle();
    expect(saved().badgeSets.ffzap).toBe(true);
    expect(givenBack(api!)).toContain(TRANSLATE_ORIGIN);
    expect(document.querySelector('#toast')!.textContent).toContain('needs browser access');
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

  it.each([true, false])('shows missing browser access even with the default recent selection, grant %s', async (grant) => {
    const { sendMessage } = stubChrome(sync);
    let allowed = false;
    sendMessage.mockImplementation(async (...args: unknown[]) => {
      const m = args[0] as { ask?: boolean };
      if (m.ask) allowed = grant;
      return allowed;
    });
    await openMenu({opener: document.querySelector<HTMLButtonElement>('#opener'), usercard:'chat.usercardLogs'});
    await flush();
    const row = () => shadow().querySelector('[data-setting="chat.usercardLogs"]')!;
    expect(row().textContent).toContain('Browser access required');
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ask:true}));
    row().querySelector<HTMLButtonElement>('.perm-note button')!.click();
    await flush();
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({key:'chat.usercardLogs',ask:true}));
    expect(row().textContent).toContain(grant ? 'Browser access granted' : PERMISSION_DENIED);
    expect(sync[STORAGE_KEY]).toBeUndefined();
  });

  it('opens the history permission from the join prompt', async () => {
    const {sendMessage} = stubChrome(sync);
    sendMessage.mockResolvedValue(false);
    await openMenu({opener: document.querySelector<HTMLButtonElement>('#opener'),usercard:'history.enabled'});
    await flush();
    const row = shadow().querySelector('[data-setting="history.enabled"]')!;
    expect(row.textContent).toContain('Browser access required for recent-messages.zneix.eu');
    row.querySelector<HTMLButtonElement>('.perm-note button')!.click();
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ask:true,key:'history.enabled'}));
  });

  it('keeps a browser requiring another click inside the menu', async () => {
    const { sendMessage } = stubChrome(sync);
    sync[STORAGE_KEY] = {history:{enabled:false}};
    sendMessage.mockResolvedValueOnce({ token: 'pending' });
    await open();
    historySwitch().click();
    await flush();
    expect(sync[STORAGE_KEY]).toEqual({history:{enabled:false}});
    expect(historySwitch().checked).toBe(false);
    const note = shadow().querySelector('#sp-chat-history .perm-note')!;
    expect(note.textContent).toContain(PERMISSION_ELSEWHERE);
    expect(note.querySelector('iframe')?.getAttribute('src')).toBe('permission.html');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'has-permission', key: 'history.enabled', ask: true }));
  });

  it.each([true, false])('IVR access %s from the usercard switch never opens a tab', async (grant) => {
    const { sendMessage, api } = stubChrome(sync, { granted: grant });
    const access = menuPermissions();
    sendMessage.mockImplementation(async (...args: unknown[]) => {
      const m = args[0] as { type: string; key?: string; settings?: unknown; ask?: boolean };
      if (m.type === 'has-permission') return m.ask ? access.ask(9, m) : false;
    });
    await open();
    shadow().querySelector<HTMLButtonElement>('[data-fk="nav:users"]')!.click();
    const ivr = () => Array.from(shadow().querySelectorAll('.row')).find(r => r.textContent?.includes('Look people up on api.ivr.fi'))!.querySelector<HTMLInputElement>('input')!;
    ivr().click();
    expect(api!.request).toHaveBeenCalledWith({ origins: [IVR_ORIGIN] });
    await flush();
    expect(merge(sync[STORAGE_KEY]).card.ivr).toBe(grant);
    expect(ivr().checked).toBe(grant);
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'open-page' }));
    if (!grant) expect(shadow().querySelector('[data-setting="card.ivr"] .perm-note')?.textContent).toContain(PERMISSION_DENIED);
  });

  it('restricts an inline request to the original tab, once', async () => {
    const { api } = stubChrome(sync, { granted: false });
    api!.request.mockRejectedValueOnce(new Error('user gesture required'));
    const access = menuPermissions();
    const answer = await access.ask(4, { key: 'card.ivr', settings: { card: { ivr: true } } });
    if (typeof answer !== 'object') throw new Error('inline confirmation missing');
    expect(access.take(5, answer.token)).toBeNull();
    expect(access.take(4, answer.token)).toEqual({ origins: [IVR_ORIGIN] });
    expect(access.take(4, answer.token)).toBeNull();
  });

  it('on Firefox sends you to the settings page: a frame of ours in a site has no permissions API there', async () => {
    const { api } = stubChrome(sync, { granted: false });
    vi.spyOn(chrome!.runtime, 'getURL').mockReturnValue('moz-extension://abc/');
    const access = menuPermissions();
    expect(await access.ask(4, { key: 'card.ivr', settings: { card: { ivr: true } } })).toBe('page');
    expect(api!.request).not.toHaveBeenCalled();
    expect(api!.contains).toHaveBeenCalledWith({ origins: [IVR_ORIGIN], data_collection: ['websiteContent'] });
    api!.contains.mockResolvedValue(true);
    expect(await access.ask(4, { key: 'card.ivr', settings: { card: { ivr: true } } })).toBe(true);
  });

  it('opens the settings page at the switch, and drops the note once it is on', async () => {
    let changed: (c: Record<string, unknown>, area: string) => void = () => {};
    const { sendMessage } = stubChrome(sync);
    chrome!.storage.onChanged.addListener = (cb) => void (changed = cb as typeof changed);
    sync[STORAGE_KEY] = { history: { enabled: false } };
    sendMessage.mockImplementation(async (...args: unknown[]) => ((args[0] as { ask?: boolean }).ask ? 'page' : false));
    await open();
    historySwitch().click();
    await flush();
    const note = () => shadow().querySelector('#sp-chat-history .perm-note');
    expect(historySwitch().checked).toBe(false);
    expect(note()!.textContent).toContain(PERMISSION_ON_PAGE);
    expect(note()!.querySelector('iframe')).toBeNull();
    note()!.querySelector('button')!.click();
    expect(sendMessage).toHaveBeenLastCalledWith({ type: 'open-page', page: 'options.html#chat/history' });
    sendMessage.mockResolvedValue(true);
    changed({ [STORAGE_KEY]: { newValue: { history: { enabled: true } } } }, 'sync');
    await flush();
    expect(historySwitch().checked).toBe(true);
    expect(note()?.textContent ?? '').not.toContain(PERMISSION_ON_PAGE);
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
