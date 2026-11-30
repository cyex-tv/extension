// Chat commands: the sites' own (for Tab completion after "/", mod ones only for mods) and your
// custom ones (`/name body`, expanded before sending, never sent as typed). A custom command
// can't take a site command's name, or /nuke's: those always mean what the site (or the mod
// tools) say.
import type { Platform } from '../../providers/types';
import type { CustomCommand } from './lists';

type SiteCommand = { name: string; mod: boolean };

const TWITCH: SiteCommand[] = [
  ...['me', 'color', 'mods', 'vips', 'block', 'unblock', 'w', 'help', 'user', 'disconnect', 'gift'].map((name) => ({ name, mod: false })),
  ...[
    'announce',
    'ban',
    'unban',
    'timeout',
    'untimeout',
    'warn',
    'delete',
    'clear',
    'slow',
    'slowoff',
    'followers',
    'followersoff',
    'subscribers',
    'subscribersoff',
    'emoteonly',
    'emoteonlyoff',
    'uniquechat',
    'uniquechatoff',
    'shoutout',
    'raid',
    'unraid',
    'marker',
    'commercial',
    'mod',
    'unmod',
    'vip',
    'unvip',
    'monitor',
    'unmonitor',
    'restrict',
    'unrestrict',
    'pin',
    'poll',
    'prediction',
    'shield',
    'shieldoff',
    'nuke',
  ].map((name) => ({ name, mod: true })),
];

const KICK: SiteCommand[] = [
  ...['ban', 'unban', 'timeout', 'slow', 'followonly', 'subonly', 'emoteonly', 'clear', 'poll', 'nuke'].map((name) => ({ name, mod: true })),
];

const LIST: Record<Platform, SiteCommand[]> = { twitch: TWITCH, kick: KICK };

/** The site's command names (and /nuke), which custom commands can't take. */
export function reservedNames(platform: Platform): Set<string> {
  return new Set(LIST[platform].map((c) => c.name));
}

/** `/name` for every command that can be offered here: the site's (mod ones for mods only), then yours. */
export function commandNames(platform: Platform, mod: boolean, custom: readonly CustomCommand[]): string[] {
  const site = LIST[platform].filter((c) => mod || !c.mod).map((c) => `/${c.name}`);
  const reserved = reservedNames(platform);
  const mine = custom.filter((c) => !reserved.has(c.name)).map((c) => `/${c.name}`);
  return [...new Set([...site, ...mine])];
}

/** What the box holds, read as a command: `/name` and its words; null when it isn't one. */
export function parseTyped(text: string): { name: string; args: string[] } | null {
  const m = /^\/([a-z0-9_-]{1,25})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m) return null;
  return { name: m[1]!.toLowerCase(), args: (m[2] ?? '').split(/\s+/).filter(Boolean) };
}

export type CommandVars = { user: string; channel: string; args: readonly string[] };

/** A body with its variables filled in: {user}, {channel}, {1} to {9}. Unknown ones stay as typed; missing words are empty. */
export function expandBody(body: string, vars: CommandVars): string {
  return body
    .replace(/\{(user|channel|[1-9])\}/g, (_, k: string) => (k === 'user' ? vars.user : k === 'channel' ? vars.channel : (vars.args[Number(k) - 1] ?? '')))
    .replace(/\s+/g, ' ')
    .trim();
}

/** The custom command the box holds, expanded; null when it holds none of yours. */
export function expandTyped(text: string, platform: Platform, custom: readonly CustomCommand[], vars: Omit<CommandVars, 'args'>): string | null {
  const typed = parseTyped(text);
  if (!typed || reservedNames(platform).has(typed.name)) return null;
  const c = custom.find((x) => x.name === typed.name);
  return c ? expandBody(c.body, { ...vars, args: typed.args }) : null;
}
