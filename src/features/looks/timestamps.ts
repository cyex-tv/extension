// Message times, formatted like cyex deck: 24h "09:05[:07]" or 12h "9:05[:07] pm".
import type { Clock } from '../../settings';
import type { Feature, FeatureContext } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(date: Date, clock: Clock, seconds: boolean): string {
  const m = pad(date.getMinutes());
  const s = seconds ? `:${pad(date.getSeconds())}` : '';
  if (clock === '24h') return `${pad(date.getHours())}:${m}${s}`;
  const h = date.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${m}${s} ${h < 12 ? 'am' : 'pm'}`;
}

/** `YYYY/MM/DD HH:mm:ss`, for the tooltip. */
export function fullTime(date: Date): string {
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** On the site's own time where ours is drawn: hidden, so a line never shows two. */
const SITE_TIME = 'data-cyextv-site-time';
const CSS = `.cyextv-time{color:color-mix(in srgb,currentColor 60%,transparent);font-variant-numeric:tabular-nums;margin-right:4px;white-space:nowrap;flex-shrink:0}[${SITE_TIME}]{display:none!important}`;

/**
 * The time a site printed on a line ("11:44 PM", "23:44", "9:05:07 am"), as today's date at that
 * time, and whether it had seconds; null when it isn't a time.
 */
export function readSiteTime(text: string, today: Date): { at: Date; seconds: boolean } | null {
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(text);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]), secs = Number(m[3] ?? 0);
  const half = m[4]?.toLowerCase();
  if (half ? hours < 1 || hours > 12 : hours > 23) return null;
  if (minutes > 59 || secs > 59) return null;
  if (half) hours = (hours % 12) + (half === 'p' ? 12 : 0);
  const at = new Date(today);
  at.setHours(hours, minutes, secs, 0);
  return { at, seconds: m[3] !== undefined };
}

/**
 * Whether the time a site printed on a line is an earlier minute than `now` (up to half a day, so
 * 23:59 read at 00:01 is earlier, not later).
 */
export function printedEarlier(text: string, now: Date): boolean {
  const t = readSiteTime(text, now)?.at;
  if (!t) return false;
  const behind = (now.getHours() * 60 + now.getMinutes() - t.getHours() * 60 - t.getMinutes() + 1440) % 1440;
  return behind > 0 && behind <= 720;
}

/** When a line was sent (ms), from the time the site printed on it: `now` unless that is an earlier minute. */
export function sentAt(text: string, now: number): number {
  const day = new Date(now);
  if (!printedEarlier(text, day)) return now;
  const at = readSiteTime(text, day)!.at;
  // Past midnight, 23:59 was yesterday.
  if (at.getTime() > now) at.setDate(at.getDate() - 1);
  return at.getTime();
}

export function timestamps(): Feature {
  let style: HTMLStyleElement | null = null;
  let ctx: FeatureContext | null = null;
  return {
    id: 'timestamps',
    enabled: (s) => s.chat.timestamps,
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-timestamps';
      style.textContent = CSS;
      c.doc.head.append(style);
    },
    message(message, info) {
      if (!ctx || message.querySelector('.cyextv-time')) return;
      const slot = ctx.site.timeSlot(message);
      if (!slot) return;
      // 0: a line from before we started. On Kick its time is the one Kick printed on it, redrawn
      // in our format so old and new lines read alike. (Twitch prints "9:05" with no am or pm.)
      const printed = info.at === 0 && !info.sent && ctx.site.platform === 'kick' ? readSiteTime(ctx.site.siteTime?.(message)?.textContent ?? '', new Date(ctx.now())) : null;
      if (info.at === 0 && !printed && !info.sent) return;
      // When it was sent, where the site says so: a line can be drawn long after.
      const at = printed?.at ?? new Date(info.sent ?? info.at);
      const span = ctx.doc.createElement('span');
      span.className = 'cyextv-time';
      span.textContent = formatTime(at, ctx.settings.chat.clock, ctx.settings.chat.seconds && (printed?.seconds ?? true));
      if (!printed) span.title = fullTime(at);
      slot.before(span);
      // The site's own time (its "Show timestamps" setting) goes while ours is there.
      ctx.site.siteTime?.(message)?.setAttribute(SITE_TIME, '');
    },
    stop() {
      style?.remove();
      style = null;
      ctx?.doc.querySelectorAll('.cyextv-time').forEach((e) => e.remove());
      ctx?.doc.querySelectorAll(`[${SITE_TIME}]`).forEach((e) => e.removeAttribute(SITE_TIME));
      ctx = null;
    },
  };
}
