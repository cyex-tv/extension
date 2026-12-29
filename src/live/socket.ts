// A JSON WebSocket that stays connected: it reconnects with a growing, jittered delay (1 s up to
// 60 s), and treats a silent connection as dead when no frame arrives within the provider's
// heartbeat window. The provider modules say what to send on open and what a frame means.

export type SocketLike = {
  readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};
export type SocketFactory = (url: string) => SocketLike;

export type Handlers = {
  /** Called on every (re)connect, before any frame. */
  open(send: (frame: unknown) => void): void;
  /** Called when a connection is gone, or given up by `stop`. */
  closed?(): void;
  /** Each JSON frame. Return a number to (re)set the silence limit in ms. */
  frame(data: unknown, send: (frame: unknown) => void): number | { reconnectIn: number } | void;
};

const OPEN = 1;
export const MIN_DELAY = 1000;
export const MAX_DELAY = 60_000;
/** Back online: the next try comes within this, spread out, unless one was made this recently. */
export const ONLINE_MS = 5000;

export class LiveSocket {
  private ws: SocketLike | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private silence = 90_000;
  private stopped = false;
  /** When the next try is due, when the last one was made, and whether the server chose the wait. */
  private due = 0;
  private tried = -Infinity;
  private told = false;

  constructor(
    private url: string,
    private handlers: Handlers,
    private factory: SocketFactory = (u) => new WebSocket(u) as unknown as SocketLike,
    private random: () => number = Math.random,
  ) {}

  start() {
    if (this.ws || this.retry) return;
    this.stopped = false;
    globalThis.addEventListener?.('online', this.online);
    this.connect();
  }

  /** The delay before reconnect attempt `n` (from 0): doubling from 1 s, capped at 60 s, ±20 %. */
  static delay(n: number, random: () => number = Math.random): number {
    const base = Math.min(MAX_DELAY, MIN_DELAY * 2 ** n);
    const jitter = random() * 0.4 - 0.2;
    // Reflect the excess at the ceiling so clients don't all retry at exactly 60 s.
    return Math.round(base * (1 + (base === MAX_DELAY ? -Math.abs(jitter) : jitter)));
  }

  private send = (frame: unknown) => {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(frame));
  };

  private arm() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.ws?.close(4000), this.silence);
  }

  private connect() {
    if (this.stopped) return;
    this.tried = Date.now();
    let ws: SocketLike;
    try {
      ws = this.factory(this.url);
    } catch {
      this.schedule();
      return;
    }
    this.ws = ws;
    let opened: number | undefined;
    let retryAfter = 0;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      opened = Date.now();
      this.arm();
      this.handlers.open(this.send);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.arm();
      let data: unknown;
      try {
        data = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const limit = this.handlers.frame(data, this.send);
      if (typeof limit === 'object') {
        retryAfter = limit.reconnectIn;
        this.reconnect();
      } else if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0 && limit <= 2_147_483_647) {
        this.silence = limit;
        this.arm();
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      if (this.watchdog) clearTimeout(this.watchdog);
      // An overloaded endpoint may accept an upgrade and immediately drop it.
      if (opened !== undefined && Date.now() - opened >= 30_000) this.attempt = 0;
      this.ws = null;
      this.handlers.closed?.();
      this.schedule(retryAfter);
    };
    ws.onerror = () => ws.close();
  }

  private schedule(retryAfter = 0) {
    if (this.stopped || this.retry) return;
    const wait = Math.max(retryAfter, LiveSocket.delay(this.attempt++, this.random));
    this.told = retryAfter > 0;
    this.wait(wait);
  }

  private wait(ms: number) {
    if (this.retry) clearTimeout(this.retry);
    this.due = Date.now() + ms;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.connect();
    }, ms);
  }

  /** The network is back: no need to sit out a long wait. The growing delay itself stays as it is. */
  private online = () => {
    if (!this.retry || this.told || Date.now() - this.tried < ONLINE_MS) return;
    const soon = Math.round(500 + this.random() * (ONLINE_MS - 500));
    if (Date.now() + soon < this.due) this.wait(soon);
  };

  /** Asks the server to start over now (it said so). */
  reconnect() {
    this.ws?.close(4001);
  }

  stop() {
    this.stopped = true;
    globalThis.removeEventListener?.('online', this.online);
    if (this.retry) clearTimeout(this.retry);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000);
    this.handlers.closed?.();
  }
}
