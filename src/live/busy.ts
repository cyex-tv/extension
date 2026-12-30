// Topics cyex.tv's event service had no room for. While it is full it answers a `subscribe` with
// `busy` for what it didn't take, and forgets it: whoever wants the topics has to ask again.
import { arr, isObject } from '../providers/types';

/** The waits before asking again: 20 to 40 s, then twice as long each time, up to 5 minutes. Random, so that not everybody asks at once. */
const FIRST_MS = 40_000;
const LONGEST_MS = 5 * 60_000;

export class BusyTopics {
  /** Turned away, to be asked for once the wait is over. */
  private away = new Set<string>();
  /** Asked for again and not answered yet, and whether any was taken. */
  private asked = new Set<string>();
  private taken = false;
  private wait = FIRST_MS;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    /** The topics wanted now: one let go meanwhile isn't asked for again. */
    private wanted: () => Iterable<string>,
    private subscribe: (topics: string[]) => void,
    /** Some were taken after all, and what changed until then was missed. Once for each time we ask. */
    private missed: () => void,
  ) {}

  /** The body of an `ack`. */
  ack(d: Record<string, unknown>) {
    if (d.op !== 'subscribe') return;
    for (const topic of arr(d.topics) as string[]) {
      const again = this.asked.delete(topic);
      if (this.away.delete(topic) || again) this.taken = true;
    }
    for (const [topic, code] of Object.entries(isObject(d.errors) ? d.errors : {})) {
      this.asked.delete(topic);
      // Every other code is final.
      if (code === 'busy') this.away.add(topic);
      else this.away.delete(topic);
    }
    // Many topics are asked for in several frames, and each has its own answer.
    if (this.asked.size) return;
    if (this.taken) {
      this.taken = false;
      this.missed();
    }
    if (this.away.size) this.timer ??= setTimeout(() => this.again(), (this.wait * (1 + Math.random())) / 2);
    else this.wait = FIRST_MS;
  }

  private again() {
    this.timer = null;
    const wanted = new Set(this.wanted());
    this.asked = new Set([...this.away].filter((topic) => wanted.has(topic)));
    this.away.clear();
    this.wait = this.asked.size ? Math.min(LONGEST_MS, this.wait * 2) : FIRST_MS;
    if (this.asked.size) this.subscribe([...this.asked]);
  }

  /** The connection is gone: the next one asks for everything. */
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.away.clear();
    this.asked.clear();
    this.taken = false;
    this.wait = FIRST_MS;
  }
}
