// One value kept on this device (storage.local): notes, hidden emotes, quick replies, commands,
// aliases. A change shows at once and is then written onto what storage holds when its turn comes,
// so another tab's changes stay. A change that can't be written is taken back, so nothing looks
// saved that isn't.
export class Stored<T> {
  /** What storage held when last read or written. */
  private saved: T;
  /** Changes shown but not written yet, oldest first. */
  private waiting: ((v: T) => T)[] = [];
  private shown: T;
  private listeners = new Set<() => void>();
  private local: ExtStorageArea | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly key: string,
    private read: (v: unknown) => T,
    /** Written along with the value (a version, say). */
    private along: Record<string, unknown> = {},
  ) {
    this.saved = this.shown = read(undefined);
  }

  get value(): T {
    return this.shown;
  }

  async load(local: ExtStorageArea | null, before?: (local: ExtStorageArea) => Promise<void>): Promise<void> {
    this.local = local;
    if (!local) return;
    try {
      await before?.(local);
      this.replace((await local.get(this.key))[this.key]);
    } catch {
      /* no storage: empty */
    }
  }

  /** Takes a new stored value (another tab or the settings page changed it), unwritten changes on top. */
  replace(stored: unknown): void {
    this.saved = this.read(stored);
    this.draw();
    this.tell();
  }

  /** Shows and saves a change; false when it couldn't be saved (and was taken back). */
  update(change: (v: T) => T): Promise<boolean> {
    this.waiting.push(change);
    this.draw();
    this.tell();
    const run = async (): Promise<boolean> => {
      const before = JSON.stringify(this.shown);
      let ok = true;
      try {
        // A read that fails refuses the change: written blind, it could wipe what is there.
        const base = this.local ? this.read((await this.local.get(this.key))[this.key]) : this.saved;
        const next = this.read(change(base));
        await this.local?.set({ [this.key]: next, ...this.along });
        this.saved = next;
      } catch {
        ok = false;
      }
      this.waiting = this.waiting.filter((c) => c !== change);
      this.draw();
      if (JSON.stringify(this.shown) !== before) this.tell();
      return ok;
    };
    const done = this.queue.then(run);
    this.queue = done;
    return done;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private draw() {
    this.shown = this.waiting.reduce((v, change) => this.read(change(v)), this.saved);
  }

  private tell() {
    for (const l of this.listeners) l();
  }
}

/** The change from the list `before` to `after`, for a list someone else may have changed since: their additions and removals stay. */
export function listChange<T>(before: readonly T[], after: readonly T[]): (now: T[]) => T[] {
  const id = (x: T) => JSON.stringify(x);
  const had = new Set(before.map(id));
  const have = new Set(after.map(id));
  return (now) => {
    const there = new Set(now.map(id));
    return [...after.filter((x) => there.has(id(x)) || !had.has(id(x))), ...now.filter((x) => !had.has(id(x)) && !have.has(id(x)))];
  };
}

/** Whether two entries with several fields differ in just one of them. */
function oneFieldApart(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
  return keys.length > 1 && keys.filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k])).length === 1;
}

/**
 * The change of one entry: `i` in `before`, the list as it was drawn. It is looked for in the list as
 * it is now, so an entry added or removed elsewhere meanwhile doesn't shift it; null removes it.
 */
export function entryChange<T>(before: readonly T[], i: number, change: (entry: T) => T | null): (now: T[]) => T[] {
  const drawn = before.map((x) => JSON.stringify(x));
  return (now) => {
    let at = now.findIndex((x) => JSON.stringify(x) === drawn[i]);
    // Another field of the same entry was saved first: it is still in its place, and only that field differs.
    if (at < 0 && now.length === before.length && oneFieldApart(before[i], now[i]) && !drawn.includes(JSON.stringify(now[i])) && now.every((x, j) => j === i || JSON.stringify(x) === drawn[j])) at = i;
    const next = change(at < 0 ? before[i]! : now[at]!);
    if (at < 0) return next === null ? now : [...now, next];
    return next === null ? now.filter((_, j) => j !== at) : now.map((x, j) => (j === at ? next : x));
  };
}
