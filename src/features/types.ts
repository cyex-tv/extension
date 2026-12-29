// A chat feature: one setting group's behaviour, kept out of the app so each can be tested and
// switched on its own. The app gives every feature the same context and calls it for each chat
// message it sees; a feature never queries the page directly, only through the site adapter.
import type { EmoteIndex } from '../chat/index';
import type { FetchJson, ProviderId } from '../providers/types';
import type { Settings } from '../settings';
import type { Channel, Site } from '../sites/index';
import type { FeedPart } from '../sites/kick-feed';
import type { LineTime } from './highlights/match';

/** Another extension found on the page (the page script looks for them). */
export type Other = Extract<ProviderId, '7tv' | 'bttv' | 'ffz'>;

export type FeatureContext = {
  doc: Document;
  site: Site;
  settings: Settings;
  index: EmoteIndex;
  now: () => number;
  /** The channel shown, once known. */
  channel: () => Channel | null;
  /** Other emote extensions on the page. */
  others: () => Other[];
  /** Per-device storage (favourites, usage counts), or null outside the extension (tests). */
  local: ExtStorageArea | null;
  /** The background's fetch (allowed hosts only, with timeouts); absent in tests that don't need it. */
  fetch?: FetchJson;
  seedSeven?: (id: string, paint: import('../cosmetics/seventv').Paint | null, badge: import('../cosmetics/badges').Badge | null) => void;
  watchCardPaint?: (listener: (ids: string[]) => void) => () => void;
  cardPaint?: (id: string) => { name: string; source: string; css: import('../cosmetics/cyextv').PaintCss } | null;
  /** The font family a chatter's name shows in, once it has loaded; asking fetches it. */
  nameFont?: (id: string) => string | null;
  /** A message to the background (previews, notifications); absent outside the extension. */
  openUsercardSettings?: (key?: string) => void;
  send?: (message: unknown) => Promise<unknown>;
};

/** What the app knows about a message before features see it. */
export type MessageInfo = {
  /** Sender's platform user ID, once tagged. */
  sender: string | null;
  /** Sender's login, lower case. */
  login: string | null;
  /** The message text as typed (emotes as their names), read before emotes are drawn. */
  text: string;
  /** When the message first reached us (ms); 0 for lines already on the page at load. */
  at: number;
  // Only on a site that says so (Kick):
  /** The message's own ID. */
  id?: string;
  /** When it was sent (ms). */
  sent?: number;
  /** The line's message goes through `heard`: whatever alerts, counts or logs leaves the line alone. */
  told?: boolean;
  /** Deleted; `text` and `parts` are the words it had, as far as they are known. */
  deleted?: boolean;
  /** The words and the site's own emotes, as sent (only what `heard` gets, and deleted lines). */
  parts?: FeedPart[];
  /** `heard`: a feature earlier in the list highlights it. */
  taken?: boolean;
  /** What its regex rules have left of their time (highlights/match.ts). */
  time?: LineTime;
};

/** A message heard of, whether or not its line is ever drawn. */
export type HeardInfo = MessageInfo & { id: string; sent: number; badges: string[]; replyTo: string | null; name: string; color: string };

/** Whether a message came in while a run that started at `since` was on: not the backlog (at 0), nor a line judged again after a settings change. */
export const cameSince = (info: Pick<MessageInfo, 'at'>, since: number): boolean => info.at > 0 && info.at >= since;

export interface Feature {
  readonly id: string;
  /**
   * Extensions that already do this; with any of them on the page the feature stays off, unless
   * the user picked "Run alongside". Empty or absent: always runs.
   */
  readonly providedBy?: readonly Other[];
  /** Whether the user switched it on. */
  enabled(s: Settings): boolean;
  start?(ctx: FeatureContext): void;
  /** Before emotes are drawn. Returning `false` hides the message and skips the rest; `true` says the body's words were changed. */
  prepare?(message: Element, info: MessageInfo): boolean | void;
  /** After emotes and badges are drawn. */
  message?(message: Element, info: MessageInfo): void;
  /** The site wrote new words into a line seen before: what `message` does to words, never an alert or a count. */
  rewritten?(message: Element, info: MessageInfo): void;
  /**
   * Every message, once, on a site that hands over the ones it doesn't draw (Kick draws only the
   * rows near the view): alerts, counts and logs belong here there. There is no line to touch.
   * Returning `false` keeps it from the features after this one.
   */
  heard?(info: HeardInfo): boolean | void;
  /** `prepare`'s changes to the words of a message that has no line. */
  words?(text: string, info: MessageInfo): string;
  /** A message heard before was deleted. */
  unsaid?(info: HeardInfo): void;
  /** `message` for a line of a past broadcast's or clip's chat, which the others never see: for looks only. */
  replay?(message: Element): void;
  stop?(): void;
}

/** Whether a feature should run, given what's installed next to us. */
export function shouldRun(f: Feature, s: Settings, others: readonly string[]): boolean {
  if (!f.enabled(s)) return false;
  if (s.overrideOthers || !f.providedBy?.length) return true;
  return !f.providedBy.some((o) => others.includes(o));
}
