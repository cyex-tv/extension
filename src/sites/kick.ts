// Kick chat: entries are `[data-index]` rows inside `#chatroom-messages`; the text follows the
// ": " separator after the username. Kick's own emotes are `[data-emote-id]` spans. The channel
// comes from Kick's public channel endpoint (same origin): cyex.tv and 7TV key Kick channels by
// the broadcaster's user ID.
import type { HideSelectors, KickHide } from '../hide';
import { allOf, barSlot, cardLogin, type Channel, CHANNEL_ID, firstOf, loginFromPath, type Site, scrollerOf, shown, shownOf, taggedBadges } from './index';
import { TAG_EVENT, emoteWords } from './kick-feed';
import { isKickPin, kickPinName, kickPins, kickPinText } from './pins';

// Every Kick selector the extension uses is in this file.

const LIST = '#chatroom-messages';
const MESSAGE = `${LIST} [data-index]`;
const SHEET = '[data-vaul-drawer]';

// Finding what is drawn walks the styles, and these are asked for on every message and keystroke:
// an answer is kept while its element is in the page and not marked hidden, until the window is resized (Kick switches
// copies by width) and at most MEMO_MS, for switches that happen without a resize.
const MEMO_MS = 2000;
type Memo = Map<string, { el: Element; at: number }>;
const memos = new WeakMap<Document, Memo>();

function memo<T extends Element>(doc: Document, key: string, find: () => T | null, still: (el: T) => boolean = () => true): T | null {
  let kept = memos.get(doc);
  if (!kept) {
    const fresh: Memo = new Map();
    memos.set(doc, (kept = fresh));
    doc.defaultView?.addEventListener('resize', () => fresh.clear());
  }
  const hit = kept.get(key);
  if (hit && hit.el.isConnected && Date.now() - hit.at < MEMO_MS && !hit.el.closest('[hidden]') && still(hit.el as T)) return hit.el as T;
  const el = find();
  if (el) kept.set(key, { el, at: Date.now() });
  else kept.delete(key);
  return el;
}

// Kick can keep more than one chat list in the page (a phone layout and a desktop one, each shown
// by screen width): the one drawn now is the chat; with none drawn (chat collapsed), the first.
function liveList(doc: Document): Element | null {
  return memo(doc, 'list', () => shownOf(doc, [LIST]) ?? doc.querySelector(LIST));
}

/** Whether the element scrolls itself (Kick's `#chatroom-messages` does). */
const scrolls = (el: Element) => /^(auto|scroll)$/.test(el.ownerDocument.defaultView?.getComputedStyle(el).overflowY ?? '');

const LOGIN = /^[a-z0-9_]{1,25}$/;
const loginOf = (v: string | null | undefined): string | null => {
  const login = v?.trim().replace(/^@/, '').toLowerCase();
  return login && LOGIN.test(login) ? login : null;
};

/** A name as Kick writes it in an address. */
const slug = (login: string) => login.toLowerCase().replaceAll('_', '-');
/** The `name` of a link to `kick.com/name`. */
function kickPage(link: Element): string | null {
  try {
    const url = new URL(link.getAttribute('href') ?? '', 'https://kick.com');
    return /^(?:www\.)?kick\.com$/.test(url.hostname) ? (/^\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null) : null;
  } catch {
    return null;
  }
}

/** Whose card these titled links are in: the link to the page of the name it shows (`No_Mac`, `/no-mac`), else a guess. */
function named(links: Element[]): { login: string; guessed?: true } | null {
  let guess: string | null = null;
  for (const link of links) {
    const login = loginOf(link.getAttribute('title'));
    if (!login) continue;
    if (slug(kickPage(link) ?? '') === slug(login)) return { login };
    guess ??= login;
  }
  return guess ? { login: guess, guessed: true } : null;
}

const TIME = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]m)?\s*$/i;
const ours = (el: Element) => !!el.closest('[data-cyextv]') || [...el.classList].some((c) => c.startsWith('cyextv'));
const EMOTE_ID = /^\d{1,20}$/;

// What "Hide on Kick" hides. Kick has few stable hooks (Tailwind classes), so these lean on ids,
// data-testid and aria labels, and need a live check now and then. Our own buttons carry
// `data-cyextv`, which every rule here leaves alone.
const OURS = ':not([data-cyextv])';
export const KICK_HIDE_SELECTORS: Record<KickHide, HideSelectors> = {
  sidebar: ['#sidebar-wrapper', '[data-testid="sidebar"]', 'nav[data-sidebar]'],
  sidebarFollowing: ['#sidebar-wrapper [data-testid="sidebar-following"]', '#sidebar-wrapper [data-testid*="following"]', '#sidebar-wrapper [aria-label*="Following"]'],
  // The entries are `sidebar-recommended-channel-N`; the section holding them (heading and "show
  // more") goes too, unless it also holds the Following list (then only the entries go).
  sidebarRecommended: [
    '[data-testid="sidebar-recommended"]',
    '#sidebar-wrapper [data-testid*="recommended"]',
    '#sidebar-wrapper [aria-label*="ecommended"]',
    '#sidebar-wrapper :is(section, div):has(> [data-testid^="sidebar-recommended-channel"]):not(:has([data-testid*="following"]))',
    '#sidebar-wrapper section:has([data-testid^="sidebar-recommended-channel"]):not(:has([data-testid*="following"]))',
  ],
  // The button that opens it, and what it opens: Kick's way back to the chat's own header stays.
  pinned: ['button[data-activity="pinned_message"]', '[aria-labelledby="island-detail-title-pinned_message"]', '[data-testid="pinned-message"]', '[data-testid*="pinned-message"]'],
  predictions: ['[data-testid*="prediction"]', '[data-testid*="poll"]'],
  giftBanners: ['[data-testid*="gift-banner"]', '[data-testid*="sub-gift"]'],
  // Only inside the chat: the home page has a "Featured Leaderboards" section of its own.
  leaderboard: [
    '#channel-chatroom [data-leaderboard]',
    '#channel-chatroom [data-testid*="leaderboard"]',
    '[id^="chatroom"] [data-testid*="leaderboard"]',
    '#channel-chatroom button[aria-label*="eaderboard" i]',
    '[id^="chatroom"] button[aria-label*="eaderboard" i]',
  ],
  emoteButton: [`#chat-emotes-btn${OURS}`, `[data-testid="emote-picker-button"]${OURS}`, `button[aria-label="Emotes"]${OURS}:not(.cyextv-em-btn)`],
  kicksButton: [`[data-testid*="kicks"]${OURS}`, `button[aria-label*="Kicks"]${OURS}`],
};

// The top bar, and the controls on its right the cyex.tv button goes before (notifications, the user
// menu, or the language globe, Log In and Sign Up when signed out). Kick keeps two top bars in the
// page, one for narrow windows and one for wide ones, and hides one of them by screen width: the
// button goes in the one drawn. A `header` bar's last child is the group on the right, whatever is
// in it; its links in the middle are a `nav` of their own. An older layout has a `nav` as the whole
// bar. Checked live (kick.com, 2026/12/23, signed out).
const TOP_BAR = '[data-testid="navbar"], #nav-main, header, nav:not([data-sidebar])';
const TOP_RIGHT = [
  '[data-testid="navbar-display-language"]',
  '[data-testid*="notification"]',
  'button[aria-label*="otification" i]',
  '[data-testid="user-menu"]',
  '[data-testid*="user-menu"]',
  '[data-testid="login"]',
  '[data-testid="sign-up"]',
  '[data-testid="signup"]',
];

// Kick's chat settings, under the message box (its label is translated, its icon isn't).
const CHAT_SETTINGS = ['button[aria-label="Chat settings" i]', 'button svg[data-ds-icon="Settings"]'];

let cached: { login: string; request: Promise<Channel | null>; retryAt: number } | null = null;

async function lookup(login: string): Promise<Channel | null> {
  try {
    // Kick answering slowly must not hold chat up for long: then the channel is unknown for now.
    const res = await fetch(`/api/v2/channels/${encodeURIComponent(login)}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    const data = res.ok ? ((await res.json()) as { user_id?: unknown; slug?: unknown }) : null;
    const raw = data && (typeof data.user_id === 'number' || typeof data.user_id === 'string') ? String(data.user_id) : null;
    // Kick's user IDs are whole numbers; anything else isn't used in topics or URLs.
    const id = raw && CHANNEL_ID.test(raw) ? raw : null;
    return id ? { platform: 'kick', id, login } : null;
  } catch {
    return null;
  }
}

/** The highest row index seen in each of Kick's chat lists (see `redrawn`). */
const highestIndex = new WeakMap<Element, number>();
/** When the newest message seen in each list was sent (ms). */
const newestSent = new WeakMap<Element, number>();
/** Messages already seen, by Kick's ID, and what `redrawn` said for each row (asked more than once per row). */
const seenIds = new Set<string>();
const SEEN_IDS_MAX = 2000;
const verdicts = new WeakMap<Element, { id: string; old: boolean }>();
/** Kick's times are whole seconds, and messages can come in slightly out of order (ms). */
const OUT_OF_ORDER_MS = 5000;

/** The message's ID and time, as the page script noted them on the row. */
function sentOf(message: Element): { id: string; at: number } | null {
  const m = /^(\d{12,14}) ([\w-]{1,64})$/.exec(message.getAttribute('data-cyextv-sent') ?? '');
  return m ? { id: m[2]!, at: Number(m[1]) } : null;
}

/** A past broadcast (`/name/videos/id`) or a clip (`/name/clips/id`). */
const REPLAY_PAGE = /^\/[^/]+\/(?:videos|clips)\/[^/]/;

/** `redrawn` by the message's own ID and time, which the page script notes on the row; null without them. */
function redrawnById(message: Element, list: Element): boolean | null {
  const tag = sentOf(message);
  if (!tag) return null;
  const { id, at: sent } = tag;
  const known = verdicts.get(message);
  if (known?.id === id) return known.old;
  const newest = newestSent.get(list) ?? -Infinity;
  const old = seenIds.has(id) || sent < newest - OUT_OF_ORDER_MS;
  verdicts.set(message, { id, old });
  seenIds.add(id);
  if (seenIds.size > SEEN_IDS_MAX) seenIds.delete(seenIds.values().next().value!);
  if (sent > newest) newestSent.set(list, sent);
  return old;
}

// Every feature asks for a row's name and text, and Kick makes all its rows anew for each message
// once its list is full: what was found is kept with the row, and looked for again once it left it.
const names = new WeakMap<Element, HTMLElement>();
const separators = new WeakMap<Element, Element>();

/** The chatter's name in a row. */
function nameIn(message: Element): HTMLElement | null {
  const kept = names.get(message);
  if (kept?.hasAttribute('title') && message.contains(kept)) return kept;
  const name = message.querySelector<HTMLElement>('button[title]');
  if (name) names.set(message, name);
  return name;
}

const separates = (el: Element) => el.textContent?.trim() === ':';
/** The ": " after the name. */
function separatorIn(message: Element): Element | null {
  const kept = separators.get(message);
  if (kept && message.contains(kept) && separates(kept)) return kept;
  const found = [...message.querySelectorAll('span[aria-hidden="true"]')].find(separates);
  if (found) separators.set(message, found);
  return found ?? null;
}

export const kick: Site = {
  platform: 'kick',
  messageSelector: MESSAGE,
  // Before the block with the name (Kick's own clock, when it shows one, stays ahead of ours).
  timeSlot(message) {
    return nameIn(message)?.parentElement ?? null;
  },
  messages(root) {
    const out = root instanceof Element && root.matches(MESSAGE) ? [root] : [];
    const all = out.concat([...root.querySelectorAll(MESSAGE)]);
    if (!all.length) return all;
    // Lines of a hidden copy of the chat are left alone while another copy is drawn; they get done
    // when the page switches to that copy (the app follows `chatRoots`).
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    const live = doc ? liveList(doc) : null;
    return live ? all.filter((m) => !m.isConnected || m.closest(LIST) === live) : all;
  },
  pins: kickPins,
  isPin: isKickPin,
  body(message) {
    if (isKickPin(message)) return kickPinText(message);
    // The ": " after the username closes the name block; the text is what follows it, either
    // right after it or after the block it ends (both seen on kick.com).
    const separator = separatorIn(message);
    if (!separator) return null;
    return separator.nextElementSibling ?? separator.parentElement?.nextElementSibling ?? null;
  },
  sender(message) {
    // The page can write this attribute: only a numeric platform ID counts.
    const id = message.getAttribute('data-cyextv-uid');
    return id && CHANNEL_ID.test(id) ? id : null;
  },
  login(message) {
    return nameIn(message)?.getAttribute('title')?.toLowerCase() ?? null;
  },
  async channel(): Promise<Channel | null> {
    const login = loginFromPath(location.pathname);
    if (!login) return null;
    // Chat batches can arrive every frame. Share one lookup and retry failures only after a pause.
    if (cached?.login !== login || Date.now() >= cached.retryAt) {
      cached = { login, request: lookup(login), retryAt: Infinity };
    }
    const entry = cached;
    const channel = await entry.request;
    if (!channel && entry.retryAt === Infinity) entry.retryAt = Date.now() + 30000;
    // A slow answer must not switch a new chat back to the channel we left.
    return cached === entry && loginFromPath(location.pathname) === login ? channel : null;
  },
  skip: '[data-emote-id], a, img, button',
  // Kick's own badge row before the name. A chatter without Kick badges has none, so we make the
  // same row; `display: contents` keeps it from shifting the name while nothing of ours is there.
  badgeSlot(message, make = true) {
    const name = nameIn(message);
    const block = name?.parentElement;
    if (!name || !block) return null;
    const row = [...block.children].find((c) => c.matches('[data-cyextv="badge-slot"], div.items-center.self-center.pr-1'));
    if (row) return row;
    if (!make) return block;
    const made = message.ownerDocument.createElement('div');
    made.className = 'flex items-center gap-1 self-center pr-1';
    made.style.display = 'contents';
    made.dataset.cyextv = 'badge-slot';
    name.before(made);
    return made;
  },
  // Past 300 messages Kick drops the oldest and numbers its rows anew, so the message's own ID and
  // time decide. Without them: new rows come in index order, each at least the highest so far; a
  // row drawn again on scrolling back up is below it.
  redrawn(message) {
    const at = Number(message.getAttribute('data-index'));
    const list = message.parentElement;
    const byId = list && redrawnById(message, list);
    if (typeof byId === 'boolean') return byId;
    if (!list || !message.hasAttribute('data-index') || !Number.isFinite(at)) return false;
    const top = highestIndex.get(list) ?? -Infinity;
    if (at < top) return true;
    highestIndex.set(list, at);
    return false;
  },
  nameElement(message) {
    if (isKickPin(message)) return kickPinName(message);
    return nameIn(message);
  },
  // Written by the page script (src/main), which asks Kick who is signed in.
  self(doc) {
    return loginOf(doc.documentElement.dataset.cyextvSelf);
  },
  chatList(doc) {
    return liveList(doc);
  },
  // Kick's own time at the start of a line ("02:06 AM"), when its timestamps are on.
  siteTime(message) {
    // Beside the name block, not the line's first span: a reply's quote comes before it.
    const block = nameIn(message)?.parentElement;
    for (let n = block?.previousElementSibling; n; n = n.previousElementSibling) {
      if (n.tagName === 'SPAN' && !ours(n) && TIME.test(n.textContent ?? '')) return n;
    }
    return null;
  },
  replyTo(message) {
    for (const button of message.querySelectorAll('button:not([title])')) {
      if (!/^\s*Replying to\b/i.test(button.textContent ?? '')) continue;
      return loginOf(button.querySelector('span > span')?.textContent);
    }
    return null;
  },
  // Kick's hover buttons weren't seen live: taken by their label, never the name or the text.
  lineButton(message, action) {
    const want = action === 'reply' ? /\breply\b/i : /\bpin\b/i;
    const name = this.nameElement(message);
    const body = this.body(message);
    for (const b of message.querySelectorAll<HTMLElement>('button[aria-label], button[title]')) {
      if (b === name || body?.contains(b) || ours(b)) continue;
      if (want.test(b.getAttribute('aria-label') ?? '') || want.test(b.getAttribute('title') ?? '')) return b;
    }
    return null;
  },
  userCardSelector: `#user-identity, ${SHEET}`,
  nativeEmote(el) {
    const emote = el.closest('[data-emote-id]');
    const id = emote?.getAttribute('data-emote-id') ?? '';
    const name = emote?.getAttribute('data-emote-name')?.trim().slice(0, 100);
    return name && EMOTE_ID.test(id) ? { id, name, url: `https://files.kick.com/emotes/${id}/fullsize` } : null;
  },
  pictureWords: (img) => (img.closest('[data-emote-id]') ? emoteWords(img.alt) : img.alt),
  // Lighter chat: only Kick's chat list is watched.
  chatRoots(doc) {
    const list = liveList(doc);
    return list ? [list] : [];
  },
  chatScroller(doc) {
    const list = liveList(doc);
    return list ? memo(doc, 'scroller', () => (scrolls(list) ? (list as HTMLElement) : (scrollerOf(list) ?? (list as HTMLElement))), (el) => el.contains(list)) : null;
  },
  chatInput(doc) {
    return memo(doc, 'input', () => shownOf(doc, ['[data-testid="chat-input"], #message-input']) as HTMLElement | null);
  },
  inputButtonSlot(doc) {
    return this.chatInput(doc)?.parentElement?.nextElementSibling ?? null;
  },
  // Kick strikes the words through for a moderator. For everyone else it puts one bold note in their
  // place; the page script reads the deletion from Kick's data, and the note is known by its shape
  // too (the text's block turned grey, holding only that), never by its words: they are translated.
  deletedNotice(message) {
    const struck = message.querySelector('.line-through');
    if (struck) return struck;
    const removed = message.hasAttribute('data-cyextv-removed');
    const body = removed || message.querySelector('span.text-neutral > span.font-semibold') ? this.body(message) : null;
    const own = body ? [...body.children].filter((c) => !ours(c)) : [];
    if (own.length !== 1 || !own[0]!.matches('span') || own[0]!.hasAttribute('data-emote-id')) return null;
    return removed || (body!.matches('span.text-neutral') && own[0]!.matches('.font-semibold')) ? own[0]! : null;
  },
  sent: sentOf,
  tagNow(message) {
    message.dispatchEvent(new Event(TAG_EVENT, { bubbles: true }));
  },
  replay(message) {
    return message.hasAttribute('data-cyextv-replay') || this.replayPage!(message.ownerDocument);
  },
  replayPage(doc) {
    return REPLAY_PAGE.test(doc.location?.pathname ?? '');
  },
  isFirst(message) {
    return message.getAttribute('data-cyextv-first') === '';
  },
  hide: KICK_HIDE_SELECTORS,
  // In the side bar and on a user card (which `people/kick-card.ts` marks), by where Kick keeps
  // people's pictures and by its avatar component.
  avatars: [
    '#sidebar-wrapper img[src*="/profile_image/"]',
    '#sidebar-wrapper [data-slot="avatar"]',
    '#user-identity img[src*="/profile_image/"]',
    '#user-identity [data-cyextv-kc="avatar"]',
  ],
  claimButton() {
    return null;
  },
  // Kick's usercard is `#user-identity` (its aria-hidden is "true" even while shown). Without it,
  // a popover or dialog that has a bare profile link (`/name`) and isn't the chat itself.
  userCard(doc) {
    const identity = doc.querySelector('#user-identity');
    if (identity) {
      // Kick's name link, never one of ours (our toolbar sits in the banner, before the name).
      // (Our paint class on Kick's link doesn't make it ours: only an element inside `[data-cyextv]` is.)
      const who = named([...identity.querySelectorAll('a[title]')].filter((a) => !a.closest('[data-cyextv]')));
      return who ? { card: identity, ...who } : null;
    }
    // On a phone-width page the card is a sheet from the bottom, one of several Kick opens: this one has
    // a person's name as a titled link.
    let unsure: ReturnType<Site['userCard']> = null;
    for (const card of doc.querySelectorAll(SHEET)) {
      const who = named([...card.querySelectorAll('a[title][href*="kick.com/"]')].filter((a) => !a.closest(`[data-cyextv], ${LIST}`)));
      if (who && !who.guessed) return { card, ...who };
      if (who) unsure ??= { card, ...who };
    }
    if (unsure) return unsure;
    for (const card of doc.querySelectorAll('[data-testid*="user-card"], [data-testid*="user-info"], [role="dialog"], [data-radix-popper-content-wrapper]')) {
      if (card.closest(LIST)) continue;
      const login = cardLogin(card, 'a[href^="/"]');
      if (login) return { card, login, guessed: true };
    }
    return null;
  },
  // Kick has no delete-by-id command, so its message ids aren't needed.
  messageId() {
    return null;
  },
  // Only what the page script read from Kick's props (`sender.identity.badges[].type`); Kick's badge
  // pictures carry no names we can rely on.
  badges(message) {
    return taggedBadges(message);
  },
  modFlags() {
    return [];
  },
  sendButton(doc) {
    return memo(doc, 'send', () => shownOf(doc, ['#send-message-button, [data-testid="send-message-button"], button[aria-label="Send message" i]']) as HTMLElement | null);
  },
  chatMenuSlot(doc) {
    // The gear nearest to the message box: the player has one with the same icon.
    let scope = this.chatInput(doc)?.parentElement;
    for (let i = 0; scope && i < 7 && scope !== doc.body; i++, scope = scope.parentElement) {
      const gear = shownOf(scope, CHAT_SETTINGS)?.closest('button');
      const row = gear?.parentElement;
      if (row) return { parent: row, before: [...row.children].find((c) => !c.hasAttribute('data-cyextv')) ?? null };
    }
    return null;
  },
  menuSlot(doc) {
    const bars = [...doc.querySelectorAll(TOP_BAR)].filter((b) => shown(b));
    // Nothing known on the right: the bar with Kick's logo. A channel's tabs are a `nav` too, the only one left in theatre mode.
    const bar = bars.find((b) => firstOf(b, TOP_RIGHT)) ?? bars.find((b) => b.querySelector('a[href="/"]'));
    if (!bar) return null;
    const right = allOf(bar, TOP_RIGHT);
    const groups = [...bar.children].filter((c) => !c.hasAttribute('data-cyextv'));
    if (right.length && bar.tagName !== 'HEADER') return barSlot(bar, null, right[0]!, right);
    const last = groups.find((g) => right.some((r) => g !== r && g.contains(r))) ?? groups.pop();
    if (!last) return null;
    return last.matches('button, a') ? { parent: bar, before: last } : { parent: last, before: last.firstChild };
  },
};
