// What the menu over Twitch or Kick asks the background for, since a content script can't:
// checking or requesting an optional permission (`has-permission`), giving back what the
// saved settings no longer use after a switch-off.
import { hasFor, needsPermission, permissionSpec, releaseUnused, type PermissionAnswer } from '../permissions';
import { ext } from '../ext';
import { type Settings, load, merge } from '../settings';

/** `has-permission`: only keys from src/permissions.ts; the settings go through `merge` first. Never throws. */
export async function answerHasPermission(m: { key?: unknown; settings?: unknown }, check: typeof hasFor = hasFor): Promise<boolean> {
  if (typeof m.key !== 'string' || !needsPermission(m.key)) return false;
  return check(m.key, merge(m.settings)).catch(() => false);
}

// A browser that won't forward the click needs a real extension button. Only
// that tab can claim its pending request, once. Never pass settings to the frame.
export function menuPermissions() {
  const pending = new Map<number, { token: string; spec: ExtPermissions; expires: number }>();
  return {
    async ask(tab: number, m: { key?: unknown; settings?: unknown }): Promise<PermissionAnswer> {
      const api = ext().permissions;
      if (!api || typeof m.key !== 'string' || !needsPermission(m.key)) return false;
      const spec = permissionSpec(m.key, merge(m.settings));
      pending.delete(tab);
      if (!spec.permissions?.length && !spec.origins?.length && !spec.data_collection?.length) return true;
      // Firefox prompts only for a click in a page of ours, and gives a frame of ours inside a
      // site no permissions API at all.
      if (ext().runtime.getURL('').startsWith('moz-extension:')) return (await api.contains(spec)) || 'page';
      // No await before request. A rejection can mean no user activation,
      // whereas a resolved false is a refusal and must never prompt again.
      try { return await api.request(spec); } catch { /* use the inline button */ }
      if (await api.contains(spec)) return true;
      const token = crypto.randomUUID();
      const expires = Date.now() + 60_000;
      for (const [id, item] of pending) if (item.expires <= Date.now()) pending.delete(id);
      pending.set(tab, { token, spec, expires });
      return { token };
    },
    take(tab: number, token: unknown) {
      const item = pending.get(tab);
      if (!item || item.token !== token) return null;
      pending.delete(tab);
      return item.expires > Date.now() ? item.spec : null;
    },
  };
}

/**
 * A 7TV presence post the user hasn't switched on or allowed: the switch syncs between devices, and Firefox can
 * take the data consent back, so it is checked again as it is sent. Never throws.
 */
export async function presenceRefused(request: { url?: unknown; method?: unknown }, area: ExtStorageArea, check: typeof hasFor = hasFor): Promise<boolean> {
  if (request.method !== 'POST' || typeof request.url !== 'string' || !/^https:\/\/7tv\.io\/v3\/users\/[A-Za-z0-9]+\/presences$/.test(request.url)) return false;
  const s = await load(area).catch(() => null);
  return !s?.sevenPresence || !(await check('sevenPresence', s).catch(() => false));
}

/** `release-unused`: reads the saved settings itself (nothing the asker says), then gives back the rest. Never throws. */
export async function releaseSaved(area: ExtStorageArea, release: (s: Settings) => Promise<void> = releaseUnused): Promise<void> {
  const s = await load(area).catch(() => null);
  if (s) await release(s).catch(() => {});
}
