// Every message in Kick's chat, for the content script (src/sites/kick-feed.ts). Kick's list
// component gets all of them as its `messages` prop (up to 300, 1500 while paused) and draws only
// the rows near the view. That prop is read and nothing else: no request, no socket, nothing of
// Kick's changed. With another shape nothing is sent, and the drawn rows count as before.
//
// An entry is `{ type, id, data }`: `message` (data: Kick's message), `divider` (put before the
// first live message, so what comes ahead of it is history), gifts, moderator actions.
import { loginFromPath } from '../sites/index';
import { FEED_EVENT, FEED_MAX, FEED_TEXT_MAX, type FeedItem, TAG_EVENT, WANT_FEED } from '../sites/kick-feed';
import { badgeList, climb, idText, isProps, tagKickLine } from './react';

type Entry = Record<string, unknown>;

/** IDs remembered, at most: more than Kick keeps itself, fewer than the content script does, so what is forgotten here is still known there. */
export const IDS_MAX = 1800;
const ID = /^[\w-]{1,64}$/;

/** The list component's messages, and the channel they are of. React keeps two versions of a component; either can be the newer. */
export function kickEntries(list: Element): { channel: string; versions: unknown[][] } | null {
  const versions = climb(list, 6, (p, fiber) => {
    if (!Array.isArray(p.messages)) return null;
    const other = fiber.alternate?.memoizedProps;
    return isProps(other) && Array.isArray(other.messages) && other.messages !== p.messages ? [p.messages, other.messages] : [p.messages];
  });
  // On a switch one version can still name the last channel: the page's address decides.
  const here = loginFromPath(list.ownerDocument.location?.pathname ?? '');
  const channel = climb(list, 12, (p, fiber) => {
    if (typeof p.channelSlug !== 'string') return null;
    const other = fiber.alternate?.memoizedProps;
    const now = p.channelSlug.toLowerCase();
    return isProps(other) && typeof other.channelSlug === 'string' && other.channelSlug.toLowerCase() === here ? here : now;
  });
  return versions && channel ? { channel, versions } : null;
}

function item(data: Entry): FeedItem | null {
  const sender = isProps(data.sender) ? data.sender : null;
  const id = data.id;
  const from = idText(sender?.id);
  const sent = typeof data.created_at === 'string' ? Date.parse(data.created_at) : NaN;
  if (!sender || !from || typeof id !== 'string' || !ID.test(id) || typeof sender.username !== 'string' || typeof data.content !== 'string' || !(sent > 0)) return null;
  const identity = isProps(sender.identity) ? sender.identity : {};
  const badges = Array.isArray(identity.badges) ? badgeList(identity.badges.flatMap((b) => (isProps(b) && typeof b.type === 'string' ? [b.type] : []))) : '';
  const meta = isProps(data.metadata) ? data.metadata : {};
  const reply = data.type === 'reply' && isProps(meta.original_sender) ? meta.original_sender.username : null;
  return {
    id,
    sender: from,
    name: sender.username.slice(0, 40),
    sent,
    text: data.content.slice(0, FEED_TEXT_MAX),
    ...(typeof identity.color === 'string' ? { color: identity.color.slice(0, 9) } : {}),
    ...(badges ? { badges: badges.split(',') } : {}),
    ...(typeof reply === 'string' ? { reply: reply.slice(0, 40) } : {}),
  };
}

export class KickFeed {
  /** Entries and lists already looked at: Kick makes a new object for what changed. */
  private read = new WeakSet<object>();
  /** Messages sent on, by ID, and whether as deleted. */
  private ids = new Map<string, boolean>();
  private channel = '';
  /** Something of this channel was read before. */
  private started = false;
  /** The next look is the first one: all of it was there already. */
  private first = true;

  /** What `messages` has that wasn't there at the last look, oldest first. */
  look(channel: string, messages: unknown[]): FeedItem[] {
    if (channel !== this.channel) {
      this.channel = channel;
      this.started = false;
    }
    if (this.read.has(messages)) return [];
    this.read.add(messages);
    const from = Math.max(0, messages.length - FEED_MAX);
    // Live messages go at the end. Ahead of one we know, or of the divider, is history.
    const live = !this.first && (this.started || messages.some((e) => isProps(e) && e.type === 'divider'));
    let old = !live;
    const out: FeedItem[] = [];
    let unread = false;
    for (let i = messages.length - 1; i >= from; i--) {
      const e = messages[i];
      if (!isProps(e)) continue;
      if (this.read.has(e)) {
        old = true;
        continue;
      }
      this.read.add(e);
      unread = true;
      if (e.type === 'divider') old = true;
      if (e.type !== 'message' || !isProps(e.data)) continue;
      const notes = isProps(e.data.ui_metadata) ? e.data.ui_metadata : {};
      // A past broadcast's or clip's chat.
      if (typeof notes.adjusted_timestamp === 'number') continue;
      const m = item(e.data);
      if (!m) continue;
      const deleted = !!notes.deleted;
      const known = this.ids.get(m.id);
      if (known !== undefined) {
        old = true;
        if (known || !deleted) continue;
      }
      // Your own message shows at once under a stand-in ID, which Kick's answer names.
      const ref = isProps(e.data.metadata) ? e.data.metadata.message_ref : null;
      const was = known === undefined && typeof ref === 'string' && ref !== m.id && this.ids.has(ref) ? ref : null;
      this.remember(m.id, deleted);
      out.push({ ...m, ...(old || known !== undefined ? { old: true } : {}), ...(deleted ? { deleted } : {}), ...(was ? { was } : {}) });
    }
    // Not the last channel's messages, which React can still hold for a moment after a switch.
    if (unread) this.started = true;
    this.first = false;
    return out.reverse();
  }

  private remember(id: string, deleted: boolean) {
    this.ids.delete(id);
    this.ids.set(id, deleted);
    if (this.ids.size > IDS_MAX) this.ids.delete(this.ids.keys().next().value!);
  }
}

/**
 * Sends the feed while the content script asks for it. Looks when Kick changes the list's own block
 * (its height grows with every message, drawn or not, also in a tab in the background), and every
 * `every` ms for the changes that show nowhere. Returns the way to stop.
 */
export function listenKickFeed(doc: Document, every = 500): () => void {
  const html = doc.documentElement;
  let feed: KickFeed | null = null;
  let asked: string | null = null;
  let lists: Element[] = [];
  let watched: Element[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;

  const look = () => {
    if (!feed) return;
    for (const list of lists) {
      const found = kickEntries(list);
      if (!found) continue;
      for (const messages of found.versions) {
        const items = feed.look(found.channel, messages);
        if (items.length) doc.dispatchEvent(new CustomEvent(FEED_EVENT, { detail: JSON.stringify({ channel: found.channel, items }) }));
      }
    }
  };
  const observer = new MutationObserver(look);
  const attach = () => {
    lists = [...doc.querySelectorAll('#chatroom-messages')];
    const now = lists.flatMap((l) => [l, ...l.children]);
    if (now.length !== watched.length || now.some((e, i) => e !== watched[i])) {
      observer.disconnect();
      watched = now;
      for (const e of watched) observer.observe(e, { childList: true, attributes: true, attributeFilter: ['style'] });
    }
    look();
  };
  const follow = () => {
    const want = html.getAttribute(WANT_FEED);
    if (want === asked) return;
    asked = want;
    observer.disconnect();
    if (timer) clearInterval(timer);
    timer = null;
    lists = watched = [];
    feed = want === null ? null : new KickFeed();
    if (!feed) return;
    timer = setInterval(attach, every);
    attach();
  };
  // A row drawn in a list we haven't found yet: tagged, and its message handed over, before it counts by itself.
  const tag = (e: Event) => {
    if (!(e.target instanceof Element) || !e.target.closest('#chatroom-messages')) return;
    tagKickLine(e.target);
    if (feed) attach();
  };
  doc.addEventListener(TAG_EVENT, tag);
  const wanted = new MutationObserver(follow);
  wanted.observe(html, { attributes: true, attributeFilter: [WANT_FEED] });
  follow();
  return () => {
    wanted.disconnect();
    doc.removeEventListener(TAG_EVENT, tag);
    observer.disconnect();
    if (timer) clearInterval(timer);
    feed = null;
  };
}
