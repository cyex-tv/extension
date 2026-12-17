// Kick chat: entries are `[data-index]` rows inside `#chatroom-messages`; the text follows the
// ": " separator after the username. Kick's own emotes are `[data-emote-id]` spans. The channel
// comes from Kick's public channel endpoint (same origin): cyex.tv and 7TV key Kick channels by
// the broadcaster's user ID.
import type { HideSelectors, KickHide } from '../hide';
import { allOf, barSlot, cardLogin, type Channel, CHANNEL_ID, loginFromPath, type Site, scrollerOf, shownOf, taggedBadges } from './index';

// Every Kick selector the extension uses is in this file.

const LIST = '#chatroom-messages';
const MESSAGE = `${LIST} [data-index]`;

// Kick can keep more than one chat list in the page (a phone layout and a desktop one, each shown
// by screen width): the one drawn now is the chat; with none drawn (chat collapsed), the first.
function liveList(doc: Document): Element | null {
  return shownOf(doc, [LIST]) ?? doc.querySelector(LIST);
}

// What "Hide on Kick" hides. Kick has few stable hooks (Tailwind classes), so these lean on ids,
// data-testid and aria labels, and need a live check now and then. Our own buttons carry
// `data-cyextv`, which every rule here leaves alone.
const OURS = ':not([data-cyextv])';
export const KICK_HIDE_SELECTORS: Record<KickHide, HideSelectors> = {
  sidebar: ['#sidebar-wrapper', '[data-testid="sidebar"]', 'nav[data-sidebar]'],
  sidebarFollowing: ['[data-testid="sidebar-following"]', '#sidebar-wrapper [data-testid*="following"]', '#sidebar-wrapper [aria-label*="Following"]'],
  // The entries are `sidebar-recommended-channel-N`; the section holding them (heading and "show
  // more") goes too, unless it also holds the Following list (then only the entries go).
  sidebarRecommended: [
    '[data-testid="sidebar-recommended"]',
    '#sidebar-wrapper [data-testid*="recommended"]',
    '#sidebar-wrapper [aria-label*="ecommended"]',
    '#sidebar-wrapper :is(section, div):has(> [data-testid^="sidebar-recommended-channel"]):not(:has([data-testid*="following"]))',
  ],
  pinned: ['[data-testid="pinned-message"]', '[data-testid*="pinned-message"]'],
  predictions: ['[data-testid*="prediction"]', '[data-testid*="poll"]'],
  giftBanners: ['[data-testid*="gift-banner"]', '[data-testid*="sub-gift"]'],
  // Only inside the chat: the home page has a "Featured Leaderboards" section of its own.
  leaderboard: [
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
// page, a phone one (`nav.z-navbar`) and the desktop one (`nav.z-[402]`), and hides one of them by
// screen width: the button goes in the one drawn. Checked live (kick.com, 2026-11).
const TOP_BAR = ['[data-testid="navbar"]', '#nav-main', 'nav:not([data-sidebar])', 'header'];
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

export const kick: Site = {
  platform: 'kick',
  messageSelector: MESSAGE,
  // Before the block with the name (Kick's own clock, when it shows one, stays ahead of ours).
  timeSlot(message) {
    return message.querySelector('button[title]')?.parentElement ?? null;
  },
  messages(root) {
    const out = root instanceof Element && root.matches(MESSAGE) ? [root] : [];
    const all = out.concat([...root.querySelectorAll(MESSAGE)]);
    if (!all.length) return all;
    // Lines of a hidden copy of the chat are left alone while another copy is drawn; they get done
    // when the page switches to that copy (the app follows `chatRoots`).
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    const live = doc && doc.querySelectorAll(LIST).length > 1 ? liveList(doc) : null;
    return live ? all.filter((m) => m.closest(LIST) === live) : all;
  },
  body(message) {
    // The ": " after the username closes the name block; the text is what follows it, either
    // right after it or after the block it ends (both seen on kick.com).
    const separator = [...message.querySelectorAll('span[aria-hidden="true"]')].find((s) => s.textContent?.trim() === ':');
    if (!separator) return null;
    return separator.nextElementSibling ?? separator.parentElement?.nextElementSibling ?? null;
  },
  sender(message) {
    // The page can write this attribute: only a numeric platform ID counts.
    const id = message.getAttribute('data-cyextv-uid');
    return id && CHANNEL_ID.test(id) ? id : null;
  },
  login(message) {
    return message.querySelector('button[title]')?.getAttribute('title')?.toLowerCase() ?? null;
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
  // The badge providers so far (cyex deck, BTTV, FFZ) are Twitch-only.
  badgeSlot() {
    return null;
  },
  nameElement(message) {
    return message.querySelector<HTMLElement>('button[title]');
  },
  // Kick keeps the signed-in user in its app state only; "Your other names" covers it.
  self() {
    return null;
  },
  chatList(doc) {
    return liveList(doc);
  },
  // Kick's own time at the start of a line ("02:06 AM"), when its timestamps are on.
  siteTime(message) {
    const first = message.querySelector('span');
    return first && /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]m)?\s*$/i.test(first.textContent ?? '') ? first : null;
  },
  // Lighter chat: only Kick's chat list is watched.
  chatRoots(doc) {
    const list = liveList(doc);
    return list ? [list] : [];
  },
  chatScroller(doc) {
    const list = liveList(doc);
    return list ? (scrollerOf(list) ?? (list as HTMLElement)) : null;
  },
  chatInput(doc) {
    return shownOf(doc, ['[data-testid="chat-input"], #message-input']) as HTMLElement | null;
  },
  inputButtonSlot(doc) {
    return this.chatInput(doc)?.parentElement?.nextElementSibling ?? null;
  },
  deletedNotice(message) {
    return message.querySelector('[data-cyextv-deleted], .line-through');
  },
  isFirst(message) {
    return message.getAttribute('data-cyextv-first') === '';
  },
  hide: KICK_HIDE_SELECTORS,
  claimButton() {
    return null;
  },
  // Needs a live check: Kick's name popup has no stable hooks we know of, so take a popover or
  // dialog that has a bare profile link (`/name`) and isn't the chat itself.
  userCard(doc) {
    for (const card of doc.querySelectorAll('[data-testid*="user-card"], [data-testid*="user-info"], [role="dialog"], [data-radix-popper-content-wrapper]')) {
      if (card.closest(LIST)) continue;
      const login = cardLogin(card, 'a[href^="/"]');
      if (login) return { card, login };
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
    return shownOf(doc, ['#send-message-button, [data-testid="send-message-button"], button[aria-label="Send message" i]']) as HTMLElement | null;
  },
  menuSlot(doc) {
    const bar = shownOf(doc, TOP_BAR);
    if (!bar) return null;
    const right = allOf(bar, TOP_RIGHT);
    if (right.length) return barSlot(bar, null, right[0]!, right);
    // Nothing known: the start of the bar's last group (its right-hand side).
    const last = [...bar.children].filter((c) => !c.hasAttribute('data-cyextv')).pop();
    return last ? { parent: last, before: last.firstChild } : null;
  },
};
