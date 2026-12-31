// Which emote a word means in a channel. Personal emotes win for their owner's own messages,
// then the channel's emotes, then the global ones; within each, the provider order decides.
import { cheerDigits } from '../cheers';
import type { Emote, EmoteSet, ProviderId } from '../providers/types';

export class EmoteIndex {
  private channel = new Map<string, Emote>();
  private global = new Map<string, Emote>();
  private personal = new Map<string, Map<string, Emote>>();
  /** The viewer's own platform user ID, once known: their personal emotes are offered to them. */
  private self: string | null = null;
  /** Names in the lists that read as a cheer: never drawn or offered, as sending one spends Bits. */
  readonly cheers = new Set<string>();

  constructor(private order: ProviderId[]) {}

  private rank(p: ProviderId): number {
    const i = this.order.indexOf(p);
    return i < 0 ? this.order.length : i;
  }

  private fill(target: Map<string, Emote>, sets: EmoteSet[]) {
    target.clear();
    const sorted = [...sets].sort((a, b) => this.rank(a.provider) - this.rank(b.provider));
    for (const set of sorted) {
      for (const e of set.emotes) {
        if (cheerDigits(e.name) !== null) this.cheers.add(e.name);
        else if (!target.has(e.name)) target.set(e.name, e);
      }
    }
  }

  /** Replaces the channel's and the global sets (only those of enabled providers). */
  setSets(sets: EmoteSet[]) {
    this.fill(
      this.channel,
      sets.filter((s) => s.scope === 'channel'),
    );
    this.fill(
      this.global,
      sets.filter((s) => s.scope === 'global'),
    );
  }

  /** A chatter's personal emotes, by their platform user ID. An empty list forgets them. */
  setPersonal(userId: string, sets: EmoteSet[]) {
    if (sets.length === 0) {
      this.personal.delete(userId);
      return;
    }
    const map = new Map<string, Emote>();
    this.fill(map, sets);
    this.personal.set(userId, map);
  }

  /** Forgets every chatter's personal emotes (another channel). */
  clearPersonal() {
    this.personal.clear();
  }

  /** Who is watching: `all` and `mine` count their personal emotes in from here on. */
  setSelf(userId: string | null) {
    this.self = userId;
  }

  /** The emote `word` means in a message of the viewer's own. */
  mine(word: string): Emote | undefined {
    return this.find(word, this.self ?? undefined);
  }

  /** The emote `word` means in a message from `userId` (when known). */
  find(word: string, userId?: string): Emote | undefined {
    return (userId ? this.personal.get(userId)?.get(word) : undefined) ?? this.channel.get(word) ?? this.global.get(word);
  }

  /** Every name, for autocompletion and the tooltip's search. */
  get size(): number {
    return new Set([...this.channel.keys(), ...this.global.keys()]).size;
  }

  /** Every emote the viewer can use, one per name: their personal ones, the channel's, then the global ones. Read-only. */
  all(): Emote[] {
    const own = this.self ? this.personal.get(this.self) : undefined;
    const out = own ? [...own.values()] : [];
    for (const [name, e] of this.channel) if (!own?.has(name)) out.push(e);
    for (const [name, e] of this.global) if (!own?.has(name) && !this.channel.has(name)) out.push(e);
    return out;
  }

  /** Whether `emote` is one of the viewer's personal ones. */
  isOwn(emote: Emote): boolean {
    return !!this.self && this.personal.get(this.self)?.get(emote.name) === emote;
  }

  /** Whether `emote` came from the channel's sets (else it is a global one). */
  isChannel(emote: Emote): boolean {
    return this.channel.get(emote.name) === emote;
  }
}
