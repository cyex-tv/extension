// What a feature had when it stopped. A settings change stops the app and starts a new one in the
// same tick: that start takes it over. With no such start (switched off, the channel disabled) it
// is dropped right after.
export class Handover<T> {
  private readonly left = new Set<{ state: T }>();

  /** In `stop()`: `drop` undoes what is still on the page, unless a start in this tick takes `state`. */
  leave(state: T, drop?: () => void): void {
    const mine = { state };
    this.left.add(mine);
    queueMicrotask(() => {
      if (this.left.delete(mine)) drop?.();
    });
  }

  /** In `start()`: what the run just before left, or null. */
  take(): T | null {
    const last = [...this.left].at(-1);
    this.left.clear();
    return last ? last.state : null;
  }
}
