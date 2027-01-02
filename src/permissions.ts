// The optional permissions behind some switches. None is asked for at install: the settings page
// asks when the user switches a feature on or picks a source (`requestFor`, straight from the
// click), and gives back what nothing switched on needs any more (`releaseUnused`). Only the
// hosts of the source the user picked are asked for. The manifest builder (scripts/manifest.mjs)
// lists the same ones as optional; a test keeps the two in step.
import { ext } from './ext';
import type { Settings } from './settings';
import { BADGE_SETS, type BadgeSet } from './features/tools-settings';

export const HISTORY_ORIGIN = 'https://recent-messages.zneix.eu/*';
export const LOGS_GRANTED = 'cyextv:logs-granted';
export const LOGS_ORIGIN = 'https://logs.cyex.app/*';
/** Stamped in this device's storage to tell open tabs that access was granted. */
export const ACCESS_GRANTED_KEY = 'accessGranted';
export const CYEX_RESOLVER_ORIGIN = 'https://embed.cyex.app/*';
export const CHATTERINO_RESOLVER_ORIGIN = 'https://braize.pajlada.com/*';
export const TRANSLATE_ORIGIN = 'https://translate.googleapis.com/*';
// Deck tools: the user card's lookups and the extra badge sets (each list's own host).
export const IVR_ORIGIN = 'https://api.ivr.fi/*';
export const ROLES_ORIGIN = 'https://roles.tv/*';
export const FFZAP_ORIGIN = 'https://api.ffzap.com/*';
export const CHATSEN_ORIGIN = 'https://raw.githubusercontent.com/*';
export const DANKCHAT_ORIGIN = 'https://flxrs.com/*';
export const SATORINO_ORIGIN = 'https://satorino.satos.cc/*';
export const HOMIES_ORIGIN = 'https://chatterinohomies.com/*';
export const HOMIES_TEAM_ORIGIN = 'https://itzalex.github.io/*';
/** The hosts each extra badge set's lists come from. */
export const BADGE_SET_ORIGINS: Record<BadgeSet, string[]> = {
  ffzap: [FFZAP_ORIGIN],
  chatsen: [CHATSEN_ORIGIN],
  dankchat: [DANKCHAT_ORIGIN],
  satorino: [SATORINO_ORIGIN],
  homies: [HOMIES_ORIGIN, HOMIES_TEAM_ORIGIN],
};

/** Every optional host and API permission the extension may ask for. */
export const OPTIONAL_ORIGINS = [
  HISTORY_ORIGIN,
  LOGS_ORIGIN,
  CYEX_RESOLVER_ORIGIN,
  CHATTERINO_RESOLVER_ORIGIN,
  TRANSLATE_ORIGIN,
  // Deck tools.
  IVR_ORIGIN,
  ROLES_ORIGIN,
  FFZAP_ORIGIN,
  CHATSEN_ORIGIN,
  DANKCHAT_ORIGIN,
  HOMIES_ORIGIN,
  HOMIES_TEAM_ORIGIN,
  SATORINO_ORIGIN,
] as const;
export const OPTIONAL_PERMISSIONS = ['notifications'] as const;

/** The settings whose change can need a permission (the settings UI calls `requestFor` on these). */
export const PERMISSION_KEYS = [
  'shareEmoteCounts',
  'sevenPresence',
  'history.enabled',
  'history.fromLogs',
  'links.enabled',
  'links.resolver',
  'notify.mentions',
  'notify.live',
  'translate.enabled',
  'chat.usercardMessages',
  'chat.usercardLogs',
  'chat.usercardNames',
  // Deck tools.
  'card.ivr',
  'card.roles',
  'badgeSets.ffzap',
  'badgeSets.chatsen',
  'badgeSets.dankchat',
  'badgeSets.homies',
  'badgeSets.satorino',
  'alerts.bell',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export const needsPermission = (key: string): key is PermissionKey => (PERMISSION_KEYS as readonly string[]).includes(key);

/** The menu over a site asks the background (content scripts have no permissions API). */
export const HAS_PERMISSION_MESSAGE = 'has-permission';
export const INLINE_PERMISSION_MESSAGE = 'inline-permission';
/** `token`: a button of ours in the page may ask (Chrome). `page`: only the settings page can (Firefox). */
export type PermissionAnswer = boolean | { token: string } | 'page';
export const RELEASE_UNUSED_MESSAGE = 'release-unused';

export type Group = 'shareEmoteCounts' | 'sevenPresence' | 'history' | 'links' | 'notify' | 'translate' | 'usercard' | 'card' | 'badgeSets';
const groupOf = (key: PermissionKey): Group => {
  if (key.startsWith('chat.usercard')) return 'usercard';
  // The bell's pop-ups are desktop notifications like the others.
  if (key === 'alerts.bell') return 'notify';
  return key.split('.')[0] as Group;
};

/** Host and API permissions (the data consent is separate: `dataNeeds`). */
type Needs = { permissions: string[]; origins: string[] };

/** What one feature needs under `s` (nothing while it is off). */
export function groupNeeds(group: Group, s: Settings): Needs {
  const none = { permissions: [], origins: [] };
  switch (group) {
    case 'shareEmoteCounts':
    case 'sevenPresence':
      return none;
    case 'history':
      return s.history.enabled ? { permissions: [], origins: s.history.fromLogs ? [HISTORY_ORIGIN, LOGS_ORIGIN] : [HISTORY_ORIGIN] } : none;
    case 'links':
      // cyex's resolver hands what it has no card for to Chatterino's, so it needs both.
      return s.links.enabled ? { permissions: [], origins: s.links.resolver === 'cyex' ? [CYEX_RESOLVER_ORIGIN, CHATTERINO_RESOLVER_ORIGIN] : [CHATTERINO_RESOLVER_ORIGIN] } : none;
    case 'notify':
      return s.notify.mentions || s.notify.live || s.alerts.bell ? { permissions: ['notifications'], origins: [] } : none;
    case 'translate':
      return s.translate.enabled ? { permissions: [], origins: [TRANSLATE_ORIGIN] } : none;
    case 'usercard':
      if (!s.chat.usercardMessages) return none;
      return { permissions: [], origins: [
        ...(s.chat.usercardLogs === 'recent' ? [HISTORY_ORIGIN] : []),
        ...(s.chat.usercardLogs === 'twitch-logs' || s.chat.usercardNames ? [LOGS_ORIGIN] : []),
      ] };
    case 'card':
      // api.ivr.fi for the account, stream and sub facts; roles.tv for roles elsewhere.
      return { permissions: [], origins: [...(s.card.ivr ? [IVR_ORIGIN] : []), ...(s.card.roles ? [ROLES_ORIGIN] : [])] };
    case 'badgeSets':
      return { permissions: [], origins: BADGE_SETS.flatMap((b) => (s.badgeSets[b] ? BADGE_SET_ORIGINS[b] : [])) };
  }
}

/** The features that send what's on the page (a link, a message, a name, who you are) to another service. */
const CONTENT_GROUPS: readonly Group[] = ['shareEmoteCounts', 'sevenPresence', 'links', 'translate', 'usercard', 'card'];
/** Firefox's optional data category for that (scripts/manifest.mjs declares it). */
export const CONTENT_DATA = 'websiteContent';

/** Firefox's data consent a feature needs under `s`: website content while a content feature is on. */
export function dataNeeds(group: Group, s: Settings): string[] {
  // These two need no host of their own.
  if (group === 'shareEmoteCounts' || group === 'sevenPresence') return s[group] ? [CONTENT_DATA] : [];
  return CONTENT_GROUPS.includes(group) && groupNeeds(group, s).origins.length ? [CONTENT_DATA] : [];
}

/** Only Firefox has built-in data consent; Chrome refuses the unknown key. */
const firefox = () => {
  try {
    return ext().runtime.getURL('').startsWith('moz-extension:');
  } catch {
    return false;
  }
};

/** `p` plus, on Firefox, the data consent `group` needs under `s`. */
function withData(p: ExtPermissions, group: Group, s: Settings): ExtPermissions {
  const data = firefox() ? dataNeeds(group, s) : [];
  return data.length ? { ...p, data_collection: data } : p;
}

/** Everything `s` needs, all features together. */
export function allNeeds(s: Settings): Needs {
  const groups: Group[] = ['history', 'links', 'notify', 'translate', 'usercard', 'card', 'badgeSets'];
  const parts = groups.map((g) => groupNeeds(g, s));
  return { permissions: [...new Set(parts.flatMap((p) => p.permissions))], origins: [...new Set(parts.flatMap((p) => p.origins))] };
}

/** What the change of `key` to the settings `next` needs (that feature's whole set). */
export const needsFor = (key: PermissionKey, next: Settings) => groupNeeds(groupOf(key), next);

/**
 * `s` with only `key` left on among the switches that share its feature but not its hosts (the
 * badge sets, the card's lookups), so asking or checking for one never brings in another.
 */
export function only(key: PermissionKey, s: Settings): Settings {
  const [group, name] = key.split('.');
  if (group === 'badgeSets') return { ...s, badgeSets: Object.fromEntries(BADGE_SETS.map((b) => [b, b === name && s.badgeSets[b]])) as Settings['badgeSets'] };
  if (group === 'card') return { ...s, card: { ...s.card, ivr: key === 'card.ivr' && s.card.ivr, roles: key === 'card.roles' && s.card.roles } };
  return s;
}

/**
 * Whether `key` is on under `s` and needs access of its own. What only refines another switch
 * (a source, the gap filling) counts with the switch it belongs to.
 */
export function wantsAccess(key: PermissionKey, s: Settings): boolean {
  if (key === 'history.fromLogs' || key === 'links.resolver' || key === 'chat.usercardMessages') return false;
  if (key === 'chat.usercardLogs') return s.chat.usercardMessages && (s.chat.usercardLogs === 'recent' || s.chat.usercardLogs === 'twitch-logs');
  if (key === 'chat.usercardNames') return s.chat.usercardMessages && s.chat.usercardNames && !wantsAccess('chat.usercardLogs', s);
  const [group, name] = key.split('.') as [keyof Settings, string | undefined];
  const value: unknown = s[group];
  return (name ? (value as Record<string, unknown>)[name] : value) === true;
}

/** What `next` needs for `key`'s feature that `before` didn't: nothing when a change only takes away. */
export function addedFor(key: PermissionKey, before: Settings, next: Settings): Needs {
  const was = needsFor(key, before);
  const now = needsFor(key, next);
  return { permissions: now.permissions.filter((p) => !was.permissions.includes(p)), origins: now.origins.filter((o) => !was.origins.includes(o)) };
}

/**
 * Asks the browser for what `next` (the settings after the change of `key`) needs for that
 * feature. Call it straight from the switch's click or change handler, before any `await`:
 * browsers only show the prompt for a user gesture. Resolves to whether it is all granted now;
 * save the change only when it is (else put the switch back). Nothing needed: resolves true.
 */
export function requestFor(key: PermissionKey, next: Settings): Promise<boolean> {
  const want = permissionSpec(key, next);
  if (!want.permissions?.length && !want.origins?.length && !want.data_collection?.length) return Promise.resolve(true);
  const api = ext().permissions;
  if (!api) return Promise.resolve(false);
  return api.request(want).catch(() => false);
}

export function permissionSpec(key: PermissionKey, next: Settings): ExtPermissions {
  return withData(trim(needsFor(key, next)), groupOf(key), next);
}

/** Whether everything `s` needs for `key`'s feature is granted (the user can take it back in the browser). */
export async function hasFor(key: PermissionKey, s: Settings): Promise<boolean> {
  const want = permissionSpec(key, s);
  if (!want.permissions?.length && !want.origins?.length && !want.data_collection?.length) return true;
  const api = ext().permissions;
  if (!api) return false;
  return api.contains(want).catch(() => false);
}

/** Access for something already on changes no setting, so open tabs are told this way. */
export function announceAccess(): void {
  void ext().storage.local.set({ [ACCESS_GRANTED_KEY]: Date.now() }).catch(() => {});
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
  // Website content goes back with the last feature that sent it (Firefox only).
  const content = CONTENT_GROUPS.some((g) => dataNeeds(g, s).length);
  if (firefox() && !content) give.data_collection = [CONTENT_DATA];
  if (!api || (!give.permissions && !give.origins && !give.data_collection)) return;
  await api.remove(give).catch(() => false);
}

/**
 * Firefox's optional data categories for syncing favorite emotes (scripts/manifest.mjs declares
 * them): the sign-in to your cyex.tv account, and what you save as a favorite. Chrome has nothing
 * to ask, and sync needs no host or API permission.
 */
export const SYNC_DATA = ['authenticationInfo', 'websiteActivity'];

/**
 * Asks for the data consent sync needs. Call it straight from the connect click, before any
 * `await`. Resolves false when refused, or on Firefox where this page can't ask.
 */
export function askForSync(): Promise<boolean> {
  if (!firefox()) return Promise.resolve(true);
  const api = ext().permissions;
  if (!api) return Promise.resolve(false);
  return api.request({ data_collection: [...SYNC_DATA] }).catch(() => false);
}

/** Whether that consent is still there (it can be taken back in the browser). Not for content scripts. */
export async function hasSync(): Promise<boolean> {
  if (!firefox()) return true;
  const api = ext().permissions;
  if (!api) return false;
  return api.contains({ data_collection: [...SYNC_DATA] }).catch(() => false);
}

/** Gives the consent back on disconnect. Never throws. */
export async function releaseSync(): Promise<void> {
  if (!firefox()) return;
  await ext().permissions?.remove({ data_collection: [...SYNC_DATA] }).catch(() => false);
}

function trim(p: ExtPermissions): ExtPermissions {
  return { ...(p.permissions?.length ? { permissions: [...p.permissions] } : {}), ...(p.origins?.length ? { origins: [...p.origins] } : {}) };
}
