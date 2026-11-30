// Twitch's notification bell as desktop notifications, without a token: the items themselves are
// only drawn while the bell's menu is open (and fetched by Twitch's own client with its token),
// so all the page tells us is the unread count on the bell. Every 30 seconds it is read; when it
// grows, one notification says how many are new, and a click goes to the Twitch tab. The first
// look only learns the count. Several tabs reading the same count notify once (the background).
import type { Feature, FeatureContext } from '../types';
import { NOTIFY_MESSAGE } from './mentions';
import { streamer } from '../streamer/state';

export const BELL_POLL_MS = 30_000;

/** How many are new since the last look (0: none, or the first look). */
export function bellRise(last: number | null, now: number): number {
  return last === null || now <= last ? 0 : now - last;
}

export function bellAlerts(): Feature {
  let timer: ReturnType<typeof setInterval> | null = null;
  let last: number | null = null;

  const look = (ctx: FeatureContext) => {
    const n = ctx.site.bellCount?.(ctx.doc);
    // The bell isn't drawn (signed out, still loading): try again next time.
    if (n === null || n === undefined) return;
    const rise = bellRise(last, n);
    last = n;
    if (!rise || streamer.hides('notifications')) return;
    void ctx.send?.({ type: NOTIFY_MESSAGE, request: { kind: 'bell', count: n } }).catch(() => {});
  };

  return {
    id: 'bellAlerts',
    enabled: (s) => s.alerts.bell,
    start(ctx) {
      if (ctx.site.platform !== 'twitch' || !ctx.send || !ctx.site.bellCount) return;
      last = null;
      look(ctx);
      timer = setInterval(() => look(ctx), BELL_POLL_MS);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
