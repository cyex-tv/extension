// Twitch chat: messages are `[data-a-target="chat-line-message"]`, their text sits in
// `.text-fragment` spans inside `[data-a-target="chat-line-message-body"]`. The page script
// tags each message with its sender and <html> with the channel ID. Twitch selectors the
// extension uses live in this adapter and its related appearance and notice helpers.
import type { HideSelectors, TwitchHide } from '../hide';
import { clipLines, isClipLine } from './clip-lines';
import { noticeFromMarkup, TWITCH_NOTICE as NOTICE } from './twitch-notices';
import { isTwitchPin, twitchPinName, twitchPins, twitchPinText } from './pins';
import { TWITCH_OFFLINE_PICTURE } from './twitch-offline';
import { allOf, barSlot, childOf, cardLogin, type Channel, CHANNEL_ID, cookie, firstOf, linkedLogin, loginFromPath, MESSAGE_UUID, type PagePart, type Site, scrollerOf, shownOf, taggedBadges, taggedFlags, taggedNotice } from './index';

// What "Hide on Twitch" hides. Several selectors per part, most stable first (data attributes,
// then aria labels, then class names; `[class*=]` for Twitch's hashed CSS-module names). Hiding is
// CSS only, so a selector that stops matching just stops hiding; it can't break the page. Each
// needs a check on the live site now and then (docs/test-checklist.md).
const SIDE = ':is(#side-nav, [data-a-target="side-nav-bar"], [data-a-target="side-nav-bar-collapsed"])';
/**
 * Every channel picture in the side bar. Only a plain card names its picture: with guests, a co-stream, a Hype
 * Train or a promotion Twitch wraps it in nameless boxes, so those go by where they sit, the part of the card
 * with a picture and no text (which takes its gap along); the last one catches a picture nested deeper.
 */
const SIDE_AVATARS = [
  `${SIDE} .side-nav-card__avatar`,
  `${SIDE} [class*="side-nav-card__avatar"]`,
  `${SIDE} :is(.side-nav-card__link, .side-nav-card__collapsed, a.side-nav-card) > div:has(.tw-avatar):not(:has(p))`,
  `${SIDE} :is(.side-nav-card__link, .side-nav-card__collapsed, .side-nav-card) .tw-avatar`,
];
export const TWITCH_HIDE_SELECTORS: Record<TwitchHide, HideSelectors> = {
  sidebar: ['#side-nav', '[data-a-target="side-nav-bar"]', '[data-a-target="side-nav-bar-collapsed"]', '.side-nav'],
  sidebarFollowed: ['.side-nav-section[aria-label*="followed" i]', `${SIDE} [aria-label="Followed Channels"]`, '.side-nav-section:has([data-test-selector="followed-channel"]):not(:has([data-test-selector="recommended-channel"]))', '.side-nav-card:has([data-test-selector="followed-channel"])'],
  recommended: ['.side-nav-section[aria-label*="recommended" i]', '[data-test-selector="recommended-channels"]', `${SIDE} [aria-label*="recommended" i]`, '.side-nav-section:has([data-test-selector="recommended-channel"]):not(:has([data-test-selector="followed-channel"]))', '.side-nav-card:has([data-test-selector="recommended-channel"])'],
  sidebarAlsoWatch: ['.side-nav-section[aria-label*="lso watch" i]', `${SIDE} [aria-label*="also watch" i]`],
  sidebarStories: ['[class*="storiesLeftNavSection"]', `${SIDE} [data-a-target*="stories"]`],
  topPrime: ['.top-nav__prime', '[class*="top-nav__prime"]', '[data-a-target="prime-offers-icon"]'],
  // Bits: the button and the wrapper it shares with its "new" dot, or the dot stays behind alone.
  topBits: ['[data-a-target="top-nav-get-bits-button"]', 'nav button[aria-label="Get Bits"]', 'nav div:has(> div > [data-a-target="top-nav-get-bits-button"])'],
  // Ad-Free: its own hooks, and the mark menuSlot puts on it when only its words give it away.
  topAdFree: ['[data-cyextv-ad-free]', '[data-a-target*="turbo-button"]', 'nav a[href*="/turbo"]', 'button[aria-label*="Ad-Free"]', 'a[aria-label*="Ad-Free"]'],
  whispers: ['.whispers-open-threads', '[data-a-target="whisper-thread"]'],
  viewerCount: ['[data-a-target="animated-channel-viewers-count"]', '[data-a-target="channel-viewers-count"]'],
  subButtons: ['[data-a-target="subscribe-button"]', '[data-a-target="gift-button"]', '[data-a-target="sub-gift-button"]'],
  notifyBell: ['[data-a-target="notifications-toggle"]'],
  unfollow: ['[data-test-selector="unfollow-button"]', '[data-a-target="unfollow-button"]'],
  aboutPanels: ['.channel-panels', '[data-a-target="channel-panels"]', '.channel-info-content .about-section', '[data-a-target="about-panel"]'],
  highlightStack: ['.community-highlight-stack', '[class*="community-highlight-stack"]'],
  hypeTrain: ['[class*="hype-train"]', '[data-test-selector*="hype-train"]', '.community-highlight-stack__card:has([class*="hype-train"])'],
  predictions: [
    '[data-test-selector="prediction-checkout-active-header"]',
    '[data-test-selector="community-prediction-highlight-header"]',
    '.community-highlight-stack__card:has([data-test-selector*="prediction"])',
    '.community-highlight-stack__card:has([data-test-selector*="poll"])',
  ],
  hypeChat: ['[data-test-selector="paid-pinned-chat-message-list"]', '.paid-pinned-chat-message-list', '[class*="paid-pinned-chat-message-list"]'],
  // Live Twitch has a button "Expand Top Gifters Leaderboard" in the highlight stack, and entries
  // with data-testid="leaderboard-top-three-entry"; the older channel-leaderboard names stay.
  leaderboard: [
    '[data-test-selector="channel-leaderboard"]',
    '.channel-leaderboard',
    'button[aria-label*="Leaderboard" i]',
    '.community-highlight-stack__card:has(button[aria-label*="Leaderboard" i])',
    '.community-highlight-stack__card:has([data-testid*="leaderboard"])',
  ],
  giftBanners: ['[data-test-selector="gift-sub-banner"]', '.channel-root__gift-banner', '.community-highlight-stack__card[aria-label*="ift"]'],
  chatHeader: ['.stream-chat-header', '[class*="stream-chat-header"]'],
  welcome: ['[data-a-target="chat-welcome-message"]'],
  userNotices: ['[data-cyextv-notice="sub"]'],
  watchStreaks: ['[data-cyextv-notice="streak"]'],
  raids: ['[data-cyextv-notice="raid"]'],
  cheers: ['[data-a-target="chat-line-message"] [class*="cheermote"]', '[data-a-target="chat-line-message"] img[alt^="cheer" i]'],
  replyButton: ['[data-a-target="chat-reply-button"]', '[data-test-selector="chat-reply-button"]', 'button[aria-label^="Click to reply" i]'],
  linkCards: ['[data-test-selector="chat-card"]', '[data-a-target="chat-card"]', '.chat-card'],
  firstChatter: ['[data-test-selector*="first-time-chatter"]', '[class*="first-time-chatter"]'],
  bits: ['[data-a-target="bits-button"]', '[data-test-selector="bits-button"]', 'button[aria-label="Bits"]'],
  hypeChatButton: ['button[aria-label="Hype Chat"]', '[data-a-target="hype-chat-button"]'],
  points: ['[data-test-selector="community-points-summary"]', '.community-points-summary'],
  playerExtensions: ['.video-player .extension-taskbar', '.video-player .extension-container', '.extensions-dock__layout', '.extensions-notifications', '.extensions-video-overlay-size-container'],
  celebrations: ['.celebration__overlay', '[class*="celebration__overlay"]'],
  playerTopBar: ['.video-player .top-bar', '[data-a-target="player-overlay-top-bar"]'],
  clipButton: ['[data-a-target="player-clip-button"]', '.player-controls button[aria-label^="Clip" i]'],
  // Page features (phase 5b). Twitch gives few of these a stable target, so most need a live check.
  sidebarViewers: [`${SIDE} [data-a-target="side-nav-live-status"]`, `${SIDE} .side-nav-card__live-status`],
  sidebarAvatars: SIDE_AVATARS,
  subDiscount: ['[data-test-selector*="sub-discount" i]', '[data-test-selector*="gift-discount" i]', '[class*="subDiscount"]', '[class*="sub-discount"]'],
  campaigns: [
    '[data-test-selector*="community-challenge" i]',
    '.community-highlight-stack__card:has([data-test-selector*="drop" i])',
    '.community-highlight-stack__card:has([class*="community-challenge" i])',
    '[class*="drops-campaign-banner" i]',
  ],
  goals: ['[data-test-selector*="channel-goal" i]', '[data-test-selector*="creator-goal" i]', '.community-highlight-stack__card:has([class*="goal" i])'],
  shoutouts: ['.community-highlight-stack__card:has([data-test-selector*="shoutout" i])', '[data-test-selector*="shoutout" i]', '.community-highlight-stack__card:has(button[aria-label*="shoutout" i])'],
  combos: ['[data-test-selector*="combo" i]', '[data-a-target*="combo" i]', 'button[aria-label*="combo" i]'],
  chatButtons: ['.chat-input__buttons-container', '[data-test-selector="chat-input-buttons-container"]'],
  pointsBits: [
    '[data-test-selector="community-points-summary"] [data-test-selector*="bits" i]',
    '.community-points-summary [data-a-target*="bits" i]',
    '.community-points-summary [class*="bits-balance" i]',
  ],
  playerControls: ['.video-player .player-controls', '[data-a-target="player-controls"]'],
  replayTimes: ['.vod-message__header', '.vod-message [data-test-selector*="timestamp" i]', '.vod-message [data-a-target*="timestamp" i]'],
};

/**
 * The parts the page features use (src/features/page): the player, the side bar, the live
 * indicator, drops, and what streamer mode hides. Most stable first; all in the selector check.
 */
export const TWITCH_PAGE: Record<PagePart, readonly string[]> = {
  player: ['.video-player', '[data-a-target="video-player"]'],
  video: ['.video-player video', '[data-a-target="video-player"] video'],
  // The layer over the video that takes clicks (Twitch's own), else the video itself.
  clickArea: ['[data-a-target="player-overlay-click-handler"]', '.video-player video'],
  matureButton: ['[data-a-target="content-classification-gate-overlay-start-watching-button"]', '[data-a-target="player-overlay-mature-accept"]'],
  playPause: ['[data-a-target="player-play-pause-button"]'],
  muteButton: ['[data-a-target="player-mute-unmute-button"]'],
  sideCard: [`${SIDE} a.side-nav-card__link`, `${SIDE} a[data-a-target="side-nav-card"]`, `${SIDE} a.side-nav-card`],
  sideCollapsed: ['[data-a-target="side-nav-bar-collapsed"]', '.side-nav--collapsed'],
  sideToggle: ['[data-a-target="side-nav-arrow"]', 'button[aria-label="Expand Side Nav" i]', 'button[aria-label="Collapse Side Nav" i]'],
  // Only drawn while the channel is live: the uptime and the live viewer count under the stream.
  liveNow: ['.channel-info-content .live-time', '[data-a-target="animated-channel-viewers-count"]', '.channel-info-content [data-a-target="channel-viewers-count"]'],
  // Twitch's own "claim" for a finished drop: on the inventory page, and in a drop card over chat.
  dropClaim: [
    '[data-test-selector="DropsCampaignInProgressRewardPresentation-claim-button"]',
    '[data-test-selector*="drops" i] button[data-a-target*="claim" i]',
    '.community-highlight-stack__card:has([data-test-selector*="drop" i]) button[data-a-target*="claim" i]',
  ],
  whispers: [...(TWITCH_HIDE_SELECTORS.whispers ?? []), '[data-a-target="whisper-box-button"]', '[data-a-target="top-nav__whisper-button"]'],
  avatars: [...SIDE_AVATARS, '.viewer-card-header__avatar', '[data-a-target="viewer-card"] .tw-image-avatar'],
  replayList: ['.video-chat__message-list-wrapper', '[data-test-selector="video-chat-message-list-wrapper"]'],
  offlinePicture: TWITCH_OFFLINE_PICTURE,
};

// Chat replay of a past broadcast or a clip ("VOD chat"): its own line markup. The author sits in
// `.video-chat__message-author`; on twitch.tv (November 2026) the words are the last span of
// `.video-chat__message`, after the ":" span, with no class of their own.
const REPLAY = '.vod-message';
const REPLAY_BODY = ['.video-chat__message .message', '[data-test-selector="comment-message-selector"]', '.video-chat__message > span:last-child'];
const REPLAY_NAME = '.video-chat__message-author .chat-author__display-name, .video-chat__message-author [data-a-target="chat-message-username"], .chat-author__display-name';
const isReplay = (message: Element) => message.matches(REPLAY) || isClipLine(message);
/** A past broadcast (`/videos/id`) or a clip (`/name/clip/slug`). */
const REPLAY_PAGE = /^\/(?:(?:videos|clip)|[^/]+\/clip)\/[^/]/;
const LOGIN = /^[a-z0-9_]{2,25}$/;

const MESSAGE = '[data-a-target="chat-line-message"]';
const CHAT_LIST = '[data-test-selector="chat-scrollable-area__message-container"], .chat-scrollable-area__message-container[role="log"]';
const SCROLLER = '[data-a-target="chat-scroller"] .simplebar-scroll-content, .simplebar-scroll-content, [data-a-target="chat-scroller"], .chat-scroller';

// Site notice rows (subs, gifts, raids, announcements, watch streaks). Twitch draws them outside
// the message markup; the page script names the kind from their props where it can, and the
// markup and English wording are the fallback. Needs a live check now and then.
const REPLY = /^\s*replying to @([a-z0-9_]{2,25})\b/i;
const REPLY_BUTTONS = ['button[data-a-target="chat-reply-button"]', 'button[data-test-selector="chat-reply-button"]', 'button[aria-label^="Click to reply" i]', 'button[aria-label*="reply" i]'];
const PIN_BUTTONS = ['button[data-a-target*="pin" i]', 'button[data-test-selector*="pin" i]', 'button[aria-label^="Pin" i]'];

// The top bar, and the items the cyex.tv button goes between: after Get Bits, before Get Ad-Free;
// without either (signed out, or another layout), before the first of the controls on the right.
const TOP_BAR = ['[data-a-target="top-nav-container"]', 'nav.top-nav', '.top-nav', 'nav:not(#side-nav):not([data-a-target^="side-nav"])'];
const TOP_RIGHT = [
  '[data-a-target="top-nav__whisper-button"]',
  '[data-a-target="whisper-box-button"]',
  'button[aria-label*="Notifications" i]',
  '[data-a-target="user-menu-toggle"]',
  '[data-a-target="login-button"]',
  '[data-a-target="signup-button"]',
];

/** The person's name in the user card's header, most stable first. */
const CARD_NAME = ['.viewer-card-header__display-name a[href]', '[data-a-target="viewer-card-header"] a[href]', 'h4 a[href]'];

/** When each message box was first seen without buttons in it, and how long they are waited for. */
const boxSeen = new WeakMap<Element, number>();
const BOX_BUTTONS_MS = 6000;

export const twitch: Site = {
  platform: 'twitch',
  messageSelector: MESSAGE,
  timeSlot(message) {
    // A replay line has the video time already; a clock time there would mean nothing.
    if (isReplay(message)) return null;
    return message.querySelector('.chat-line__username-container, .chat-line__username');
  },
  messages(root) {
    const both = `${MESSAGE}, ${REPLAY}`;
    const out = root instanceof Element && root.matches(both) ? [root] : [];
    out.push(...root.querySelectorAll(both));
    return out.length ? out : clipLines(root);
  },
  pins: twitchPins,
  isPin: isTwitchPin,
  body(message) {
    if (isTwitchPin(message)) return twitchPinText(message);
    if (isClipLine(message)) return message.firstElementChild!.lastElementChild;
    if (isReplay(message)) {
      const body = firstOf(message, REPLAY_BODY);
      return body ?? message.querySelector('.text-fragment, [data-a-target="chat-message-text"]')?.parentElement ?? null;
    }
    return message.querySelector('[data-a-target="chat-line-message-body"]');
  },
  replay: isReplay,
  replayPage(doc) {
    return REPLAY_PAGE.test(doc.location?.pathname ?? '');
  },
  page: TWITCH_PAGE,
  sender(message) {
    // The page can write this attribute: only a numeric platform ID counts.
    const id = message.getAttribute('data-cyextv-uid');
    return id && CHANNEL_ID.test(id) ? id : null;
  },
  login(message) {
    const tagged = (message.getAttribute('data-a-user') ?? message.querySelector('.chat-author__display-name')?.getAttribute('data-a-user'))?.toLowerCase();
    if (tagged || !isReplay(message)) return tagged ?? null;
    // Replay lines: the author's profile link, else a name that is a login as written.
    const href = message.querySelector('a.video-chat__message-author[href], .video-chat__message-author a[href]')?.getAttribute('href') ?? '';
    const fromLink = loginFromPath(href.split(/[?#]/)[0] ?? '');
    if (fromLink && LOGIN.test(fromLink)) return fromLink;
    const text = message.querySelector(REPLAY_NAME)?.textContent?.trim().toLowerCase() ?? '';
    return LOGIN.test(text) ? text : null;
  },
  async channel(): Promise<Channel | null> {
    // Anything on <html> can be written by the page: only a Twitch user ID (digits) is used, in topics and URLs.
    const html = document.documentElement;
    const id = html.dataset.cyextvChannel;
    // A past broadcast (/videos/123) has no login in the address: the page script reads the owner's.
    const tagged = html.dataset.cyextvChannelLogin?.toLowerCase();
    const login = loginFromPath(location.pathname) ?? (tagged && LOGIN.test(tagged) ? tagged : null);
    return id && CHANNEL_ID.test(id) && login ? { platform: 'twitch', id, login } : null;
  },
  skip: '[data-a-target="emote-name"], .mention-fragment, .link-fragment, a, img, button',
  badgeSlot(message) {
    if (isReplay(message)) return message.querySelector('.video-chat__message-author') ?? message.querySelector(REPLAY_NAME);
    return message.querySelector('.chat-line__username');
  },
  nameElement(message) {
    if (isTwitchPin(message)) return twitchPinName(message);
    if (isReplay(message)) return message.querySelector<HTMLElement>(REPLAY_NAME);
    return message.querySelector<HTMLElement>('.chat-author__display-name');
  },
  ownLogin(message) {
    return message.querySelector<HTMLElement>('.chat-author__intl-login');
  },
  self(doc) {
    return cookie(doc, 'login')?.toLowerCase() ?? null;
  },
  chatList(doc) {
    return doc.querySelector('[data-test-selector="chat-scrollable-area__message-container"]');
  },
  chatInput(doc) {
    return doc.querySelector<HTMLElement>('[data-a-target="chat-input"]');
  },
  inputButtonSlot(doc) {
    const picker = doc.querySelector('[data-a-target="emote-picker-button"]');
    if (picker) return picker.closest('div');
    // Some chats have no emote button of Twitch's own (seen signed out, followers only): beside the Cheer button then.
    const cheer = doc.querySelector('.chat-input__textarea [data-a-target="bits-button"]')?.closest('div')?.parentElement;
    if (cheer) return cheer;
    // No Cheer either (a channel without bits): below the box, before our settings button and Twitch's gear.
    // Twitch draws the buttons in the box about two seconds after the box: only once they clearly aren't coming.
    const box = doc.querySelector('.chat-input__textarea');
    if (!box) return null;
    const now = performance.now();
    if (!boxSeen.has(box)) boxSeen.set(box, now);
    if (now - boxSeen.get(box)! < BOX_BUTTONS_MS) return null;
    const gear = this.chatMenuSlot(doc)?.before as Element | null | undefined;
    return gear?.previousElementSibling?.id === 'cyextv-menu-button' ? gear.previousElementSibling : (gear ?? null);
  },
  deletedNotice(message) {
    return message.querySelector('[data-a-target="chat-deleted-message-placeholder"], .chat-line__message--deleted-notice');
  },
  isFirst(message) {
    return message.getAttribute('data-cyextv-first') === '';
  },
  hide: TWITCH_HIDE_SELECTORS,
  claimButton(doc) {
    return doc.querySelector<HTMLElement>('.community-points-summary .claimable-bonus__icon')?.closest('button') ?? null;
  },
  followedLive(doc) {
    const section = doc.querySelector('.side-nav-section[aria-label*="ollowed"], [aria-label="Followed Channels"]');
    if (!section) return null;
    const out: { login: string; game: string }[] = [];
    for (const card of section.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
      const login = loginFromPath(card.getAttribute('href') ?? '');
      if (!login || !/^[a-z0-9_]{2,25}$/.test(login)) continue;
      // Live cards carry a viewer count; offline ones say "Offline" or have no status at all.
      const status = card.querySelector('[data-a-target="side-nav-live-status"]');
      const text = status?.textContent?.trim() ?? '';
      if (!status || !/\d/.test(text) || card.querySelector('.side-nav-card__avatar--offline')) continue;
      const game = card.querySelector('[data-a-target="side-nav-game-title"]')?.textContent?.trim() ?? '';
      out.push({ login, game: game.slice(0, 80) });
    }
    return out;
  },
  userCard(doc) {
    // Twitch has renamed the card's parts before: try the target, then the label, then the class.
    const card = doc.querySelector('[data-a-target="viewer-card"], [data-test-selector="viewer-card"], .viewer-card');
    if (!card) return null;
    for (const name of CARD_NAME) {
      const login = linkedLogin(card, name);
      if (login) return { card, login };
    }
    const login = cardLogin(card, 'a[href^="/"], a[href*="twitch.tv/"]');
    return login ? { card, login, guessed: true } : null;
  },
  bellCount(doc) {
    // The top bar's bell; its unread count is a pill in it, or said in its label. Needs a live check.
    const bell = firstOf(doc, ['[data-a-target="top-nav-container"] button[aria-label*="otification" i]', 'nav button[aria-label*="otification" i]', '[data-a-target="onsite-notifications-toggle"]']);
    if (!bell) return null;
    const label = /(\d{1,3})\+?\s*(?:unread|new)/i.exec(bell.getAttribute('aria-label') ?? '');
    const pill = bell.querySelector('[class*="pill" i], [data-a-target*="count" i], [class*="badge" i]')?.textContent?.trim() ?? '';
    const n = label ? Number(label[1]) : /^\d{1,3}\+?$/.test(pill) ? parseInt(pill, 10) : 0;
    return Number.isFinite(n) ? n : null;
  },
  messageId(message) {
    const id = message.getAttribute('data-cyextv-msgid');
    return id && MESSAGE_UUID.test(id) ? id : null;
  },
  badges(message) {
    const tagged = taggedBadges(message);
    if (tagged.length) return tagged;
    // Before the page script tagged the line: the badge pictures' names ("Moderator", "Lead Moderator").
    const out: string[] = [];
    for (const img of message.querySelectorAll('.chat-line__username-container img.chat-badge[alt], [data-a-target="chat-badge"] img[alt]')) {
      const name = (img.getAttribute('alt') ?? '').trim().toLowerCase().replace(/\s+/g, '_');
      if (/^[a-z0-9_-]{1,40}$/.test(name) && !out.includes(name)) out.push(name);
    }
    return out;
  },
  modFlags(message) {
    return taggedFlags(message);
  },
  sendButton(doc) {
    return doc.querySelector<HTMLElement>('[data-a-target="chat-send-button"]');
  },
  // Chat parity: the page script's tags, then what Twitch's markup shows (a /me body is drawn in the chatter's colour).
  isAction(message) {
    return message.hasAttribute('data-cyextv-action') || !!message.querySelector('[data-a-target="chat-line-message-body"][style*="color"], .chat-line__message-body--action');
  },
  isShared(message) {
    return message.hasAttribute('data-cyextv-shared');
  },
  mentions(message) {
    return [...message.querySelectorAll('[data-a-target="chat-line-message-body"] :is(.mention-fragment,button[data-cyextv-at])')];
  },
  // Lighter chat and deck parity.
  chatRoots(doc) {
    const out = new Set<Element>();
    // The list with what sits next to it in the scroll area (our history block, the pause pill).
    for (const list of doc.querySelectorAll(CHAT_LIST)) out.add(list.parentElement ?? list);
    for (const replay of doc.querySelectorAll(TWITCH_PAGE.replayList.join(', '))) out.add(replay);
    return [...out];
  },
  chatScroller(doc) {
    return scrollerOf(doc.querySelector(CHAT_LIST), SCROLLER);
  },
  replyTo(message) {
    const tagged = message.getAttribute('data-cyextv-reply')?.toLowerCase();
    if (tagged) return LOGIN.test(tagged) ? tagged : null;
    // Twitch's "Replying to @name" row above the line.
    for (const row of message.querySelectorAll('p, [data-test-selector*="reply" i], [class*="reply" i]')) {
      const m = REPLY.exec(row.textContent ?? '');
      if (m?.[1]) return m[1].toLowerCase();
    }
    return null;
  },
  isRedeemed(message) {
    return message.hasAttribute('data-cyextv-redeemed') || !!message.closest('[class*="highlighted-message" i], [class*="message-highlight" i]');
  },
  notices(root) {
    const parent = root instanceof Element ? root.closest(NOTICE) : null;
    if (parent) {
      let row = parent;
      for (let outer = row.parentElement?.closest(NOTICE); outer; outer = row.parentElement?.closest(NOTICE)) row = outer;
      return [row];
    }
    const out: Element[] = [];
    for (const n of root.querySelectorAll(NOTICE)) if (!n.parentElement?.closest(NOTICE)) out.push(n);
    return out;
  },
  noticeKind(row) {
    const tagged = taggedNotice(row);
    if (tagged) return tagged;
    const kind = noticeFromMarkup(row);
    return kind === 'raid' ? null : kind;
  },
  isLive(doc) {
    if (firstOf(doc, TWITCH_PAGE.liveNow)) return true;
    return firstOf(doc, TWITCH_PAGE.player) ? false : null;
  },
  siteTime(message) {
    return message.querySelector('.chat-line__timestamp, [data-a-target="chat-timestamp"]');
  },
  lineButton(message, action) {
    const list = action === 'reply' ? REPLY_BUTTONS : PIN_BUTTONS;
    return list.flatMap((s) => [...message.querySelectorAll<HTMLElement>(s)]).find((b) => !b.closest('[data-cyextv]')) ?? null;
  },
  chatMenuSlot(doc) {
    const gear = shownOf(doc, ['[data-a-target="chat-settings"]']);
    const row = gear?.closest('[data-test-selector="chat-input-buttons-container"], .chat-input__buttons-container');
    return gear && row ? { parent: row, before: childOf(row, gear) } : null;
  },
  barCovered(doc) {
    return !!doc.querySelector('.right-column--theatre, .persistent-player--theatre');
  },
  menuSlot(doc) {
    const bar = firstOf(doc, TOP_BAR);
    if (!bar) return null;
    const right = allOf(bar, TOP_RIGHT);
    const bits = firstOf(bar, TWITCH_HIDE_SELECTORS.topBits ?? []);
    // The Ad-Free button has had no target or label of its own at times: its words find it then.
    const worded = [...bar.querySelectorAll('button, a')].find((b) => !b.closest('[data-cyextv]') && /\bad-free\b|\bturbo\b/i.test(b.textContent ?? '')) ?? null;
    // Marked, so "Hide Ad-Free" (a stylesheet) can find it too.
    if (worded && !worded.hasAttribute('data-cyextv-ad-free')) worded.setAttribute('data-cyextv-ad-free', '');
    const turbo = worded ?? firstOf(bar, (TWITCH_HIDE_SELECTORS.topAdFree ?? []).slice(1));
    return barSlot(bar, bits, turbo ?? right[0] ?? null, [...(turbo ? [turbo] : []), ...right]);
  },
};
