// The options page: the same settings menu as the dialog on Twitch and Kick, full page (no
// dialog chrome). The open view is kept in the address (`#highlights/words`), so a link or a
// reload lands on it; the page's earlier ids (`#usercard`, `#ignores`, `#about`) still work.
import { ext } from '../ext';
import { OPTIONS_PENDING_MESSAGE, OPTIONS_ROUTE_MESSAGE } from '../menu/button';
import { Menu, type Route } from '../menu/view';
import { useTheme } from '../ui/theme';
import { findCategory } from './schema';

export function routeFromHash(hash: string): Route {
  const [id, page] = hash.replace(/^#/, '').split('/');
  if (id === 'changelog') return { view: 'changelog' };
  const c = id ? findCategory(id) : undefined;
  if (!c) return { view: 'home' };
  return page && c.pages.some((p) => p.id === page) ? { view: 'category', id: c.id, page } : { view: 'category', id: c.id };
}

/** A route the background may send: a category and an optional sub-page, ids only. */
export const ROUTE_HASH = /^#[a-z0-9-]+(\/[a-z0-9-]+)?$/;

export function hashOf(r: Route): string {
  if (r.view === 'category') return `#${r.id}${r.page ? `/${r.page}` : ''}`;
  return `#${r.view}`;
}

async function main() {
  const api = ext();
  const menu = new Menu({
    doc: document,
    root: document,
    mode: 'page',
    storage: api.storage,
    version: typeof api.runtime.getManifest === 'function' ? api.runtime.getManifest().version : '',
    channel: () => null,
    openPage: (href) => void window.open(href, '_blank', 'noreferrer'),
    onRoute: (r) => history.replaceState(null, '', hashOf(r)),
    onTheme: (t, corners) => useTheme(document, t, corners),
  });
  (document.querySelector('#menu') ?? document.body).append(menu.element);
  document.body.append(menu.toastElement);
  // Another tab (or the popup, or the menu on a site) changed the settings: show them.
  api.storage.onChanged.addListener((changes, area) => menu.storageChanged(changes, area));
  document.querySelector('.skip')?.addEventListener('click', (e) => {
    e.preventDefault();
    menu.content.querySelector<HTMLElement>('h1')?.focus();
  });
  // Ctrl or Cmd+K finds a setting from anywhere on the page.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k' && !menu.element.contains(e.target as Node)) {
      e.preventDefault();
      menu.focusSearch();
    }
  });
  // The menu on a site sent us to a setting: this tab was open already (the background focused it), or just opened.
  api.runtime.onMessage?.addListener((message, sender, reply) => {
    const m = message as { type?: unknown; hash?: unknown } | null;
    if (sender.id !== api.runtime.id || m?.type !== OPTIONS_ROUTE_MESSAGE || typeof m.hash !== 'string' || !ROUTE_HASH.test(m.hash)) return false;
    menu.go(routeFromHash(m.hash), true);
    reply(true);
    return false;
  });
  const pending = await Promise.resolve(api.runtime.sendMessage?.({ type: OPTIONS_PENDING_MESSAGE })).catch(() => null);
  await menu.start(routeFromHash(typeof pending === 'string' && ROUTE_HASH.test(pending) ? pending : location.hash));
}

void main();
