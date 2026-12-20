import { ext } from '../ext';
import type { OpenOptions } from './index';

export const SHOW_MENU = 'show-settings-menu';

/** Share the lazy menu bundle across content scripts, setup and the toolbar. */
export async function showMenu(options: OpenOptions = {}) {
  const menu = await import(/* @vite-ignore */ ext().runtime.getURL('menu.js')) as typeof import('./index');
  await menu.openMenu(options);
}

export function listenForMenu(open = showMenu) {
  const api = ext();
  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== api.runtime.id || (message as { type?: unknown })?.type !== SHOW_MENU) return false;
    open().then(() => reply(true), () => reply(false));
    return true;
  });
}

/** Only dismiss the toolbar once the active site's menu is actually visible. */
export async function openFromToolbar(tab: number | undefined, opener: HTMLElement, local = showMenu) {
  if (tab !== undefined) {
    const shown = await ext().tabs.sendMessage(tab, { type: SHOW_MENU }).catch(() => false);
    if (shown === true) return window.close();
  }
  await local({ opener });
}
