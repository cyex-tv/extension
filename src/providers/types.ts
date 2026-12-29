// What every emote provider hands the chat code, whatever its API looks like.
import { cheerDigits } from '../cheers';

export type ProviderId = 'cyextv' | '7tv' | 'bttv' | 'ffz';
export type Platform = 'twitch' | 'kick';
export type Scope = 'global' | 'channel' | 'personal';

/** One picture of an emote at a scale. `url` is absolute (https). */
export type EmoteImage = { scale: 1 | 2 | 3 | 4; url: string; width: number; height: number };

export type Emote = {
  provider: ProviderId;
  /** The provider's own ID. */
  id: string;
  /** What people type. */
  name: string;
  /** Drawn on top of the emote before it, not after. */
  zeroWidth: boolean;
  animated: boolean;
  /** Smallest first. At least one. */
  images: EmoteImage[];
  /** The first frame of an animated emote, for "animations off" (same scales). */
  stills?: EmoteImage[];
  /** Who made it, when the provider says. */
  owner?: string;
  addedAt?: number;
  addedBy?: string;
  /** 7TV gives only the ID of who added it; the name is looked up when the card asks (`adderName`). */
  adder?: string;
  /** The emote's own name, when the channel gave it another one. */
  original?: string;
  /** FFZ modifiers (flip, grow, hidden...), as FFZ's bit flags. */
  modifierFlags?: number;
  /** 7TV: the emote isn't listed (not reviewed for 7TV's public catalogue). */
  unlisted?: boolean;
  /** cyex.tv: the name of the earned event set this emote comes from (shown in the tooltip). */
  event?: string;
};

export type EmoteSet = {
  provider: ProviderId;
  scope: Scope;
  emotes: Emote[];
  /** The provider's ID for this set, for its live updates (7TV's emote set, cyex.tv's set). */
  setId?: string;
};

/** Twitch and Kick user and channel IDs are numeric. Anything else came from the page and never goes into a URL. */
export function isPlatformId(s: string): boolean {
  return /^\d{1,20}$/.test(s);
}

/** Fetches JSON from an allowed API host. Not found is `null`; anything else throws. */
export type FetchJson = (url: string, init?: { method?: 'GET' | 'POST'; body?: unknown; fresh?: boolean }) => Promise<unknown | null>;

export interface EmoteProvider {
  readonly id: ProviderId;
  /** Which platforms it has emotes for. */
  readonly platforms: readonly Platform[];
  global(fetch: FetchJson, fresh?: boolean): Promise<EmoteSet>;
  /** The channel's emotes; an empty set when the channel has none there. `fresh` skips the cache. */
  channel(fetch: FetchJson, platform: Platform, channelId: string, fresh?: boolean): Promise<EmoteSet>;
}

/** Thrown when an answer doesn't have the shape the provider documents. */
export class ShapeError extends Error {
  constructor(provider: ProviderId, what: string) {
    super(`${provider}: unexpected ${what}`);
  }
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** An emote's name as a list gives it, when it is one plain word that can't be read as a chat command ("/x", ".x"; "..." is fine) or as a cheer. */
export function emoteName(v: unknown): string | undefined {
  const name = str(v);
  return name && !/[\s\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069]|^\/|^\.\w/u.test(name) && cheerDigits(name) === null ? name : undefined;
}

/** `//cdn.example/x` or `http://…` as `https://…`. */
export function https(url: string): string {
  if (url.startsWith('//')) return `https:${url}`;
  return url.replace(/^http:\/\//, 'https://');
}
