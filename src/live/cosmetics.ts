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
/** Shorter than the wait before a lookup (`FIRST_BATCH_MS`), so a chatter is followed by the time they are looked up. */
const SUBSCRIBE_DELAY_MS = 100;
/** After each frame about chatters the next batch waits this long: more than 10 a second end the connection. */
const FRAME_MS = 150;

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
  private self: string | null = null;
  /** The chatters the server has been asked to follow, on this connection. */
  private asked = new Set<string>();
  /** No frame about chatters before this time. */
  private paced = -Infinity;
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
            this.asked = new Set(this.users);
            this.paced = Date.now() + Math.ceil(this.users.size / CHUNK) * FRAME_MS;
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

  /** The viewer: followed for as long as the chat is open, whoever talks. */
  watchSelf(id: string) {
    this.self = id;
    this.watchUsers([id]);
  }

  follows(id: string): boolean {
    return this.users.has(id);
  }

  /** Follow these chatters' selections (platform user IDs); batched into few frames. Who talked last is let go last. */
  watchUsers(ids: string[]) {
    let changed = false;
    for (const id of ids) {
      if (!/^\d{1,20}$/.test(id)) continue;
      changed = !this.users.delete(id) || changed;
      this.users.add(id);
    }
    for (const id of this.users) {
      if (this.users.size <= MAX_USER_TOPICS) break;
      if (id !== this.self) this.users.delete(id);
    }
    // Before the socket is up they're subscribed on `hello` with the rest.
    if (changed && this.connected) this.timer ??= setTimeout(() => this.tell(), Math.max(SUBSCRIBE_DELAY_MS, this.paced - Date.now()));
  }

  /** Brings the server's list of chatters up to ours: first who is let go, so there is room for the new. */
  private tell() {
    this.timer = null;
    if (!this.connected) return;
    const drop = [...this.asked].filter((id) => !this.users.has(id));
    const add = [...this.users].filter((id) => !this.asked.has(id));
    this.asked = new Set(this.users);
    for (let i = 0; i < drop.length; i += CHUNK) this.send?.({ op: 'unsubscribe', d: { topics: drop.slice(i, i + CHUNK).map((id) => this.topic(id)) } });
    this.subscribe(add.map((id) => this.topic(id)));
    this.paced = Date.now() + (Math.ceil(drop.length / CHUNK) + Math.ceil(add.length / CHUNK)) * FRAME_MS;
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
