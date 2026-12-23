import { API } from '../providers/seventv';
import { type FetchJson, type Platform, isObject } from '../providers/types';

// The message box and send button that count as "you sent a line", per site.
const INPUT: Record<Platform, string> = {
  twitch: '[data-a-target="chat-input"], .chat-input__textarea',
  kick: '[data-testid="chat-input"], #message-input',
};
const SEND: Record<Platform, string> = {
  twitch: '[data-a-target="chat-send-button"]',
  kick: '#send-message-button, [data-testid="send-message-button"]',
};

/** One live Twitch or Kick room. Never publish presence on join, history or replay. */
export class SevenPresence {
  private session = '';
  private pending = false;
  private announced = '';
  private last = -Infinity;
  private intent = -Infinity;
  private closed = false;
  private fallback = '';
  private retry = 0;

  constructor(private doc: Document, private channel: string, private fetch: FetchJson,
    private self: () => string | null, private now: () => number, private platform: Platform = 'twitch') {
    doc.documentElement.dataset.cyextvPresence = 'on';
    doc.addEventListener('keydown', this.capture, true);
    doc.addEventListener('click', this.capture, true);
  }

  private capture = (e: Event) => {
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !e.target.closest(INPUT[this.platform])) return;
    } else if (!e.target.closest(SEND[this.platform])) return;
    this.intent = this.now();
  };

  private currentRoom() {
    const data = this.doc.documentElement.dataset;
    return !this.closed && (!data.cyextvChannel || data.cyextvChannel === this.channel) &&
      !data.cyextvOthers?.split(',').includes('7tv');
  }

  hello(id: string) {
    if (!/^[\w.-]{1,160}$/.test(id)) return;
    if (id !== this.session) this.announced = '';
    this.session = id;
    this.retry = 0;
    this.refresh();
  }

  refresh() {
    if (!this.session || !this.currentRoom() || this.pending || this.now() < this.retry) return;
    const viewer = this.doc.documentElement.dataset.cyextvViewer ?? this.fallback;
    if (!viewer || viewer === this.announced || !/^\d{1,20}$/.test(viewer)) return;
    this.pending = true;
    const session = this.session;
    void this.post(viewer, session).then(ok => {
      this.pending = false;
      if (session !== this.session) return this.refresh();
      if (ok) this.announced = viewer;
      else this.retry = this.now() + 60_000;
    });
  }

  message(login: string | null, sender: string, at: number) {
    if (!Number.isFinite(this.intent) || !login || at <= 0 || at < this.intent || this.now() - this.intent > 5000 || login !== this.self()) return;
    this.intent = -Infinity;
    if (this.closed || !/^\d{1,20}$/.test(sender) || this.now() - this.last < 10_000) return;
    this.fallback = sender;
    this.last = this.now();
    void this.post(sender, '');
  }

  private async post(viewer: string, session: string) {
    const login = this.self();
    if (!login || !this.currentRoom() || !/^\d{1,20}$/.test(this.channel)) return false;
    try {
      const profile = await this.fetch(`${API}/users/${this.platform}/${viewer}`);
      if (!isObject(profile) || profile.id !== viewer || typeof profile.username !== 'string' ||
          profile.username.toLowerCase() !== login.toLowerCase() || !isObject(profile.user) || typeof profile.user.id !== 'string' ||
          !/^[A-Za-z0-9]{10,40}$/.test(profile.user.id) || !this.currentRoom() || login !== this.self() ||
          (session && session !== this.session)) return false;
      await this.fetch(`${API}/users/${profile.user.id}/presences`, {
        method: 'POST', body: { kind: 1, ...(session ? { passive: true, session_id: session } : {}),
          data: { platform: this.platform.toUpperCase(), id: this.channel } },
      });
      return true;
    } catch { return false; }
  }

  stop() {
    this.closed = true;
    this.doc.removeEventListener('keydown', this.capture, true);
    this.doc.removeEventListener('click', this.capture, true);
    delete this.doc.documentElement.dataset.cyextvPresence;
    delete this.doc.documentElement.dataset.cyextvViewer;
  }
}
