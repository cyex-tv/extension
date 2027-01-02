// Favorites sync in the background: the account and the sync, woken together, and the messages
// the rest of the extension sends them.
import { ext } from '../ext';
import { FAVORITES_KEY } from '../features/composer/store';
import { hasSync, releaseSync } from '../permissions';
import { SYNC_MESSAGE, type SyncMessage, type SyncView } from '../options/sync-messages';
import * as account from './account';
import { BACKUP_KEY, SYNC_KEY, createFavoritesSync } from './favorites-sync';

type Sender = { id?: string; url?: string };

/** Call at the top level of the background. The answer is the message listener's part for sync. */
export function startFavoritesSync() {
  const api = ext();
  const local = api.storage.local;
  const sync = createFavoritesSync({
    local,
    changed: api.storage.onChanged,
    call: async <T>(query: string, variables: Record<string, unknown>, connection: number) =>
      (await hasSync())
        ? account.call<T>(query, variables, connection)
        : { ok: false as const, kind: 'error' as const, code: 'no_consent', connection: (await account.status()).connection },
    status: account.status,
    isCurrent: account.isCurrent,
  });
  account.onAccountChange(({ state }) => {
    void (state === 'connecting' ? sync.onConnecting() : state === 'connected' ? sync.onConnected() : sync.onDisconnected());
  });
  void account.resume().catch(() => {});
  void sync.start();
  (api.runtime as { onStartup?: { addListener(cb: () => void): void } }).onStartup?.addListener(() => void sync.refresh());

  async function view(own: boolean): Promise<SyncView> {
    const signIn = await account.status();
    const state = await sync.state();
    const stored = await local.get([SYNC_KEY, FAVORITES_KEY]);
    const favorites = stored[FAVORITES_KEY];
    const pulledAt = (stored[SYNC_KEY] as { pulledAt?: unknown } | undefined)?.pulledAt;
    return {
      ...state,
      // Content scripts have no use for the names. Not a secret from them: names and ids are in storage.local too,
      // which content scripts can read and websites can't.
      ...(own ? {} : { name: null, otherName: null }),
      count: Array.isArray(favorites) ? favorites.length : 0,
      lastSync: typeof pulledAt === 'number' ? pulledAt : 0,
      ...(own && signIn.code ? { code: signIn.code } : {}),
      ...(signIn.problem ? { problem: signIn.problem } : {}),
      consent: await hasSync(),
    };
  }

  async function act(m: SyncMessage, own: boolean): Promise<SyncView> {
    switch (m.action) {
      case 'refresh':
        // Not waited for: the answer is what is known now.
        void sync.refresh();
        break;
      case 'connect':
        await account.connect();
        await sync.onConnecting();
        break;
      case 'cancel':
        await account.cancel();
        await sync.onDisconnected();
        break;
      case 'disconnect': {
        const signedOut = await account.disconnect();
        await releaseSync();
        await sync.onDisconnected();
        return { ...(await view(own)), signedOut };
      }
      case 'choose':
        if (m.choice === 'theirs' || m.choice === 'add') await sync.chooseAccount(m.choice);
        break;
      case 'restore':
        await sync.restore();
        break;
      case 'dismiss':
        await local.set({ [BACKUP_KEY]: null });
        break;
    }
    return view(own);
  }

  return (message: unknown, sender: Sender, reply: (answer: unknown) => void): boolean => {
    const m = message as Partial<SyncMessage> | null;
    if (sender.id !== api.runtime.id || m?.type !== SYNC_MESSAGE) return false;
    // A content script's sender has the site's address.
    const own = ['popup.html', 'options.html'].some((page) => {
      const url = api.runtime.getURL(page);
      return sender.url === url || !!sender.url?.startsWith(`${url}#`) || !!sender.url?.startsWith(`${url}?`);
    });
    const known = m.action === 'status' || m.action === 'refresh' ||
      (own && ['connect', 'cancel', 'disconnect', 'choose', 'restore', 'dismiss'].includes(m.action as string));
    if (!known) return false;
    act(m as SyncMessage, own).then(reply, () => reply(null));
    return true;
  };
}
