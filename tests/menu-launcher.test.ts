// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { listenForMenu, openFromToolbar, SHOW_MENU } from '../src/menu/launcher';
import { pageOf } from '../src/options/schema';
import { PERMISSION_KEYS } from '../src/permissions';

function setup() {
  const sendMessage = vi.fn();
  const addListener = vi.fn();
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  vi.stubGlobal('chrome', { runtime: { id: 'ours', onMessage: { addListener } }, tabs: { sendMessage } });
  return { sendMessage, addListener, close, opener: document.createElement('button'), local: vi.fn(async () => {}) };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('can reach every optional permission control from the shared menu', () => {
  for (const key of PERMISSION_KEYS) expect(pageOf(key), key).toBeTruthy();
});

it('closes the toolbar only after the site opens the menu', async () => {
  const { sendMessage, close, opener, local } = setup();
  sendMessage.mockResolvedValue(true);
  await openFromToolbar(5, opener, local);
  expect(sendMessage).toHaveBeenCalledWith(5, { type: SHOW_MENU });
  expect(close).toHaveBeenCalledOnce();
  expect(local).not.toHaveBeenCalled();
});

it('keeps settings in the popup off-site and when a tab needs a refresh', async () => {
  const { sendMessage, close, opener, local } = setup();
  await openFromToolbar(undefined, opener, local);
  expect(sendMessage).not.toHaveBeenCalled();
  sendMessage.mockRejectedValueOnce(new Error('No receiver')).mockResolvedValueOnce(false);
  await openFromToolbar(5, opener, local);
  await openFromToolbar(5, opener, local);
  expect(local).toHaveBeenCalledTimes(3);
  expect(local).toHaveBeenCalledWith({ opener });
  expect(close).not.toHaveBeenCalled();
});

it('accepts only the extension’s menu command and reports load failures', async () => {
  const { addListener, local } = setup();
  listenForMenu(local);
  const receive = addListener.mock.calls[0]![0];
  const reply = vi.fn();
  expect(receive({ type: SHOW_MENU }, { id: 'other' }, reply)).toBe(false);
  expect(receive({ type: 'unrelated' }, { id: 'ours' }, reply)).toBe(false);
  expect(local).not.toHaveBeenCalled();
  expect(receive({ type: SHOW_MENU }, { id: 'ours' }, reply)).toBe(true);
  await Promise.resolve();
  expect(reply).toHaveBeenLastCalledWith(true);
  local.mockRejectedValueOnce(new Error('Unavailable'));
  receive({ type: SHOW_MENU }, { id: 'ours' }, reply);
  await Promise.resolve();
  expect(reply).toHaveBeenLastCalledWith(false);
});
