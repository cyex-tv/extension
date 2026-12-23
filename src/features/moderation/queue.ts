// Sends mod commands one at a time, well under the site's limit. Twitch lets a mod send about 100
// commands in 30 seconds; we stay at 40 in any 30 seconds, with at least 350 ms between two (so
// the message box is empty again before the next one goes in). The rest waits its turn.

export type Timers = {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

const realTimers: Timers = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export const QUEUE_MAX = 40;
export const QUEUE_WINDOW_MS = 30_000;
export const QUEUE_GAP_MS = 350;

/** How a group of commands (one nuke, one undo) is getting on. */
export type Progress = { group: string; done: number; failed: number; total: number; waiting: number };

type Job = { text: string; group: string; done?: (ok: boolean) => void };

export class CommandQueue {
  private jobs: Job[] = [];
  private sent: number[] = [];
  private last = -Infinity;
  private timer: unknown = null;
  private groups = new Map<string, Progress>();

  constructor(
    /** Types and sends one command; false when it couldn't (no message box). */
    private send: (text: string) => boolean,
    private onProgress: (p: Progress) => void = () => {},
    private timers: Timers = realTimers,
    private max = QUEUE_MAX,
    private windowMs = QUEUE_WINDOW_MS,
    private gapMs = QUEUE_GAP_MS,
  ) {}

  /** Adds commands to the end; they go out as soon as the limit allows. `done`: for each, whether it went. */
  push(texts: string[], group = 'single', done?: (ok: boolean) => void): void {
    if (!texts.length) return;
    const p = this.groups.get(group) ?? { group, done: 0, failed: 0, total: 0, waiting: 0 };
    p.total += texts.length;
    p.waiting += texts.length;
    this.groups.set(group, p);
    for (const text of texts) this.jobs.push({ text, group, done });
    this.onProgress({ ...p });
    this.pump();
  }

  /** Drops what hasn't gone out yet (all of it, or one group's); returns how many. */
  cancel(group?: string): number {
    const before = this.jobs.length;
    this.jobs = group === undefined ? [] : this.jobs.filter((j) => j.group !== group);
    for (const p of this.groups.values()) {
      if (group !== undefined && p.group !== group) continue;
      p.total -= p.waiting;
      p.waiting = 0;
      this.onProgress({ ...p });
      this.groups.delete(p.group);
    }
    if (!this.jobs.length && this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    return before - this.jobs.length;
  }

  get waiting(): number {
    return this.jobs.length;
  }

  /** How long until the next command may go, in ms (0: now). */
  delay(): number {
    const now = this.timers.now();
    this.sent = this.sent.filter((t) => now - t < this.windowMs);
    const gap = this.last + this.gapMs - now;
    const full = this.sent.length >= this.max ? this.sent[0]! + this.windowMs - now : 0;
    return Math.max(0, gap, full);
  }

  private pump(): void {
    if (this.timer !== null || !this.jobs.length) return;
    const wait = this.delay();
    if (wait > 0) {
      this.timer = this.timers.set(() => {
        this.timer = null;
        this.pump();
      }, wait);
      return;
    }
    const job = this.jobs.shift()!;
    const now = this.timers.now();
    const ok = this.send(job.text);
    this.last = now;
    this.sent.push(now);
    const p = this.groups.get(job.group);
    if (p) {
      p.waiting--;
      if (ok) p.done++;
      else p.failed++;
      this.onProgress({ ...p });
      if (p.waiting === 0) this.groups.delete(job.group);
    }
    job.done?.(ok);
    this.pump();
  }

  stop(): void {
    this.jobs = [];
    this.groups.clear();
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }
}
