// Favourites, usage counts and the menu's last tab, kept per device. Shared by Tab completion
// and the menu so both count into the same numbers.
import type { Emote } from '../../providers/types';

export const FAVORITES_KEY = 'emoteFavorites';
export const USAGE_KEY = 'emoteUsage';
export const TAB_KEY = 'emoteMenuTab';
export const USAGE_CAP = 500;
/** Whose list the favourites are (or are about to be), set by the background's sync. Missing: nothing to record. */
export const FAVORITES_FOR_KEY = 'favoritesFor';
/** Each favourite switched on or off is its own entry under this prefix, until the account has it. */
export const FAVORITE_OP = 'favOp:';
/** Counts up with every recorded change, across tabs. */
export const FAVORITE_OP_COUNT_KEY = 'favOpCount';

/** One change: `n` orders them, `at` settles two tabs that took the same number. */
export type FavoriteOp = { key: string; on: boolean; n: number; at: number; for: string };

const opEntries = (changes: Iterable<[string, boolean]>, stored: Record<string, unknown>): Record<string, unknown> => {
  const list = stored[FAVORITES_FOR_KEY];
  if (typeof list !== 'string') return {};
  const count = stored[FAVORITE_OP_COUNT_KEY];
  let n = typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? count : 0;
  const out: Record<string, unknown> = {};
  for (const [key, on] of changes) out[FAVORITE_OP + crypto.randomUUID()] = { key, on, n: ++n, at: Date.now(), for: list } satisfies FavoriteOp;
  return { ...out, [FAVORITE_OP_COUNT_KEY]: n };
};

export const emoteKey = (e: Pick<Emote, 'provider' | 'id'>) => `${e.provider}:${e.id}`;

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === 'string'))] : []);
const numbers = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number')) : {};

export class Store {
  favorites: string[] = [];
  usage: Record<string, number> = {};
  tab: string | null = null;
  /** Resolves once what was saved is read. */
  ready: Promise<void>;
  /** What changed here and isn't written yet: favourites on or off, and uses to add. */
  private marks = new Map<string, boolean>();
  private uses = new Map<string, number>();
  private writing = false;
  /** The write under way. */
  private busy: Promise<void> = Promise.resolve();

  constructor(private local: ExtStorageArea | null) {
    this.ready = local
      ? local.get([FAVORITES_KEY, USAGE_KEY, TAB_KEY]).then(
          (v) => {
            const fav = v[FAVORITES_KEY];
            if (Array.isArray(fav)) this.favorites = [...new Set([...this.favorites, ...strings(fav)])];
            for (const [key, on] of this.marks) this.mark(key, on);
            const use = v[USAGE_KEY];
            if (use && typeof use === 'object') {
              for (const [k, n] of Object.entries(use)) if (typeof n === 'number' && !(k in this.usage)) this.usage[k] = n;
            }
            if (typeof v[TAB_KEY] === 'string') this.tab ??= v[TAB_KEY];
          },
          () => undefined,
        )
      : Promise.resolve();
  }

  isFavorite(key: string): boolean {
    return this.favorites.includes(key);
  }

  toggleFavorite(key: string) {
    this.setFavorite(key, !this.isFavorite(key));
  }

  /** On or off as the user saw it, whatever another tab or device did to it meanwhile. */
  setFavorite(key: string, on: boolean) {
    this.mark(key, on);
    this.marks.delete(key);
    this.marks.set(key, on);
    void this.save();
  }

  count(key: string): number {
    return this.usage[key] ?? 0;
  }

  bump(key: string) {
    this.use(key, 1);
    this.uses.set(key, (this.uses.get(key) ?? 0) + 1);
    void this.save();
  }

  /** Another tab or page saved these: take them over, with what isn't written here yet on top. */
  changed(changes: Record<string, { newValue?: unknown }>) {
    if (FAVORITES_KEY in changes) this.favorites = strings(changes[FAVORITES_KEY]!.newValue);
    if (USAGE_KEY in changes) this.usage = numbers(changes[USAGE_KEY]!.newValue);
    for (const [key, on] of this.marks) this.mark(key, on);
    if (USAGE_KEY in changes) for (const [key, n] of this.uses) this.use(key, n);
  }

  private mark(key: string, on: boolean) {
    if (on !== this.isFavorite(key)) this.favorites = on ? [...this.favorites, key] : this.favorites.filter((k) => k !== key);
  }

  private use(key: string, n: number) {
    this.usage[key] = this.count(key) + n;
    const keys = Object.keys(this.usage);
    if (keys.length <= USAGE_CAP) return;
    // Forget the least used first, never the one just counted.
    const drop = keys.filter((k) => k !== key).sort((a, b) => this.usage[a]! - this.usage[b]!);
    for (const k of drop.slice(0, keys.length - USAGE_CAP)) delete this.usage[k];
  }

  /**
   * Replaces `cyextv:<old ULID>` keys with `cyextv:<Snowflake>` (map keys are upper-case ULIDs).
   * Counts add up, favourites keep their place, and what another tab saved meanwhile is read
   * first, so nothing is lost. Done again, it changes nothing.
   */
  async remapIds(map: ReadonlyMap<string, string>): Promise<void> {
    if (map.size === 0) return;
    // Not across a save under way, and a save asked for meanwhile comes after.
    while (this.writing) await this.busy;
    this.writing = true;
    this.busy = this.remap(map).finally(() => {
      this.writing = false;
    });
    try {
      await this.busy;
    } finally {
      void this.save();
    }
  }

  private async remap(map: ReadonlyMap<string, string>): Promise<void> {
    let stored: Record<string, unknown> = {};
    if (this.local) {
      // What can't be read isn't written over: the next run tries again.
      stored = await this.local.get([FAVORITES_KEY, USAGE_KEY, FAVORITES_FOR_KEY, FAVORITE_OP_COUNT_KEY]);
      this.favorites = strings(stored[FAVORITES_KEY]);
      for (const [key, on] of this.marks) this.mark(key, on);
      const use = stored[USAGE_KEY];
      if (use && typeof use === 'object') for (const [k, n] of Object.entries(use)) if (typeof n === 'number' && !(k in this.usage)) this.usage[k] = n;
    }
    const to = (key: string) => {
      const m = key.match(/^cyextv:(.+)$/);
      const id = m ? map.get(m[1]!.toUpperCase()) : undefined;
      return id ? `cyextv:${id}` : key;
    };
    const ops = new Map<string, boolean>();
    for (const [k, on] of this.marks) ops.set(k, on);
    for (const k of [...this.favorites, ...this.marks.keys()]) {
      if (to(k) === k) continue;
      ops.set(k, false);
      ops.set(to(k), this.isFavorite(k) || this.isFavorite(to(k)));
    }
    this.favorites = [...new Set(this.favorites.map(to))];
    const usage: Record<string, number> = {};
    for (const [k, n] of Object.entries(this.usage)) usage[to(k)] = (usage[to(k)] ?? 0) + n;
    this.usage = usage;
    // What waits to be written is in there already.
    const waiting = { marks: [...this.marks], uses: [...this.uses] };
    this.marks.clear();
    this.uses.clear();
    try {
      if (this.local) await this.local.set({ [FAVORITES_KEY]: this.favorites, [USAGE_KEY]: this.usage, ...opEntries(ops, stored) });
    } catch (e) {
      for (const [k, on] of waiting.marks) if (!this.marks.has(to(k))) this.marks.set(to(k), on);
      for (const [k, n] of waiting.uses) this.uses.set(to(k), (this.uses.get(to(k)) ?? 0) + n);
      throw e;
    }
  }

  setTab(tab: string) {
    this.tab = tab;
    void this.local?.set({ [TAB_KEY]: tab }).catch(() => undefined);
  }

  /** Writes this tab's changes onto what is stored now, so two open tabs keep each other's. */
  private save(): void {
    if (!this.local || this.writing) return;
    this.writing = true;
    this.busy = this.write(this.local);
  }

  private async write(local: ExtStorageArea): Promise<void> {
    try {
      while (this.marks.size || this.uses.size) {
        const stored = await local.get([FAVORITES_KEY, USAGE_KEY, FAVORITES_FOR_KEY, FAVORITE_OP_COUNT_KEY]);
        this.changed({ [FAVORITES_KEY]: { newValue: stored[FAVORITES_KEY] }, [USAGE_KEY]: { newValue: stored[USAGE_KEY] } });
        const [marks, uses] = [new Map(this.marks), new Map(this.uses)];
        this.marks.clear();
        this.uses.clear();
        try {
          // Only what changed: another tab may be writing the other one this very moment.
          await local.set({ ...(marks.size ? { [FAVORITES_KEY]: this.favorites, ...opEntries(marks, stored) } : {}), ...(uses.size ? { [USAGE_KEY]: this.usage } : {}) });
        } catch (e) {
          // Still to be written, under what changed meanwhile.
          for (const [key, on] of this.marks) marks.set(key, on);
          for (const [key, n] of this.uses) uses.set(key, (uses.get(key) ?? 0) + n);
          for (const [key, on] of marks) this.marks.set(key, on);
          for (const [key, n] of uses) this.uses.set(key, n);
          throw e;
        }
      }
    } catch {
      /* Kept in memory; the next change tries again. */
    } finally {
      this.writing = false;
    }
  }
}

const shared = new WeakMap<object, Store>();

/** One store per storage area, so the two features see the same data. */
export function storeFor(local: ExtStorageArea | null): Store {
  if (!local) return new Store(null);
  let s = shared.get(local);
  if (!s) shared.set(local, (s = new Store(local)));
  return s;
}
