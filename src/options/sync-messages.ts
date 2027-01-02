// What the extension's pages, the menu over a site and the background say to each other about
// favorites sync. Kept small: the content script bundles it.
import type { Problem } from '../background/account';
import type { SyncState } from '../background/favorites-sync';

export const SYNC_MESSAGE = 'favorites-sync';
/** `false` in this device's storage: the line in the emote menu was dismissed. */
export const SYNC_HINT_KEY = 'favoritesSyncHint';
/** Where the settings block is on the settings page. */
export const SYNC_PAGE = 'options.html#writing/emote-menu';

/** `status` and `refresh` come from anywhere in the extension; the others from its popup and settings page only. */
export type SyncAction = 'status' | 'refresh' | 'connect' | 'cancel' | 'disconnect' | 'choose' | 'restore' | 'dismiss';
export type SyncMessage = { type: typeof SYNC_MESSAGE; action: SyncAction; choice?: 'theirs' | 'add' };

/** Holds no token and no device code. `code` goes to the extension's own pages only. */
export type SyncView = SyncState & {
  count: number;
  /** When the account's list was last read (ms); 0: not yet. */
  lastSync: number;
  code?: string;
  problem?: Problem;
  /** False: the browser's consent for sending the list was taken back. */
  consent: boolean;
  /** Only in the answer to `disconnect`: false when cyex.tv may still list the session. */
  signedOut?: boolean;
};

export const isView = (v: unknown): v is SyncView => typeof v === 'object' && v !== null && typeof (v as SyncView).phase === 'string';
