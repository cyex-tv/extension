// "A followed channel went live", without a Twitch token of our own: Twitch's side bar already
// lists your followed channels that are live, for you, in the page. Every 30 seconds this reads
// that list; a channel that wasn't on it in the last 10 minutes is news. The first look only
// learns who is live. Needs a Twitch tab open and you signed in; the side bar may be hidden with
// "Hide on Twitch" (it is still drawn, only not shown). Several tabs notify once: the background
// keys a live alert by channel for 30 minutes.
import type { Feature, FeatureContext } from '../types';
import { NOTIFY_MESSAGE } from './mentions';
import { newlyLive } from './rules';
import { streamer } from '../streamer/state';

export const LIVE_POLL_MS = 30_000;

export function liveAlerts(): Feature {
  let timer: ReturnType<typeof setInterval> | null = null;
  const seen = new Map<string, number>();
  let primed = false;

  const look = (ctx: FeatureContext) => {
    const live = ctx.site.followedLive?.(ctx.doc);
    // Side bar not drawn yet (or signed out): try again next time, still unprimed.
    if (!live) return;
    const fresh = newlyLive(seen, live.map((l) => l.login), ctx.now(), primed);
    primed = true;
    if (streamer.hides('notifications')) return;
    for (const login of fresh) {
      const game = live.find((l) => l.login === login)?.game ?? '';
      void ctx.send?.({ type: NOTIFY_MESSAGE, request: { kind: 'live', platform: 'twitch', channel: login, text: game ? `Playing ${game}` : '' } }).catch(() => {});
    }
  };

  return {
    id: 'liveAlerts',
    // Streamer mode keeps these quiet too (checked on each look, so it can change while running).
    enabled: (s) => s.notify.live,
    start(ctx) {
      if (ctx.site.platform !== 'twitch' || !ctx.send || !ctx.site.followedLive) return;
      look(ctx);
      timer = setInterval(() => look(ctx), LIVE_POLL_MS);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
