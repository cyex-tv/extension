// Lists kept on this device (storage.local), because synced storage's 8 KB per item can't hold
// them: quick replies (20 phrases of 500 characters is 10 KB alone), custom commands and emote
// aliases. Each is checked when read, so a hand-edited or old value can't break chat. One store
// per list: the content script and the settings page each load their own and follow changes.
import { DEFAULT_ORDER } from '../../providers';
import type { ProviderId } from '../../providers/types';

export const QUICK_REPLIES_KEY = 'quickReplies';
export const COMMANDS_KEY = 'customCommands';
export const ALIASES_KEY = 'emoteAliases';
export const QUICK_MAX = 20;
export const QUICK_LENGTH = 500;
export const COMMANDS_MAX = 30;
export const COMMAND_BODY_MAX = 500;
export const ALIASES_MAX = 200;
export const ALIAS_LENGTH = 40;

export type CustomCommand = { name: string; body: string };
export type EmoteAlias = { provider: ProviderId; id: string; name: string; alias: string };

/** Command names: letters, digits, `_` and `-`, 1 to 25, lower case. */
export const COMMAND_NAME = /^[a-z0-9_-]{1,25}$/;
const EMOTE_ID = /^[\w-]{1,64}$/;
// Control characters (newlines too) would be sent as separate lines or not at all.
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f\\u2028\\u2029]+', 'g');
const line = (s: string, max: number) => s.replace(CONTROL, ' ').trim().slice(0, max).trim();

export function readQuickReplies(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const t = line(x, QUICK_LENGTH);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= QUICK_MAX) break;
  }
  return out;
}

export function readCommands(v: unknown): CustomCommand[] {
  if (!Array.isArray(v)) return [];
  const out: CustomCommand[] = [];
  for (const x of v) {
    if (typeof x !== 'object' || x === null) continue;
    const o = x as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim().replace(/^\//, '').toLowerCase() : '';
    const body = typeof o.body === 'string' ? line(o.body, COMMAND_BODY_MAX) : '';
    if (!COMMAND_NAME.test(name) || !body || out.some((c) => c.name === name)) continue;
    out.push({ name, body });
    if (out.length >= COMMANDS_MAX) break;
  }
  return out;
}

export function readAliases(v: unknown): EmoteAlias[] {
  if (!Array.isArray(v)) return [];
  const out: EmoteAlias[] = [];
  for (const x of v) {
    if (typeof x !== 'object' || x === null) continue;
    const o = x as Record<string, unknown>;
    const provider = DEFAULT_ORDER.find((p) => p === o.provider);
    const id = typeof o.id === 'string' && EMOTE_ID.test(o.id) ? o.id : '';
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 60) : '';
    // One word: an alias is matched like an emote name.
    const alias = typeof o.alias === 'string' ? o.alias.replace(/\s+/g, '').slice(0, ALIAS_LENGTH) : '';
    if (!provider || !id || !name || !alias || alias === name || out.some((a) => a.provider === provider && a.id === id)) continue;
    out.push({ provider, id, name, alias });
    if (out.length >= ALIASES_MAX) break;
  }
  return out;
}

/** One list on this device: loaded once, saved on change, listeners told. */
export class LocalList<T> {
  private items: T[] = [];
  private listeners = new Set<() => void>();
  private local: ExtStorageArea | null = null;

  constructor(
    readonly key: string,
    private read: (v: unknown) => T[],
  ) {}

  async load(local: ExtStorageArea | null): Promise<void> {
    this.local = local;
    if (!local) return;
    try {
      this.replace((await local.get(this.key))[this.key]);
    } catch {
      /* no storage: an empty list */
    }
  }

  /** Takes a new stored value (another tab or the settings page changed it). */
  replace(stored: unknown): void {
    this.items = this.read(stored);
    for (const l of this.listeners) l();
  }

  list(): T[] {
    return [...this.items];
  }

  async set(items: T[]): Promise<void> {
    this.items = this.read(items);
    for (const l of this.listeners) l();
    await this.local?.set({ [this.key]: this.items }).catch(() => {});
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export type LocalLists = {
  quickReplies: LocalList<string>;
  commands: LocalList<CustomCommand>;
  aliases: LocalList<EmoteAlias>;
};

export function makeLists(): LocalLists {
  return {
    quickReplies: new LocalList(QUICK_REPLIES_KEY, readQuickReplies),
    commands: new LocalList(COMMANDS_KEY, readCommands),
    aliases: new LocalList(ALIASES_KEY, readAliases),
  };
}

/** The content script's lists. */
export const localLists = makeLists();

/** Loads every list. */
export async function loadLists(lists: LocalLists, local: ExtStorageArea | null): Promise<void> {
  await Promise.all([lists.quickReplies.load(local), lists.commands.load(local), lists.aliases.load(local)]);
}

/** A storage change: the lists it touched take their new value. */
export function listsChanged(lists: LocalLists, changes: Record<string, ExtStorageChange>, area: string): void {
  if (area !== 'local') return;
  for (const l of [lists.quickReplies, lists.commands, lists.aliases] as LocalList<unknown>[]) if (l.key in changes) l.replace(changes[l.key]?.newValue);
}
