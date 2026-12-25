// Desktop notifications, shown by the background for the content scripts (only it has the API,
// once the user granted "notifications"). The same alert from several tabs shows once: a mention
// is keyed by its channel, sender and text, a live alert by the channel, for 30 minutes. A click
// goes to the chat tab (mentions) or opens the channel (live). Chrome stops this script when it is
// idle, so where a click goes is in the notification's ID, and what was shown is in session storage.
import { CHANNEL_LOGIN, type NotifyRequest, readNotifyRequest } from '../features/notify/rules';

export const DEDUPE_MS = 30 * 60_000;
/** Tabs reading the same bell count within this long notify once. */
export const BELL_DEDUPE_MS = 60_000;
const KEEP_MAX = 300;

export const SHOWN_KEY = 'notificationsShown';

/** A notification's ID ends in where a click goes: `:open:<channel>` or `:tab:<tab>:<window>`. */
const OPEN = /:open:([a-z0-9_]{2,25})$/;
const TAB = /:tab:(\d+):(\d*)$/;

export type NotifyDeps = {
  api: () => ExtApi;
  now?: () => number;
};

export function createNotifier({ api, now = Date.now }: NotifyDeps) {
  const shown = new Map<string, number>();
  let listening = false;
  let seq = 0;
  const session = () => (api() as { storage?: { session?: ExtStorageArea } }).storage?.session;
  /** What was shown before this script was last stopped. */
  const ready = (async () => {
    const kept = (await session()?.get(SHOWN_KEY))?.[SHOWN_KEY];
    if (Array.isArray(kept)) for (const [key, at] of kept as [unknown, unknown][]) if (typeof key === 'string' && typeof at === 'number') shown.set(key, at);
  })().catch(() => {});

  const listen = () => {
    const n = api().notifications;
    if (listening || !n) return;
    listening = true;
    n.onClicked.addListener((id) => {
      void n.clear(id).catch(() => false);
      const open = OPEN.exec(id);
      const tab = TAB.exec(id);
      void (async () => {
        const a = api();
        if (open) await a.tabs.create({ url: `https://www.twitch.tv/${open[1]}` });
        else if (tab) {
          await a.tabs.update?.(Number(tab[1]), { active: true });
          if (tab[2]) await a.windows?.update(Number(tab[2]), { focused: true });
        }
      })().catch(() => {});
    });
  };
  // Granted before this background started: the API is there now.
  listen();

  return {
    listen,
    /** Shows the notification the content script asked for; false when it was refused or a repeat. */
    async show(raw: unknown, sender: ExtMessageSender): Promise<boolean> {
      const req: NotifyRequest | null = readNotifyRequest(raw);
      const n = api().notifications;
      if (!req || !n) return false;
      const granted = await api().permissions?.contains({ permissions: ['notifications'] }).catch(() => false);
      if (granted === false) return false;
      await ready;
      const key = req.kind === 'bell' ? `bell:${req.count}` : req.kind === 'live' ? `live:${req.channel}` : `${req.kind}:${req.platform}:${req.channel}:${req.login}:${req.text}`;
      const at = now();
      const last = shown.get(key);
      // The bell's count from several tabs at once shows once; a later rise to the same count shows again.
      if (last !== undefined && at - last < (req.kind === 'bell' ? BELL_DEDUPE_MS : DEDUPE_MS)) return false;
      shown.set(key, at);
      if (shown.size > KEEP_MAX) shown.delete(shown.keys().next().value as string);
      void session()?.set({ [SHOWN_KEY]: [...shown] }).catch(() => {});
      listen();
      const target = req.kind === 'live' && CHANNEL_LOGIN.test(req.channel) ? `:open:${req.channel}` : sender.tab?.id !== undefined ? `:tab:${sender.tab.id}:${sender.tab.windowId ?? ''}` : '';
      const id = `cyextv-${at}-${++seq}${target}`;
      // Firefox refuses contextMessage, so the site goes in the title.
      const where = req.kind === 'bell' || req.kind === 'live' ? '' : `${req.channel}${req.platform === 'kick' ? ' on Kick' : ''}`;
      const title =
        req.kind === 'bell'
          ? `${req.count} new on Twitch`
          : req.kind === 'live'
            ? `${req.channel} is live`
            : req.kind === 'highlight'
              ? `${req.login} in ${where}`
              : `${req.login} mentioned you in ${where}`;
      const message = req.kind === 'bell' ? 'Under the bell in Twitch’s top bar.' : req.kind === 'live' ? req.text || 'Live on Twitch now.' : req.text;
      try {
        await n.create(id, { type: 'basic', iconUrl: api().runtime.getURL('icons/128.png'), title, message });
        return true;
      } catch {
        return false;
      }
    },
  };
}
