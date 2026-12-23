import { Reporter } from './reporter';
import type { Channel } from '../sites';
import type { EmoteSet } from '../providers/types';
import { storeKey, USAGE, type Hit, type RecordBook } from '../usage';

// Observe fresh rendered tokens only. The background accepts one tab per channel.
export class UsageCounter {
  private channel = '';
  private reporter?: Reporter;
  private ready?: () => boolean;
  private since = 0;
  private timer?: ReturnType<typeof setInterval>;
  private counts = new Map<string, Hit>();
  private allowed = new Map<string, string>();
  private source?: EmoteSet;
  private recent = new Set<string>();

  constructor(private send: (payload: unknown) => Promise<unknown>) {}

  get enabled() { return this.since > 0 || !!this.reporter?.counting; }

  suspend() {
    this.flush();
    this.reporter?.stop();
    this.reporter = undefined;
  }

  resume() {
    if (this.channel && this.ready && !this.reporter) this.reporter = new Reporter(this.send, this.channel, this.ready);
  }

  watch(ch: Channel, storage: ExtStorageArea, ready?: () => boolean) {
    this.stop();
    this.channel = ch.platform + ':' + ch.id;
    this.ready = ready;
    this.resume();
    const key = storeKey(this.channel);
    void storage.get(key).then((items) => { if (this.channel) this.changed({ [key]: { newValue: items[key] } }); }).catch(() => {});
  }

  changed(changes: Record<string, ExtStorageChange>) {
    const update = changes[storeKey(this.channel)];
    if (!update) return;
    const book = update.newValue as RecordBook | undefined;
    const since = book?.enabled ? book.since : 0;
    if (since === this.since) return;
    clearInterval(this.timer);
    this.since = since;
    this.counts.clear();
    if (since) {
      this.flush();
      this.timer = setInterval(() => this.flush(), 10000);
    }
  }

  observe(body: Element, set: EmoteSet | undefined, messageId: string | null) {
    if (!this.enabled || !set) return;
    if (messageId && this.recent.has(messageId)) return;
    const drawn = [...body.querySelectorAll<HTMLElement>('.cyextv-emote[data-provider="cyextv"], .cyextv-over[data-provider="cyextv"]')];
    if (this.count(drawn.map((n) => n.dataset), set) && messageId) this.recent.add(messageId);
    if (this.recent.size > 1500) this.recent.delete(this.recent.values().next().value!);
  }

  /** Counts the emotes of one message that are in the channel's set; whether there were any. */
  count(emotes: Iterable<{ id?: string; name?: string }>, set: EmoteSet | undefined): boolean {
    if (!this.enabled || !set) return false;
    const reporter = this.reporter?.counting ? this.reporter : undefined;
    let any = false;
    if (this.source !== set) {
      this.source = set;
      this.allowed = new Map(set.emotes.map((e) => [e.name, e.id]));
    }
    for (const { id, name } of emotes) {
      if (!id || !name || this.allowed.get(name) !== id) continue;
      any = true;
      reporter?.add(id);
      if (!this.since) continue;
      const hit = this.counts.get(id);
      if (hit) hit.count++;
      else this.counts.set(id, { id, name, count: 1 });
    }
    return any;
  }

  flush() {
    if (!this.since) return;
    const hits = [...this.counts.values()];
    this.counts.clear();
    void this.send({ type: USAGE, channel: this.channel, action: 'record', since: this.since, hits }).catch(() => {});
  }

  stop() {
    clearInterval(this.timer);
    this.suspend();
    this.ready = undefined;
    this.since = 0;
    this.channel = '';
    this.source = undefined;
    this.allowed.clear();
    this.recent.clear();
  }
}
