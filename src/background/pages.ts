// What the menu over Twitch or Kick asks the background for, since a content script can't:
// whether an optional permission is already granted (`has-permission`, so a change that needs
// one saves right away instead of sending the user to the options page), giving back what the
// saved settings no longer use (`release-unused`, after a switch-off), and opening the options
// page at a setting. The last one reuses an options tab that is already open:
// `runtime.openOptionsPage()` focuses it (or opens one), then the page is told where to go. A
// content script can't list tabs, and `activeTab` doesn't cover other tabs, so the address goes
// by message; a page that is still loading asks for it once it's up (`options-route-pending`).
import { OPTIONS_DEEP_LINK, OPTIONS_ROUTE_MESSAGE } from '../menu/button';
import { hasFor, needsPermission, releaseUnused } from '../permissions';
import { type Settings, load, merge } from '../settings';

/** `has-permission`: only keys from src/permissions.ts; the settings go through `merge` first. Never throws. */
export async function answerHasPermission(m: { key?: unknown; settings?: unknown }, check: typeof hasFor = hasFor): Promise<boolean> {
  if (typeof m.key !== 'string' || !needsPermission(m.key)) return false;
  return check(m.key, merge(m.settings)).catch(() => false);
}

/** `release-unused`: reads the saved settings itself (nothing the asker says), then gives back the rest. Never throws. */
export async function releaseSaved(area: ExtStorageArea, release: (s: Settings) => Promise<void> = releaseUnused): Promise<void> {
  const s = await load(area).catch(() => null);
  if (s) await release(s).catch(() => {});
}

/** How long a route waits for an options page that is still loading. */
export const PENDING_MS = 30_000;

export function createOptionsOpener(deps: { openOptionsPage: () => Promise<void>; sendMessage: (m: unknown) => Promise<unknown>; now?: () => number }) {
  const now = deps.now ?? Date.now;
  let pending: { hash: string; at: number } | null = null;
  return {
    /** `page`: `options.html#category/page`; anything else is ignored. */
    async open(page: string): Promise<void> {
      if (!OPTIONS_DEEP_LINK.test(page)) return;
      const hash = page.slice(page.indexOf('#'));
      pending = { hash, at: now() };
      await deps.openOptionsPage().catch(() => {});
      // An options page already open takes it now; a new one asks when it has loaded.
      const taken = await deps.sendMessage({ type: OPTIONS_ROUTE_MESSAGE, hash }).catch(() => false);
      if (taken === true && pending?.hash === hash) pending = null;
    },
    /** The route a freshly opened options page should show, once. */
    take(): string | null {
      const p = pending;
      pending = null;
      return p && now() - p.at < PENDING_MS ? p.hash : null;
    },
  };
}
