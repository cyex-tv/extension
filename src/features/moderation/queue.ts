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

/** `entered`: Enter was pressed. `late`: the queue was stopped after that; only its outcome is still awaited. */
type Job = { text: string; group: string; done?: (ok: boolean) => void; entered?: true; late?: true };

export class CommandQueue {
  private jobs: Job[] = [];
  private sent: number[] = [];
  private last = -Infinity;
  private timer: unknown = null;
  private groups = new Map<string, Progress>();
  /** Typed, but not known to have gone out yet: the next one waits for it. */
  private going: Job | null = null;
  private after: (() => void)[] = [];

  constructor(
    /** Types and sends one command: whether it went, or nothing when `done` will say so (and `entered` that it can't be taken back). */
    private send: (text: string, done: (ok: boolean) => void, entered: () => void) => boolean | void,
    private onProgress: (p: Progress) => void = () => {},
    private timers: Timers = realTimers,
    private max = QUEUE_MAX,
    private windowMs = QUEUE_WINDOW_MS,
    private gapMs = QUEUE_GAP_MS,
  ) {}

  /** Adds commands to the end; they go out as soon as the limit allows. `done`: for each (by its place in `texts`), whether it went. */
  push(texts: string[], group = 'single', done?: (ok: boolean, i: number) => void): void {
    if (!texts.length) return;
    const p = this.groups.get(group) ?? { group, done: 0, failed: 0, total: 0, waiting: 0 };
    p.total += texts.length;
    p.waiting += texts.length;
    this.groups.set(group, p);
    texts.forEach((text, i) => this.jobs.push({ text, group, done: done && ((ok) => done(ok, i)) }));
    this.onProgress({ ...p });
    this.pump();
  }

  /** Drops what hasn't gone out yet (all of it, or one group's); returns how many. */
  cancel(group?: string): number {
    const dropped = this.jobs.filter((j) => group === undefined || j.group === group);
    this.jobs = this.jobs.filter((j) => !dropped.includes(j));
    for (const p of [...this.groups.values()]) {
      if (group !== undefined && p.group !== group) continue;
      // The one being typed now still goes out.
      const left = this.going?.group === p.group ? 1 : 0;
      p.total -= p.waiting - left;
      p.waiting = left;
      this.onProgress({ ...p });
      if (!left) this.groups.delete(p.group);
    }
    if (!this.jobs.length && this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    for (const j of dropped) j.done?.(false);
    return dropped.length;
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
    if (this.going || this.timer !== null || !this.jobs.length) return;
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
    this.going = job;
    this.last = now;
    this.sent.push(now);
    const ok = this.send(job.text, (ok) => this.settle(job, ok), () => void (job.entered = true));
    if (typeof ok === 'boolean') this.settle(job, ok);
  }

  private settle(job: Job, ok: boolean): void {
    if (job.late) {
      delete job.late;
      job.done?.(ok);
    }
    // Told already, or stopped since.
    if (this.going !== job) return;
    this.going = null;
    const p = this.groups.get(job.group);
    if (p) {
      p.waiting--;
      if (ok) p.done++;
      else p.failed++;
      this.onProgress({ ...p });
      if (p.waiting === 0) this.groups.delete(job.group);
    }
    job.done?.(ok);
    for (const fn of this.after.splice(0)) fn();
    this.pump();
  }

  /** Runs `fn` once the command being typed now, if any, is known to have gone or not. */
  settled(fn: () => void): void {
    if (this.going) this.after.push(fn);
    else fn();
  }

  /** Drops everything; each command that didn't go out is told so. One that was just entered still tells its outcome. */
  stop(): void {
    const dropped = this.going && !this.going.entered ? [this.going, ...this.jobs] : this.jobs;
    if (this.going?.entered) this.going.late = true;
    this.going = null;
    this.after = [];
    this.jobs = [];
    this.groups.clear();
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    for (const j of dropped) j.done?.(false);
  }
}
