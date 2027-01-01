// Site adapters: where chat messages are, which part of a message is its text, who sent it, and
// which channel this is. One module per site; all selectors live here.
import type { Platform } from '../providers/types';
import type { HideSelectors } from '../hide';

export type Channel = { platform: Platform; id: string; login: string };

export interface Site {
  platform: Platform;
  /** Chat message elements under `root` (or `root` itself). */
  messages(root: ParentNode): Element[];
  /** CSS selector matching one chat message (for styles that apply to every line). */
  messageSelector: string;
  /** Where a timestamp goes: before this element (the badges and name). */
  timeSlot(message: Element): Element | null;
  /** The element holding a message's text and emotes. */
  body(message: Element): Element | null;
  /** The sender's platform user ID, once the page script has tagged the message. */
  sender(message: Element): string | null;
  /** The sender's login, lower case. */
  login(message: Element): string | null;
  /** The channel being shown, or null while unknown. */
  channel(): Promise<Channel | null>;
  /** The messages pinned over chat now. `body`, `nameElement` and `sender` read them as they do lines; nothing else applies. */
  pins?(doc: Document): Element[];
  /** Whether `message` is one of those. */
  isPin?(message: Element): boolean;
  /** Parts of a message that must never be rewritten (native emotes, mentions, links). */
  skip: string;
  /**
   * Where other providers' badges go: before this element. Null where they don't apply. A site
   * that makes the slot on a line without one (Kick) makes nothing when `make` is false, and
   * answers with the place it would go.
   */
  badgeSlot(message: Element, make?: boolean): Element | null;
  /**
   * A line the site drew again for an old message (Kick draws rows afresh when you scroll back up):
   * features take it as backlog, not news. Absent: lines are drawn once.
   */
  redrawn?(message: Element): boolean;
  /** The chatter's name, for name paints. */
  nameElement(message: Element): HTMLElement | null;
  /** The " (login)" the site itself prints after a localised name, where it does. */
  ownLogin?(message: Element): HTMLElement | null;
  /** The signed-in viewer's login, lower case, or null when signed out or unknown. */
  self(doc: Document): string | null;
  /** The scrolling list that holds the messages. */
  chatList(doc: Document): Element | null;
  /** The message box (a contenteditable or a textarea). */
  chatInput(doc: Document): HTMLElement | null;
  /** Where buttons next to the message box go (the emote menu): before this element. */
  inputButtonSlot(doc: Document): Element | null;
  /** The site's own "message deleted" notice in a message, once it was removed. */
  deletedNotice(message: Element): Element | null;
  /** Whether the page script marked this as the sender's first message in the channel. */
  isFirst(message: Element): boolean;
  /**
   * Page parts that can be hidden ("Hide on Twitch" / "Hide on Kick"), keyed as in src/hide.ts:
   * several selectors each, most stable first, so a renamed class only loses one of them.
   */
  hide: Readonly<Record<string, HideSelectors>>;
  /** The channel points "claim bonus" button, when shown. */
  claimButton(doc: Document): HTMLElement | null;
  /**
   * The site's user card, when open, and the login it shows. `guessed`: the card's own name link wasn't
   * found, so this is the first name anywhere in it, which can be one from their messages: fine for
   * looks, never to act on.
   */
  userCard(doc: Document): { card: Element; login: string; guessed?: true } | null;
  /**
   * Followed channels the site's side bar shows as live, with their category; null while the
   * list isn't on the page (signed out, still loading). Twitch only.
   */
  followedLive?(doc: Document): { login: string; game: string }[] | null;
  /** The unread count on the site's notification bell in the top bar; null when not shown. Twitch only. */
  bellCount?(doc: Document): number | null;
  /** The message's own id (Twitch: a UUID, for `/delete`), once the page script tagged it. */
  messageId(message: Element): string | null;
  /** The sender's badge names (lower case: `moderator`, `broadcaster`, `vip`, ...). */
  badges(message: Element): string[];
  /** Mod-only flags the page script found on the line (`monitored`, `restricted`, `raider`, `returning`). */
  modFlags(message: Element): string[];
  /** The message box's send button, when there is one. */
  sendButton(doc: Document): HTMLElement | null;
  /** Where the cyex.tv menu button goes in the site's top bar: into `parent`, before `before`. */
  menuSlot(doc: Document): Slot | null;
  /** Where it goes while that bar isn't there (popout, theatre mode, narrow window): in the row under the message box, before the site's own buttons. */
  chatMenuSlot(doc: Document): Slot | null;
  /** Whether something lies over the top bar though it is still drawn (Twitch's theatre mode). */
  barCovered?(doc: Document): boolean;
  // Chat parity (optional: a site without them just doesn't get those looks).
  /** Whether the line is a /me message. */
  isAction?(message: Element): boolean;
  /** Whether the line came from another channel of a shared chat session. */
  isShared?(message: Element): boolean;
  /** The @mention elements the site drew in the line's text. */
  mentions?(message: Element): Element[];
  /**
   * Page parts outside chat that the page features (player, side bar, streamer mode, drops) use,
   * several selectors each, most stable first. Every one is in the selector check. Twitch only.
   */
  page?: Readonly<Record<PagePart, HideSelectors>>;
  /** Pictures of people streamer mode hides, on a site without `page`. */
  avatars?: HideSelectors;
  /** Whether a message is a line of a past broadcast's or clip's chat replay. */
  replay?(message: Element): boolean;
  /** Whether the page is a past broadcast's or clip's: no live room to join there. */
  replayPage?(doc: Document): boolean;
  /** The message's ID and when it was sent (ms), on a site whose page script also hands over the messages not drawn (Kick). */
  sent?(message: Element): { id: string; at: number } | null;
  /** Has the page script tag a line now, if it hasn't yet. */
  tagNow?(message: Element): void;
  // Lighter chat and deck parity (optional: a site without them falls back or skips the feature).
  /**
   * The parts of the page that hold chat lines (the live list with what sits around it, a replay
   * list). The app watches only these; with none found it watches the whole page as before.
   */
  chatRoots?(doc: Document): Element[];
  /** The element that scrolls chat (for the pause), or null. */
  chatScroller?(doc: Document): HTMLElement | null;
  /** The login the line replies to, when it is a reply (the page script's tag). */
  replyTo?(message: Element): string | null;
  /** Whether the line was highlighted with channel points ("Highlight my message"). */
  isRedeemed?(message: Element): boolean;
  /** What a site notice row is (`sub`, `announcement`, `streak`), or null for other rows. */
  noticeKind?(row: Element): NoticeKind | null;
  /** Site notice rows (subs, announcements, watch streaks) under `root`. */
  notices?(root: ParentNode): Element[];
  /** Whether the channel is live: true, false, or null where the page doesn't tell. */
  isLive?(doc: Document): boolean | null;
  /** The site's own time on a line, hidden while ours is drawn there (no doubles). */
  siteTime?(message: Element): Element | null;
  /** The line's own buttons that act on it (reply, pin), found in its hover row or menu. */
  lineButton?(message: Element, action: 'reply' | 'pin'): HTMLElement | null;
  /** CSS selector for the site's own usercard root, for observers that watch for it. */
  userCardSelector?: string;
  /** The site's own emote under `el` (its id, name and image), for emote cards. */
  nativeEmote?(el: Element): { id: string; name: string; url: string } | null;
  /** The words a picture in a message counts as, where that isn't simply its `alt`. */
  pictureWords?(img: HTMLImageElement): string;
}

/** Site notice rows the built-in highlights know. */
export type NoticeKind = 'sub' | 'announcement' | 'streak';
export const NOTICE_KINDS: readonly NoticeKind[] = ['sub', 'announcement', 'streak'];

/** The page parts a site can name for the page features (see `Site.page`). */
export const PAGE_PARTS = [
  'player',
  'video',
  'clickArea',
  'matureButton',
  'playPause',
  'muteButton',
  'sideCard',
  'sideCollapsed',
  'sideToggle',
  'liveNow',
  'dropClaim',
  'whispers',
  'avatars',
  'replayList',
  'offlinePicture',
] as const;
export type PagePart = (typeof PAGE_PARTS)[number];

/** A place to insert a node: into `parent`, before `before` (null: at the end). */
export type Slot = { parent: Element; before: Node | null };

/** The child of `ancestor` that holds `node` (or `node` itself). */
export function childOf(ancestor: Element, node: Element): Element {
  let n = node;
  while (n.parentElement && n.parentElement !== ancestor) n = n.parentElement;
  return n;
}

/** The nearest element holding both. */
function commonAncestor(a: Element, b: Element): Element | null {
  for (let n: Element | null = a.parentElement; n; n = n.parentElement) if (n.contains(b)) return n;
  return null;
}

/**
 * A slot in a bar of buttons, found from the bar's own items (each usually wrapped in a few divs):
 * right after `after` or, without it, right before `before`. The row they sit in is where the two
 * (or the anchor and any other item of the bar) meet, so the button lands between whole items, not
 * inside one item's wrapper. Items the user hid with our CSS are still in the page, so they still count.
 */
export function barSlot(bar: Element, after: Element | null, before: Element | null, others: Element[]): Slot | null {
  const anchor = after ?? before;
  if (!anchor) return null;
  const partner = after && before ? before : others.find((o) => o !== anchor && !o.contains(anchor) && !anchor.contains(o));
  if (!partner) {
    // The anchor alone (the bar is still filling in): out of its own wrappers, as far as they hold
    // nothing else, so the button isn't put inside the item.
    let item = anchor;
    while (item.parentElement && item.parentElement !== bar && [...item.parentElement.children].filter((c) => !c.hasAttribute('data-cyextv')).length === 1) item = item.parentElement;
    if (!item.parentElement) return null;
    return after ? { parent: item.parentElement, before: item.nextSibling } : { parent: item.parentElement, before: item };
  }
  const row = commonAncestor(anchor, partner);
  if (!row) return null;
  if (after) return { parent: row, before: childOf(row, after).nextSibling };
  return { parent: row, before: childOf(row, before!) };
}

const BADGE = /^[a-z0-9_-]{1,40}$/;
const FLAGS = ['monitored', 'restricted', 'raider', 'returning'];

/** Badge names the page script wrote (`data-cyextv-badges="moderator,subscriber"`); the page can write it too, so only plain names count. */
export function taggedBadges(message: Element): string[] {
  const raw = message.getAttribute('data-cyextv-badges');
  if (!raw) return [];
  return raw.split(',').map((b) => b.trim().toLowerCase()).filter((b) => BADGE.test(b)).slice(0, 12);
}

/** Mod-only flags the page script wrote (`data-cyextv-flags`), known ones only. */
export function taggedFlags(message: Element): string[] {
  const raw = message.getAttribute('data-cyextv-flags');
  return raw ? raw.split(',').filter((f) => FLAGS.includes(f)) : [];
}

/** The login in the address: `/name`, `/popout/name/chat`, `/moderator/name`. */
export function loginFromPath(path: string): string | null {
  const parts = path.split('/').filter(Boolean);
  const first = parts[0]?.toLowerCase();
  if (!first) return null;
  if (first === 'popout' || first === 'moderator' || first === 'embed') return parts[1]?.toLowerCase() ?? null;
  const reserved = ['directory', 'search', 'settings', 'subscriptions', 'inventory', 'wallet', 'drops', 'videos', 'browse', 'categories', 'following'];
  return reserved.includes(first) ? null : first;
}

/** A cookie's value, or null. */
export function cookie(doc: Document, name: string): string | null {
  for (const part of doc.cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== name) continue;
    try {
      return decodeURIComponent(v.join('=')) || null;
    } catch {
      return null;
    }
  }
  return null;
}

const LOGIN = /^[a-z0-9_]{2,25}$/i;

/** Whether `el` lies in a part of the card that `selector` names. One around the whole card doesn't count. */
export function inPart(card: Element, el: Element, selector: string): boolean {
  const part = el.closest(selector);
  return !!part && part !== card && card.contains(part);
}

/** The login of the first of a user card's own links that is a profile link (`/name`); never one of ours, or of its message tabs. */
export function linkedLogin(card: Element, linkSelector: string): string | null {
  for (const a of card.querySelectorAll<HTMLAnchorElement>(linkSelector)) {
    if (inPart(card, a, '[data-cyextv],[role="tabpanel"]')) continue;
    const href = a.getAttribute('href') ?? '';
    const path = href.startsWith('http') ? safePath(href) : href.split(/[?#]/)[0] ?? '';
    const parts = path.split('/').filter(Boolean);
    // Only a bare `/name` is a profile link; `/name/videos` and the like are other pages.
    const login = parts.length === 1 ? loginFromPath(`/${parts[0]}`) : null;
    if (login && LOGIN.test(login)) return login;
  }
  return null;
}

/** A guess at the login a user card shows: any profile link inside it, else an "@name" text. */
export function cardLogin(card: Element, linkSelector: string): string | null {
  const linked = linkedLogin(card, linkSelector);
  if (linked) return linked;
  const at = /(?:^|\s)@([a-z0-9_]{2,25})(?:\s|$)/i.exec(card.textContent ?? '');
  return at?.[1] ? at[1].toLowerCase() : null;
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/** A Twitch message id (a UUID); the page can write the attribute, so nothing else counts. */
export const MESSAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The first element any of the selectors finds under `scope` (one the browser can't parse is skipped). */
export function firstOf(scope: ParentNode, selectors: readonly string[]): Element | null {
  for (const s of selectors) {
    try {
      const e = scope.querySelector(s);
      if (e && !e.closest('[data-cyextv]')) return e;
    } catch {
      /* not this browser's syntax */
    }
  }
  return null;
}

/**
 * Whether `el` is drawn: neither it nor anything above it is `display: none`. Sites keep a second
 * copy of some parts (Kick's phone top bar next to its desktop one) and hide one by screen width.
 */
export function shown(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return true;
  for (let n: Element | null = el; n; n = n.parentElement) if (view.getComputedStyle(n).display === 'none') return false;
  return true;
}

/** Every match of the selectors under `scope` that is drawn (see `shown`), the first selector's first; none of ours. */
export function shownOf(scope: ParentNode, selectors: readonly string[]): Element | null {
  for (const s of selectors) {
    let found: NodeListOf<Element>;
    try {
      found = scope.querySelectorAll(s);
    } catch {
      continue;
    }
    for (const e of found) if (!e.closest('[data-cyextv]') && shown(e)) return e;
  }
  return null;
}

/** Each selector's first match, in page order. */
export function allOf(scope: ParentNode, selectors: readonly string[]): Element[] {
  const found = new Set<Element>();
  for (const s of selectors) {
    const e = firstOf(scope, [s]);
    if (e) found.add(e);
  }
  return [...found].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/**
 * The nearest element that scrolls `el`: a known scroller class first (`hint`), else the first
 * ancestor whose overflow scrolls. Null when nothing above it scrolls.
 */
export function scrollerOf(el: Element | null, hint = ''): HTMLElement | null {
  if (!el) return null;
  if (hint) {
    const known = el.closest<HTMLElement>(hint);
    if (known) return known;
  }
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = n.ownerDocument.defaultView?.getComputedStyle(n).overflowY;
    if (o === 'auto' || o === 'scroll') return n;
  }
  return null;
}

/** Notice kinds from the page script's tag (`data-cyextv-notice`), known ones only. */
export function taggedNotice(row: Element): NoticeKind | null {
  const v = row.getAttribute('data-cyextv-notice');
  return v && (NOTICE_KINDS as readonly string[]).includes(v) ? (v as NoticeKind) : null;
}

/** A Twitch or Kick channel (user) ID: digits only. */
export const CHANNEL_ID = /^\d{1,20}$/;
