// Mod actions as the chat commands the sites already understand. Nothing here talks to an API:
// the text is typed into the site's own message box and sent like a message, so the site checks
// that you may do it, as it does when you type the command yourself. A command we can't build
// safely (an odd login, an id that isn't one, an action the site lacks) is null and never sent.
import type { Platform } from '../../providers/types';
import { MAX_TIMEOUT } from '../../settings';

/** Twitch logins; Kick usernames may also have a dash. */
const LOGIN: Record<Platform, RegExp> = { twitch: /^[a-z0-9_]{1,25}$/i, kick: /^[a-z0-9_-]{1,25}$/i };
/** Twitch message ids are UUIDs. */
export const MESSAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REASON_MAX = 200;

export type ChatMode = 'slow' | 'followers' | 'subscribers' | 'emoteonly' | 'uniquechat';

export type ModAction =
  | { kind: 'timeout'; login: string; seconds: number; reason?: string }
  | { kind: 'ban'; login: string; reason?: string }
  | { kind: 'unban'; login: string }
  | { kind: 'untimeout'; login: string }
  | { kind: 'warn'; login: string; reason: string }
  | { kind: 'delete'; id: string }
  /** `value`: seconds for slow mode, minutes for followers-only. */
  | { kind: 'mode'; mode: ChatMode; on: boolean; value?: number }
  | { kind: 'clear' }
  // Deck tools: roles (broadcaster, and lead mods for what Twitch lets them) and ad breaks (broadcaster).
  | { kind: 'mod' | 'unmod' | 'vip' | 'unvip'; login: string }
  | { kind: 'commercial'; seconds: number };

/** Ad break lengths Twitch's /commercial takes. */
export const COMMERCIAL_LENGTHS = [30, 60, 90, 120, 150, 180];

/** One line, no control characters, no leading command marks, at most 200 characters. */
export function cleanReason(reason: string | undefined): string {
  if (!reason) return '';
  // Control characters and line/paragraph separators become spaces.
  return reason.replace(new RegExp('[\\u0000-\\u001f\\u007f\\u2028\\u2029]+', 'g'), ' ').replace(/\s+/g, ' ').trim().replace(/^[/.]+/, '').trim().slice(0, REASON_MAX).trim();
}

export function validLogin(platform: Platform, login: string | null | undefined): login is string {
  return !!login && LOGIN[platform].test(login);
}

const SHORT: [number, string][] = [
  [604800, 'w'],
  [86400, 'd'],
  [3600, 'h'],
  [60, 'm'],
  [1, 's'],
];

/** 600 → "10m", 5400 → "1h 30m", 45 → "45s": at most two parts. Whole days that aren't whole weeks stay days ("30d"). */
export function formatDuration(seconds: number): string {
  let left = Math.max(0, Math.round(seconds));
  if (left === 0) return '0s';
  if (left % 86400 === 0 && left % 604800) return `${left / 86400}d`;
  const parts: string[] = [];
  for (const [size, unit] of SHORT) {
    if (left >= size && parts.length < 2) {
      parts.push(`${Math.floor(left / size)}${unit}`);
      left %= size;
    }
  }
  return parts.join(' ');
}

/** Minutes as Twitch's followers-only duration: the largest exact unit ("30m", "1h", "1d", "1w"). */
function followDuration(minutes: number): string {
  for (const [size, unit] of [
    [10080, 'w'],
    [1440, 'd'],
    [60, 'h'],
  ] as const)
    if (minutes >= size && minutes % size === 0) return `${minutes / size}${unit}`;
  return `${minutes}m`;
}

const withReason = (base: string, reason: string | undefined) => {
  const r = cleanReason(reason);
  return r ? `${base} ${r}` : base;
};

const seconds = (n: number) => Math.min(MAX_TIMEOUT, Math.max(1, Math.round(n)));

/** The length a timeout really gets, in seconds: Kick takes whole minutes. */
export const timeoutLength = (platform: Platform, n: number): number => (platform === 'kick' ? Math.ceil(seconds(n) / 60) * 60 : seconds(n));

function twitch(a: ModAction): string | null {
  switch (a.kind) {
    case 'timeout':
      return validLogin('twitch', a.login) && Number.isFinite(a.seconds) ? withReason(`/timeout ${a.login} ${seconds(a.seconds)}`, a.reason) : null;
    case 'ban':
      return validLogin('twitch', a.login) ? withReason(`/ban ${a.login}`, a.reason) : null;
    case 'unban':
      return validLogin('twitch', a.login) ? `/unban ${a.login}` : null;
    case 'untimeout':
      return validLogin('twitch', a.login) ? `/untimeout ${a.login}` : null;
    case 'warn': {
      // Twitch refuses a warning without a reason.
      const r = cleanReason(a.reason);
      return validLogin('twitch', a.login) && r ? `/warn ${a.login} ${r}` : null;
    }
    case 'delete':
      return MESSAGE_ID.test(a.id) ? `/delete ${a.id}` : null;
    case 'clear':
      return '/clear';
    case 'mod':
    case 'unmod':
    case 'vip':
    case 'unvip':
      return validLogin('twitch', a.login) ? `/${a.kind} ${a.login}` : null;
    case 'commercial':
      return COMMERCIAL_LENGTHS.includes(a.seconds) ? `/commercial ${a.seconds}` : null;
    case 'mode':
      switch (a.mode) {
        case 'slow':
          if (!a.on) return '/slowoff';
          return a.value && Number.isFinite(a.value) ? `/slow ${Math.min(1800, Math.max(1, Math.round(a.value)))}` : '/slow';
        case 'followers':
          if (!a.on) return '/followersoff';
          return `/followers ${followDuration(Math.max(0, Math.round(a.value ?? 0)))}`;
        case 'subscribers':
          return a.on ? '/subscribers' : '/subscribersoff';
        case 'emoteonly':
          return a.on ? '/emoteonly' : '/emoteonlyoff';
        case 'uniquechat':
          return a.on ? '/uniquechat' : '/uniquechatoff';
      }
  }
  return null;
}

// Kick's chat commands (as its own command list shows them): timeouts are in minutes, modes take
// on/off. Kick has no warn, delete-by-id or unique chat command.
function kick(a: ModAction): string | null {
  switch (a.kind) {
    case 'timeout':
      return validLogin('kick', a.login) && Number.isFinite(a.seconds) ? withReason(`/timeout ${a.login} ${timeoutLength('kick', a.seconds) / 60}`, a.reason) : null;
    case 'ban':
      return validLogin('kick', a.login) ? withReason(`/ban ${a.login}`, a.reason) : null;
    case 'unban':
    case 'untimeout':
      return validLogin('kick', a.login) ? `/unban ${a.login}` : null;
    case 'clear':
      return '/clear';
    case 'mode':
      switch (a.mode) {
        case 'slow':
          return a.on ? `/slow on${a.value ? ` ${Math.min(1800, Math.max(1, Math.round(a.value)))}` : ''}` : '/slow off';
        case 'followers':
          return a.on ? `/followonly on${a.value ? ` ${Math.round(a.value)}` : ''}` : '/followonly off';
        case 'subscribers':
          return a.on ? '/subonly on' : '/subonly off';
        case 'emoteonly':
          return a.on ? '/emoteonly on' : '/emoteonly off';
        case 'uniquechat':
          return null;
      }
      return null;
    case 'warn':
    case 'delete':
    case 'mod':
    case 'unmod':
    case 'vip':
    case 'unvip':
    case 'commercial':
      return null;
  }
}

/** The command for an action on a site, or null when it can't be built or the site has no such command. */
export function command(platform: Platform, action: ModAction): string | null {
  return platform === 'twitch' ? twitch(action) : kick(action);
}

/** Whether a site has the command at all (for which buttons to draw). */
export function supports(platform: Platform, kind: ModAction['kind'] | ChatMode | 'pin'): boolean {
  if (platform === 'twitch') return true;
  return !['warn', 'delete', 'uniquechat', 'mod', 'unmod', 'vip', 'unvip', 'commercial'].includes(kind);
}

/** What an action does, in a few words ("Time out 10m", "Ban"), for tooltips and notes. */
export function describe(a: ModAction): string {
  switch (a.kind) {
    case 'timeout':
      return `Time out ${formatDuration(a.seconds)}`;
    case 'ban':
      return 'Ban';
    case 'unban':
      return 'Unban';
    case 'untimeout':
      return 'Remove timeout';
    case 'warn':
      return 'Warn';
    case 'delete':
      return 'Delete message';
    case 'clear':
      return 'Clear chat';
    case 'mode':
      return `${MODE_LABEL[a.mode]} ${a.on ? 'on' : 'off'}`;
    case 'mod':
      return 'Mod';
    case 'unmod':
      return 'Unmod';
    case 'vip':
      return 'VIP';
    case 'unvip':
      return 'Remove VIP';
    case 'commercial':
      return `Ad break ${formatDuration(a.seconds)}`;
  }
}

/** The same with the person it is done to: "Ban: nora". */
export const describeWhom = (a: ModAction): string => ('login' in a ? `${describe(a)}: ${a.login}` : describe(a));

export const MODE_LABEL: Record<ChatMode, string> = {
  slow: 'Slow mode',
  followers: 'Followers-only',
  subscribers: 'Subscribers-only',
  emoteonly: 'Emote-only',
  uniquechat: 'Unique chat',
};
