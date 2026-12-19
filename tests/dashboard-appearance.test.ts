// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://dashboard.twitch.tv/u/example/partner"}
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.head.replaceChildren();
  document.body.replaceChildren();
});

it.each([false, true])('applies only the latest corner preference on a partner page (early change %s)', async early => {
  let resolve!: (data: object) => void;
  const initial = new Promise<object>(done => { resolve = done; });
  const addListener = vi.fn();
  vi.stubGlobal('browser', { storage: { sync: { get: () => initial }, onChanged: { addListener } } });
  await import('../src/content/appearance');
  const change = (value: unknown, area = 'sync') => addListener.mock.calls[0]![0]({ settings: { newValue: value } }, area);
  const sharp = { corners: 'sharp' };
  if (early) change(sharp);
  resolve({ settings: early ? {} : sharp });
  await initial;
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  expect(getComputedStyle(menu).borderRadius).toBe('3px');
  change(sharp);
  change({}, 'local');
  expect(document.querySelectorAll('style')).toHaveLength(1);
  change({});
  expect(getComputedStyle(menu).borderRadius).not.toBe('3px');
  change({ twitchColor: '#ab03fe', twitchAccent: true });
  expect(document.querySelector('style')?.textContent).toContain('--color-twitch-purple-9: #ab03fe');
  expect(getComputedStyle(menu).borderRadius).not.toBe('3px');
  change(sharp);
  expect(document.querySelector('style')?.textContent).not.toContain('#ab03fe');
  change(undefined);
  expect(document.querySelector('style')).toBeNull();
});
