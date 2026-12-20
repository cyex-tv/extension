// Local-only dashboard totals. No message text, viewer identifiers or account credentials.
export const USAGE = 'cyextv-usage-v1';
export const storeKey = (channel: string) => USAGE + ':' + channel;
export type Hit = { id: string; name: string; count: number };
type Day = { day: number; hits: Hit[] };
export type RecordBook = { since: number; last: number; enabled: boolean; days: Day[]; tab?: number };
export const today = (now: number) => Math.floor(now / 86400000);

export function updateBook(book: RecordBook, hits: Hit[], tab: number, now: number) {
  if (!book.enabled || (book.tab !== tab && book.last > now - 25000)) return false;
  book.tab = tab;
  book.last = now;
  const day = today(now);
  book.days = book.days.filter((d) => d.day > day - 30);
  if (!hits.length) return true;
  let row = book.days.find((d) => d.day === day);
  if (!row) book.days.push(row = { day, hits: [] });
  const counts = new Map(row.hits.map((h) => [h.id, h]));
  for (const h of hits) {
    if (!/^\d{1,20}$/.test(h.id) || typeof h.name !== 'string' || h.name.length > 200 ||
        !Number.isSafeInteger(h.count) || h.count < 1) continue;
    const previous = counts.get(h.id);
    if (previous) {
      previous.count += h.count;
      previous.name = h.name;
    } else if (counts.size < 2000) counts.set(h.id, { id: h.id, name: h.name, count: h.count });
  }
  row.hits = [...counts.values()];
  return true;
}
