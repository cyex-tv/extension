// What a highlight does besides its colour: a sound, a place in the mentions list, a notification.
// The same for names and words (highlights.ts), badges (badges.ts) and notices (notices.ts).
import type { Channel } from '../../sites/index';
import { MentionNotifier } from '../notify/mentions';
import { cameSince, type FeatureContext, type MessageInfo } from '../types';
import { CHIME_WARMUP_MS, Chime } from './chime';
import { Inbox, heardListed, inboxed, noteListed } from './inbox';
import { isSilent } from './when';

/** What a rule asks for. */
type Wish = { sound?: boolean; show?: boolean; notify?: boolean };

export class Alerts {
  private readonly startedAt: number;
  private readonly chime: Chime | null;
  private readonly inbox: Inbox | null;
  private readonly notifier: MentionNotifier | null;

  /** What none of the `rules` asks for isn't made. */
  constructor(private c: FeatureContext, rules: readonly Wish[]) {
    const { chat, notify } = c.settings;
    this.startedAt = c.now();
    this.chime = rules.some((r) => r.sound) ? new Chime(c.doc, c.now, chat.sound, chat.volume) : null;
    this.inbox = rules.some((r) => r.show) && chat.mentionsInbox && c.local ? new Inbox(c.local) : null;
    this.notifier = rules.some((r) => r.notify) && notify.mentions && c.send ? new MentionNotifier(c.doc, notify, c.send, c.now) : null;
  }

  /**
   * `key`: the message's row, or its ID when it was heard; it is listed once, also over a settings
   * change. `tell`: sends the notification, when there may be one.
   */
  raise(rule: Wish, info: MessageInfo, key: Element | string, tell?: (n: MentionNotifier, channel: Channel) => void): void {
    const channel = this.c.channel();
    // Silent chats (deck's): no sound and no notification there.
    const silent = isSilent(this.c.settings.highlight.muted, channel?.login ?? null);
    // Lines that arrived before this start and are judged again (a settings change, Kick learning
    // who you are) had their chance: no second alert. Nor history lines and the backlog (at 0).
    const live = cameSince(info, this.startedAt);
    if (rule.sound && !silent && live && this.c.now() - this.startedAt >= CHIME_WARMUP_MS) this.chime?.play();
    if (!info.login || !channel) return;
    const listed = typeof key === 'string' ? heardListed.has(key) : inboxed.has(key);
    if (rule.show && this.inbox && info.at > 0 && !listed) {
      this.inbox.add({ platform: channel.platform, channel: channel.login, login: info.login, text: info.text, at: info.sent ?? info.at });
      if (typeof key === 'string') noteListed(key);
      else inboxed.add(key);
    }
    if (live && !silent && this.notifier) tell?.(this.notifier, channel);
  }

  close(): void {
    this.chime?.close();
    this.inbox?.close();
  }
}
