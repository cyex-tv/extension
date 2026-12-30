// Live cosmetics from cyex.tv's event socket (ADR 0005, 0015): the public `cosmetics` topic
// (`cosmetic.created/updated/deleted`) and one `user:<platform>:<id>` topic per chatter we asked
// about (`user.cosmetics_updated`). The socket is separate from the channel's set socket so a
// channel without cyex.tv emotes still gets cosmetics.
import type { Platform } from '../providers/types';
import { BusyTopics } from './busy';
import { type Handlers, LiveSocket, type SocketFactory } from './socket';
import { CYEXTV_EVENTS, mayHaveMissed, reconnectHint } from './sources';

/** The server allows 500 topics per connection; the oldest chatters are let go past this. */
export const MAX_USER_TOPICS = 400;
/** Event sets followed at once (chatters hold a handful each; the rest of the 500 topics are chatters'). */
export const MAX_SET_TOPICS = 60;
/** Topics per subscribe frame (a frame may be 16 KB, and 10 a second). */
const CHUNK = 100;
const SUBSCRIBE_DELAY_MS = 250;

type Frame = Record<string, unknown>;
const isFrame = (v: unknown): v is Frame => typeof v === 'object' && v !== null && !Array.isArray(v);

export type CosmeticsLiveHooks = {
  /** A dispatch of a cosmetics event: its `type` and `data`. */
  event(type: string, data: unknown): void;
  /** After a reconnect, a late first connection, a `resync`, or topics that were taken late: what we hold may be stale. */
  resync(): void;
};

export class CosmeticsLive {
  private socket: LiveSocket | null = null;
  private send: ((frame: unknown) => void) | null = null;
  /** Chatters' topics, oldest first. */
  private users = new Set<string>();
  private pending: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;
  /** Event sets' `set:` topics (ADR 0044), kept across reconnects. */
  private sets = new Set<string>();
  private busy = new BusyTopics(() => [...this.always(), ...this.followed()], (topics) => this.subscribe(topics), () => this.hooks.resync());

  constructor(
    private platform: Platform,
    private hooks: CosmeticsLiveHooks,
    private factory?: SocketFactory,
    /** Chat mode: also the `global` topic, and `personal.updated`, `global.set_changed` and `set.*` events are passed on. */
    private chat = false,
  ) {}

  private topic(id: string) {
    return `user:${this.platform}:${id}`;
  }

  private always(): string[] {
    return this.chat ? ['cosmetics', 'global'] : ['cosmetics'];
  }

  private followed(): string[] {
    return [...[...this.sets].map((id) => `set:${id}`), ...[...this.users].map((id) => this.topic(id))];
  }

  private handlers(): Handlers {
    const missed = mayHaveMissed();
    return {
      open: () => {
        this.send = null;
        this.connected = false;
      },
      closed: () => this.busy.clear(),
      frame: (data, send) => {
        if (!isFrame(data)) return;
        const d = isFrame(data.d) ? data.d : {};
        switch (data.op) {
          case 'hello': {
            this.send = send;
            this.connected = true;
            // The full subscription below includes users queued before hello.
            this.pending = [];
            send({ op: 'subscribe', d: { topics: this.always() } });
            this.subscribe(this.followed());
            if (missed()) this.hooks.resync();
            return typeof d.heartbeat_interval === 'number' ? d.heartbeat_interval * 3 + 5000 : undefined;
          }
          case 'ack':
            this.busy.ack(d);
            return;
          case 'reconnect':
            return reconnectHint(d.retry_in_ms);
          case 'heartbeat':
            send({ op: 'heartbeat', d: {} });
            return;
          case 'resync':
            this.hooks.resync();
            return;
          case 'dispatch': {
            const type = typeof d.type === 'string' ? d.type : '';
            const chatEvent = type === 'personal.updated' || type === 'global.set_changed' || type.startsWith('set.');
            if (type.startsWith('cosmetic.') || type === 'user.cosmetics_updated' || (this.chat && chatEvent)) this.hooks.event(type, d.data);
            return;
          }
        }
      },
    };
  }

  private subscribe(topics: string[]) {
    for (let i = 0; i < topics.length; i += CHUNK) this.send?.({ op: 'subscribe', d: { topics: topics.slice(i, i + CHUNK) } });
  }

  start() {
    if (this.socket) return;
    this.socket = new LiveSocket(CYEXTV_EVENTS, this.handlers(), this.factory);
    this.socket.start();
  }

  /** Follow these chatters' selections (platform user IDs); batched into few frames. */
  watchUsers(ids: string[]) {
    for (const id of ids) {
      if (!/^\d{1,20}$/.test(id) || this.users.has(id)) continue;
      this.users.add(id);
      this.pending.push(id);
    }
    if (this.users.size > MAX_USER_TOPICS) {
      const drop = [...this.users].slice(0, this.users.size - MAX_USER_TOPICS);
      for (const id of drop) this.users.delete(id);
      this.pending = this.pending.filter((id) => this.users.has(id));
      for (let i = 0; i < drop.length; i += CHUNK) {
        this.send?.({ op: 'unsubscribe', d: { topics: drop.slice(i, i + CHUNK).map((id) => this.topic(id)) } });
      }
    }
    if (this.pending.length && !this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        const batch = this.pending;
        this.pending = [];
        // Before the socket is up they're subscribed on `hello` with the rest.
        if (this.connected) this.subscribe(batch.map((id) => this.topic(id)));
      }, SUBSCRIBE_DELAY_MS);
    }
  }

  /** Follow these event sets' edits (`set:<id>` topics); sets no longer wanted are let go. */
  watchSets(ids: string[]) {
    const want = new Set(ids.filter((i) => /^[0-9A-Za-z_-]{1,40}$/.test(i)).slice(0, MAX_SET_TOPICS));
    const drop = [...this.sets].filter((i) => !want.has(i));
    const add = [...want].filter((i) => !this.sets.has(i));
    this.sets = want;
    if (!this.connected) return;
    for (let i = 0; i < drop.length; i += CHUNK) this.send?.({ op: 'unsubscribe', d: { topics: drop.slice(i, i + CHUNK).map((id) => `set:${id}`) } });
    this.subscribe(add.map((id) => `set:${id}`));
  }

  /** Forget every chatter (another channel's, or a stop). */
  clearUsers() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = [];
    this.users.clear();
  }

  stop() {
    this.clearUsers();
    this.socket?.stop();
    this.socket = null;
    this.send = null;
    this.connected = false;
  }
}
