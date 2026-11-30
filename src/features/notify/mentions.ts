// Mention notifications: the highlights feature hands each live mention here; the rules decide,
// and the background shows it (only it has the notifications API). Nothing is sent while the
// switch is off; what goes to the background is the chat, the sender and the message text.
import type { NotifySettings } from '../../settings';
import type { Channel } from '../../sites/index';
import type { MessageInfo } from '../types';
import { streamer } from '../streamer/state';
import { isFocused, shouldNotifyMention } from './rules';

export const NOTIFY_MESSAGE = 'notify';

export class MentionNotifier {
  private last = new Map<string, number>();

  constructor(
    private doc: Document,
    private settings: NotifySettings,
    private send: (message: unknown) => Promise<unknown>,
    private now: () => number,
  ) {}

  /** A message that mentions you; `own` when you sent it yourself. True when a notification was asked for. */
  mention(channel: Channel, info: MessageInfo, own: boolean): boolean {
    const key = `${channel.platform}:${channel.login}`;
    const now = this.now();
    if (!shouldNotifyMention({ settings: this.settings, at: info.at, own, focused: isFocused(this.doc), now, last: this.last.get(key) ?? -Infinity, streamerMode: streamer.hides('notifications') })) return false;
    this.last.set(key, now);
    void this.send({ type: NOTIFY_MESSAGE, request: { kind: 'mention', platform: channel.platform, channel: channel.login, login: info.login, text: info.text } }).catch(() => {});
    return true;
  }

  /** A highlight rule with Notify on (deck's per-rule pop-up): the same rules and gap as a mention. */
  highlight(channel: Channel, info: MessageInfo, own: boolean): boolean {
    const key = `${channel.platform}:${channel.login}`;
    const now = this.now();
    if (!shouldNotifyMention({ settings: this.settings, at: info.at, own, focused: isFocused(this.doc), now, last: this.last.get(key) ?? -Infinity, streamerMode: streamer.hides('notifications') })) return false;
    this.last.set(key, now);
    void this.send({ type: NOTIFY_MESSAGE, request: { kind: 'highlight', platform: channel.platform, channel: channel.login, login: info.login, text: info.text } }).catch(() => {});
    return true;
  }
}
