// What is remembered about messages by their own ID. Kick takes rows out of the page and makes them
// anew (with a full list all of them, on every message), so nothing kept on or by the element lasts
// there. Sites without IDs on their lines (Twitch keeps its elements) simply never find anything.
import type { Site } from '../sites/index';

/** The message's own ID, where the site has one on its lines. */
export const idOf = (site: Site, message: Element): string | null => site.sent?.(message)?.id ?? null;

/** A map by message ID that forgets the oldest past `max`. */
export class ById<T> {
  private readonly all = new Map<string, T>();
  constructor(private readonly max: number) {}

  get size(): number {
    return this.all.size;
  }

  get(id: string | null | undefined): T | undefined {
    return id ? this.all.get(id) : undefined;
  }

  set(id: string | null | undefined, value: T): void {
    if (!id) return;
    this.all.set(id, value);
    if (this.all.size > this.max) this.all.delete(this.all.keys().next().value!);
  }

  delete(id: string | null | undefined): void {
    if (id) this.all.delete(id);
  }

  clear(): void {
    this.all.clear();
  }
}
