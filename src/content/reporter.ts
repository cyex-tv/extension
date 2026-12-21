// A tab holds at most one rotating ticket. Standbys never inspect message bodies.
export const REPORT = 'cyextv-channel-totals';
type Send = (payload: unknown) => Promise<unknown>;
type Grant = { ticket?: string; retry?: number };

export class Reporter {
  private ticket?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private until = 0;
  private closed = false;
  private counts = new Map<string, number>();

  constructor(private send: Send, private channel: string, private ready: () => boolean) {
    this.schedule(1500);
  }
  get counting() { return !!this.until && !this.closed && Date.now() < this.until; }

  add(id: string) {
    const n = this.counts.get(id) ?? 0;
    if ((n || this.counts.size < 256) && n < 10000) this.counts.set(id, n + 1);
  }
  private schedule(ms: number) {
    if (!this.closed) this.timer = setTimeout(() => void this.poll(), ms);
  }
  private post(ticket?: string, leave = false) {
    const hits = ticket ? [...this.counts] : [];
    this.counts.clear();
    return this.send({ type: REPORT, channel: this.channel, ticket, leave, hits });
  }
  private async poll() {
    if (this.closed) return;
    const ticket = this.ticket;
    this.ticket = undefined;
    const start = Date.now();
    try {
      if (!this.ready()) {
        this.until = 0;
        if (ticket) await this.post(ticket, true);
        this.schedule(15000);
        return;
      }
      const grant = await this.post(ticket) as Grant | null;
      if (grant?.ticket) {
        if (this.closed) {
          await this.post(grant.ticket, true);
          return;
        }
        this.ticket = grant.ticket;
        this.until = start + 52000;
        this.schedule(22000);
        return;
      }
      this.until = 0;
      this.counts.clear();
      this.schedule((grant?.retry === 180 ? 180000 : 30000) + Math.random() * 7000);
    } catch {
      // Never replay an unacknowledged delta. The old lease will expire by itself.
      this.until = 0;
      this.counts.clear();
      this.schedule(55000 + Math.random() * 8000);
    }
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    if (this.ticket) void this.post(this.ticket, true).catch(() => {});
    this.ticket = undefined;
  }
}
