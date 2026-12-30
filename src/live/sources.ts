// Live updates from the providers that have them. Both only say "this channel's set changed";
// the app then reloads that provider's set, so the picture stays right whatever the change was.
//
// - cyex.tv: `wss://api.cyex.tv/v1/events` (ADR 0005): `hello` gives the heartbeat interval;
//   `subscribe` to `channel:<platform>:<id>` and `set:<id>`, answered by an `ack` that can turn
//   topics away (busy.ts); `dispatch` and `resync` mean reload; the client answers the server's
//   heartbeat.
// - 7TV: `wss://events.7tv.io/v3` (EventAPI v3): op 1 hello (heartbeat_interval), op 35
//   subscribe to `emote_set.update` for the channel's emote set, op 0 dispatch, op 2 heartbeat,
//   op 4 reconnect, op 7 end of stream.
import type { SeventvCosmetics } from '../cosmetics/seventv';
import type { Platform, ProviderId } from '../providers/types';
import { BusyTopics } from './busy';
import { type Handlers, LiveSocket, type SocketFactory } from './socket';
import { API_ORIGIN } from '../env';

export const CYEXTV_EVENTS = `${API_ORIGIN.replace(/^http/, 'ws')}/v1/events`;
export const SEVENTV_EVENTS = 'wss://events.7tv.io/v3';

/** A missed heartbeat or three means the connection is gone (ADR 0005); 7TV's the same. */
const silenceFor = (intervalMs: number) => intervalMs * 3 + 5000;

type Frame = Record<string, unknown>;
const isFrame = (v: unknown): v is Frame => typeof v === 'object' && v !== null;

/** ADR 0005 spreads reconnects across a deployment. Invalid hints use local backoff. */
export function reconnectHint(ms: unknown) {
  return { reconnectIn: typeof ms === 'number' && ms >= 0 && ms <= 15_000 ? ms : 0 };
}

/** Longer than this after loading, the first hello counts as late. */
const LATE_MS = 5000;

/**
 * Asked on each hello: whether changes may have been missed since the data was loaded. True after a
 * reconnect, and when the first connection only came up late.
 */
export function mayHaveMissed(): () => boolean {
  const since = Date.now();
  let connected = false;
  return () => {
    const missed = connected || Date.now() - since > LATE_MS;
    connected = true;
    return missed;
  };
}

export function cyextvHandlers(platform: Platform, channelId: string, setId: string | undefined, changed: () => void): Handlers {
  const missed = mayHaveMissed();
  const topics = [`channel:${platform}:${channelId}`, ...(setId ? [`set:${setId}`] : [])];
  let say: ((frame: unknown) => void) | null = null;
  const busy = new BusyTopics(() => topics, (again) => say?.({ op: 'subscribe', d: { topics: again } }), changed);
  return {
    open() {},
    closed: () => busy.clear(),
    frame(data, send) {
      if (!isFrame(data)) return;
      const d = isFrame(data.d) ? data.d : {};
      switch (data.op) {
        case 'hello': {
          say = send;
          send({ op: 'subscribe', d: { topics } });
          // A new subscription does not replay changes from the previous connection.
          if (missed()) changed();
          return typeof d.heartbeat_interval === 'number' ? silenceFor(d.heartbeat_interval) : undefined;
        }
        case 'ack':
          busy.ack(d);
          return;
        case 'reconnect':
          return reconnectHint(d.retry_in_ms);
        case 'heartbeat':
          send({ op: 'heartbeat', d: {} });
          return;
        case 'dispatch':
        case 'resync':
          changed();
          return;
      }
    },
  };
}

export type SeventvWatch = {
  session?: ((id: string) => void) | undefined;
  platform: Platform;
  channelId: string;
  /** The channel's emote set, when its emotes are wanted. */
  setId?: string | undefined;
  /** Where badges and paints go, when they're wanted. */
  cosmetics?: SeventvCosmetics | undefined;
  /** Called with the chatters whose badge or paint changed. */
  looks?: (userIds: string[]) => void;
};

export function seventvHandlers(w: SeventvWatch, changed: () => void, reconnect: () => void): Handlers {
  const missed = mayHaveMissed();
  return {
    open() {},
    frame(data, send) {
      if (!isFrame(data)) return;
      const d = isFrame(data.d) ? data.d : {};
      switch (data.op) {
        case 1: {
          if (w.setId) send({ op: 35, d: { type: 'emote_set.update', condition: { object_id: w.setId } } });
          if (missed() && w.setId) changed();
          if (w.cosmetics) {
            const condition = { ctx: 'channel', platform: w.platform.toUpperCase(), id: w.channelId };
            send({ op: 35, d: { type: 'cosmetic.*', condition } });
            send({ op: 35, d: { type: 'entitlement.*', condition } });
            if (typeof d.session_id === 'string') w.session?.(d.session_id);
          }
          return typeof d.heartbeat_interval === 'number' ? silenceFor(d.heartbeat_interval) : undefined;
        }
        case 0:
          if (d.type === 'emote_set.update') {
            // The cosmetics subscription also brings chatters' own sets; only the channel's counts.
            const body = isFrame(d.body) ? d.body : {};
            if (w.setId && body.id === w.setId) changed();
          }
          else if (w.cosmetics && typeof d.type === 'string' && /^(cosmetic|entitlement)\./.test(d.type)) {
            const who = w.cosmetics.handle(d);
            if (who.length) w.looks?.(who);
          }
          return;
        case 4:
        case 7:
          reconnect();
          return;
      }
    },
  };
}

/**
 * How long after the last change of a channel's set it is read again: a random time between the
 * two, as every viewer hears of it at once.
 */
export const RELOAD_MS = [1000, 5000] as const;

/** The sockets for one channel; `changed` is called (debounced) with the providers whose set changed. */
export class ChannelLive {
  private sockets: LiveSocket[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Providers whose set changed and isn't read yet. */
  private which = new Set<ProviderId>();

  constructor(private factory?: SocketFactory) {}

  watch(
    opts: {
      platform: Platform;
      channelId: string;
      cyextvSet?: string | undefined;
      seventvSet?: string | undefined;
      cyextv: boolean;
      seventv: boolean;
      seventvCosmetics?: SeventvCosmetics | undefined;
      session?: (id: string) => void;
      looks?: (userIds: string[]) => void;
      /** Changes heard of before this watch that still have to be read. */
      waiting?: ProviderId[];
    },
    changed: (providers: ProviderId[]) => void,
  ) {
    this.stop();
    // Several changes in a row (an editor adding ten emotes) reload once.
    let wait = 0;
    const soon = (id: ProviderId) => {
      this.which.add(id);
      if (this.timer) clearTimeout(this.timer);
      else wait = RELOAD_MS[0] + Math.random() * (RELOAD_MS[1] - RELOAD_MS[0]);
      this.timer = setTimeout(() => {
        this.timer = null;
        const ids = [...this.which];
        this.which.clear();
        changed(ids);
      }, wait);
    };
    opts.waiting?.forEach(soon);
    if (opts.cyextv) {
      this.sockets.push(new LiveSocket(CYEXTV_EVENTS, cyextvHandlers(opts.platform, opts.channelId, opts.cyextvSet, () => soon('cyextv')), this.factory));
    }
    const setId = opts.seventv ? opts.seventvSet : undefined;
    if (setId || opts.seventvCosmetics) {
      const w: SeventvWatch = { platform: opts.platform, channelId: opts.channelId, setId, cosmetics: opts.seventvCosmetics, session: opts.session, ...(opts.looks ? { looks: opts.looks } : {}) };
      const s: LiveSocket = new LiveSocket(SEVENTV_EVENTS, seventvHandlers(w, () => soon('7tv'), () => s.reconnect()), this.factory);
      this.sockets.push(s);
    }
    this.sockets.forEach((s) => s.start());
  }

  get count(): number {
    return this.sockets.length;
  }

  get waiting(): ProviderId[] {
    return [...this.which];
  }

  stop() {
    this.sockets.forEach((s) => s.stop());
    this.sockets = [];
    this.which.clear();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
