// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.twitch.tv/lirik"}
// The settings menu over Twitch: on "System" it has the site's own theme, not the device's.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MENU_ID, openMenu, resetMenuForTests } from '../src/menu/index';
import { CATEGORIES } from '../src/options/schema';
import { STORAGE_KEY } from '../src/settings';

const root = document.documentElement;
const theme = () => document.getElementById(MENU_ID)!.shadowRoot!.querySelector<HTMLElement>('.cx')!.dataset.theme;
const tick = () => new Promise((r) => setTimeout(r, 0));

let changed: (changes: Record<string, unknown>, area: string) => void;

function start(settings: object, osLight: boolean) {
  const area = (d: Record<string, unknown>) => ({ get: async (k: unknown) => (typeof k === 'string' && k in d ? { [k]: d[k] } : {}), set: async () => {} });
  vi.stubGlobal('chrome', {
    runtime: { id: 'x', getURL: (p: string) => p, getManifest: () => ({ version: '0.1.0' }), sendMessage: async () => undefined, onMessage: { addListener() {} } },
    storage: { sync: area({ [STORAGE_KEY]: settings }), local: area({}), onChanged: { addListener: (f: typeof changed) => void (changed = f) } },
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('light') && osLight, addEventListener() {} }));
}

beforeEach(() => resetMenuForTests());
afterEach(() => {
  resetMenuForTests();
  root.className = '';
  vi.unstubAllGlobals();
});

it('is light on light Twitch while the device is dark, and follows a switch while it is open', async () => {
  root.className = 'tw-root--theme-light';
  start({ theme: 'system' }, false);
  await openMenu();
  expect(theme()).toBe('light');
  root.className = 'tw-root--theme-dark';
  await tick();
  expect(theme()).toBe('dark');
});

it('keeps a theme that was picked, whatever Twitch has', async () => {
  root.className = 'tw-root--theme-light';
  start({ theme: 'dark' }, true);
  await openMenu();
  expect(theme()).toBe('dark');
});

it('takes on corners picked somewhere else while it is open', async () => {
  start({}, false);
  await openMenu();
  const cx = document.getElementById(MENU_ID)!.shadowRoot!.querySelector<HTMLElement>('.cx')!;
  expect(cx.dataset.corners).toBe('rounded');
  changed({ [STORAGE_KEY]: { newValue: { corners: 'sharp' } } }, 'sync');
  expect(cx.dataset.corners).toBe('sharp');
});

it('says so at the setting', () => {
  const item = CATEGORIES.flatMap((c) => c.pages).flatMap((p) => p.sections).flatMap((s) => s.items).find((i) => 'key' in i && i.key === 'theme') as { hint: string };
  expect(item.hint).toContain('System follows the site on Twitch and Kick');
});
