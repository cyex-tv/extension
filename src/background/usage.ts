import { ext } from '../ext';
import { storeKey, today, updateBook, type RecordBook, type Hit } from '../usage';

type Request = { channel: string; action: string; hits?: Hit[]; since?: number };
/** The stored book; days that aren't days are left out, so a damaged one goes on counting. */
function readBook(v: unknown): RecordBook | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const book = v as RecordBook;
  const days: unknown[] = Array.isArray(book.days) ? book.days : [];
  return { ...book, days: days.filter((d): d is RecordBook['days'][number] => typeof d === 'object' && d !== null && typeof (d as { day?: unknown }).day === 'number' && Array.isArray((d as { hits?: unknown }).hits)) };
}

let queue = Promise.resolve();
export function usageRequest(m: Request, sender: ExtMessageSender, reply: (result: unknown) => void) {
  queue = queue.then(async () => {
    if (!/^(twitch|kick):\d{1,20}$/.test(m.channel)) return reply(null);
    const url = new URL(sender.url ?? sender.tab?.url ?? '');
    const dashboard = url.origin === 'https://cyex.tv' && /^\/me\/settings\/dashboard\/?$/.test(url.pathname);
    const origin = m.channel.startsWith('twitch:') ? 'https://www.twitch.tv' : 'https://kick.com';
    const key = storeKey(m.channel);
    const storage = ext().storage.local;
    const now = Date.now();
    let book = readBook((await storage.get(key))[key]);
    if (m.action === 'record') {
      if (url.origin !== origin || sender.tab?.id == null || !book || m.since !== book.since ||
          !Array.isArray(m.hits) || !updateBook(book, m.hits, sender.tab.id, now)) return reply(false);
      await storage.set({ [key]: book });
      return reply(true);
    }
    if (!dashboard) return reply(null);
    if (!book || m.action === 'clear') book = { since: 0, last: 0, days: [], enabled: false };
    book.days = book.days.filter((d) => d.day > today(now) - 30);
    if (m.action === 'start' && !book.enabled) {
      book.since = now;
      book.enabled = true;
    }
    if (m.action === 'pause') { book.enabled = false; book.last = 0; }
    if (m.action !== 'read') await storage.set({ [key]: book });
    reply({ enabled: book.enabled, last: book.last, days: book.days });
  }).catch(() => reply(null));
}
