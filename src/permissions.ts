// The optional permissions behind some switches. None is asked for at install: the settings page
// asks when the user switches a feature on or picks a source (`requestFor`, straight from the
// click), and gives back what nothing switched on needs any more (`releaseUnused`). Only the
// hosts of the source the user picked are asked for. The manifest builder (scripts/manifest.mjs)
// lists the same ones as optional; a test keeps the two in step.
import { ext } from './ext';
import type { Settings } from './settings';

export const HISTORY_ORIGIN = 'https://recent-messages.zneix.eu/*';
export const LOGS_ORIGIN = 'https://logs.cyex.app/*';
export const CYEX_RESOLVER_ORIGIN = 'https://embed.cyex.app/*';
export const CHATTERINO_RESOLVER_ORIGIN = 'https://braize.pajlada.com/*';
export const TRANSLATE_ORIGIN = 'https://translate.googleapis.com/*';

/** Every optional host and API permission the extension may ask for. */
export const OPTIONAL_ORIGINS = [HISTORY_ORIGIN, LOGS_ORIGIN, CYEX_RESOLVER_ORIGIN, CHATTERINO_RESOLVER_ORIGIN, TRANSLATE_ORIGIN] as const;
export const OPTIONAL_PERMISSIONS = ['notifications'] as const;

/** The settings whose change can need a permission (the settings UI calls `requestFor` on these). */
export const PERMISSION_KEYS = ['history.enabled', 'history.fromLogs', 'links.enabled', 'links.resolver', 'notify.mentions', 'notify.live', 'translate.enabled'] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export const needsPermission = (key: string): key is PermissionKey => (PERMISSION_KEYS as readonly string[]).includes(key);

type Group = 'history' | 'links' | 'notify' | 'translate';
const groupOf = (key: PermissionKey) => key.split('.')[0] as Group;

/** What one feature needs under `s` (nothing while it is off). */
export function groupNeeds(group: Group, s: Settings): Required<ExtPermissions> {
  const none = { permissions: [], origins: [] };
  switch (group) {
    case 'history':
      return s.history.enabled ? { permissions: [], origins: s.history.fromLogs ? [HISTORY_ORIGIN, LOGS_ORIGIN] : [HISTORY_ORIGIN] } : none;
    case 'links':
      // cyex's resolver hands what it has no card for to Chatterino's, so it needs both.
      return s.links.enabled ? { permissions: [], origins: s.links.resolver === 'cyex' ? [CYEX_RESOLVER_ORIGIN, CHATTERINO_RESOLVER_ORIGIN] : [CHATTERINO_RESOLVER_ORIGIN] } : none;
    case 'notify':
      return s.notify.mentions || s.notify.live ? { permissions: ['notifications'], origins: [] } : none;
    case 'translate':
      return s.translate.enabled ? { permissions: [], origins: [TRANSLATE_ORIGIN] } : none;
  }
}

/** Everything `s` needs, all features together. */
export function allNeeds(s: Settings): Required<ExtPermissions> {
  const groups: Group[] = ['history', 'links', 'notify', 'translate'];
  const parts = groups.map((g) => groupNeeds(g, s));
  return { permissions: [...new Set(parts.flatMap((p) => p.permissions))], origins: [...new Set(parts.flatMap((p) => p.origins))] };
}

/** What the change of `key` to the settings `next` needs (that feature's whole set). */
export const needsFor = (key: PermissionKey, next: Settings) => groupNeeds(groupOf(key), next);

/**
 * Asks the browser for what `next` (the settings after the change of `key`) needs for that
 * feature. Call it straight from the switch's click or change handler, before any `await`:
 * browsers only show the prompt for a user gesture. Resolves to whether it is all granted now;
 * save the change only when it is (else put the switch back). Nothing needed: resolves true.
 */
export function requestFor(key: PermissionKey, next: Settings): Promise<boolean> {
  const want = needsFor(key, next);
  if (!want.permissions.length && !want.origins.length) return Promise.resolve(true);
  const api = ext().permissions;
  if (!api) return Promise.resolve(false);
  return api.request(trim(want)).catch(() => false);
}

/** Whether everything `s` needs for `key`'s feature is granted (the user can take it back in the browser). */
export async function hasFor(key: PermissionKey, s: Settings): Promise<boolean> {
  const want = needsFor(key, s);
  if (!want.permissions.length && !want.origins.length) return true;
  const api = ext().permissions;
  if (!api) return false;
  return api.contains(trim(want)).catch(() => false);
}

/** The optional permissions `s` doesn't need. */
export function unused(s: Settings): ExtPermissions {
  const need = allNeeds(s);
  return trim({ permissions: OPTIONAL_PERMISSIONS.filter((p) => !need.permissions.includes(p)), origins: OPTIONAL_ORIGINS.filter((o) => !need.origins.includes(o)) });
}

/** Gives back every optional permission the saved settings `s` don't need. Never throws. */
export async function releaseUnused(s: Settings): Promise<void> {
  const api = ext().permissions;
  const give = unused(s);
  if (!api || (!give.permissions && !give.origins)) return;
  await api.remove(give).catch(() => false);
}

function trim(p: ExtPermissions): ExtPermissions {
  return { ...(p.permissions?.length ? { permissions: [...p.permissions] } : {}), ...(p.origins?.length ? { origins: [...p.origins] } : {}) };
}
