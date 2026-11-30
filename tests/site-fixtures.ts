// Markup shaped like each hideable part and chat on twitch.tv and kick.com, shared by the hide and
// selector health tests (the element to hide carries `data-fixture`).

export const TWITCH_FIXTURES: Record<string, string> = {
  sidebar: '<div id="side-nav" data-fixture></div>',
  sidebarFollowed: '<div id="side-nav"><div class="side-nav-section" aria-label="Followed Channels" data-fixture></div></div>',
  recommended: '<div class="side-nav-section" aria-label="Recommended Channels" data-fixture></div>',
  sidebarAlsoWatch: '<div class="side-nav-section" aria-label="Viewers Also Watch" data-fixture></div>',
  sidebarStories: '<div class="storiesLeftNavSection--csO9S" data-fixture></div>',
  topPrime: '<nav><div class="top-nav__prime" data-fixture></div></nav>',
  topBits: '<nav><button data-a-target="top-nav-get-bits-button" data-fixture>Get Bits</button></nav>',
  topAdFree: '<nav><a href="https://www.twitch.tv/turbo" data-fixture>Get Ad-Free</a></nav>',
  whispers: '<div class="whispers-open-threads" data-fixture></div>',
  viewerCount: '<p data-a-target="animated-channel-viewers-count" data-fixture>1,204</p>',
  subButtons: '<button data-a-target="subscribe-button" data-fixture>Subscribe</button>',
  notifyBell: '<button data-a-target="notifications-toggle" data-fixture></button>',
  unfollow: '<button data-test-selector="unfollow-button" data-fixture></button>',
  aboutPanels: '<div class="channel-panels" data-fixture></div>',
  highlightStack: '<div class="community-highlight-stack__scroll-area--disable"><div class="community-highlight-stack" data-fixture></div></div>',
  hypeTrain: '<div class="community-highlight-stack__card"><div class="hype-train-header" data-fixture></div></div>',
  predictions: '<div class="community-highlight-stack__card" data-fixture><div data-test-selector="community-prediction-highlight-header"></div></div>',
  hypeChat: '<div class="paid-pinned-chat-message-list" data-fixture></div>',
  leaderboard: '<div class="community-highlight-stack__card" data-fixture><button aria-label="Expand Top Gifters Leaderboard"></button><div data-testid="leaderboard-top-three-entry"></div></div>',
  giftBanners: '<div data-test-selector="gift-sub-banner" data-fixture></div>',
  chatHeader: '<div class="stream-chat-header" data-fixture></div>',
  welcome: '<div class="chat-line__status" data-a-target="chat-welcome-message" data-fixture>Welcome to the chat room!</div>',
  userNotices: '<div class="user-notice-line" data-test-selector="user-notice-line" data-fixture></div>',
  cheers: '<div data-a-target="chat-line-message"><img class="chat-image cheermote" alt="Cheer100" data-fixture></div>',
  replyButton: '<div data-a-target="chat-line-message"><button aria-label="Click to Reply" data-fixture></button></div>',
  linkCards: '<div data-a-target="chat-line-message"><div class="chat-card" data-test-selector="chat-card" data-fixture></div></div>',
  firstChatter: '<div data-test-selector="first-time-chatter-prompt" data-fixture></div>',
  bits: '<button data-a-target="bits-button" data-fixture></button>',
  hypeChatButton: '<button aria-label="Hype Chat" data-fixture></button>',
  points: '<div class="community-points-summary" data-fixture></div>',
  playerExtensions: '<div class="video-player"><div class="extension-taskbar" data-fixture></div></div>',
  celebrations: '<div class="celebration__overlay" data-fixture></div>',
  playerTopBar: '<div class="video-player"><div class="top-bar" data-fixture></div></div>',
  clipButton: '<div class="player-controls"><button data-a-target="player-clip-button" data-fixture></button></div>',
  // Page features (phase 5b): shaped from what Twitch draws; most need a live check.
  sidebarViewers: '<div id="side-nav"><a class="side-nav-card__link" href="/nora"><div data-a-target="side-nav-live-status" data-fixture>1.2K</div></a></div>',
  sidebarAvatars: '<div id="side-nav"><a class="side-nav-card__link" href="/nora"><div class="side-nav-card__avatar" data-fixture></div></a></div>',
  subDiscount: '<div data-test-selector="gift-sub-discount-banner" data-fixture></div>',
  campaigns: '<div class="community-highlight-stack__card" data-fixture><div data-test-selector="drops-campaign-header"></div></div>',
  goals: '<div data-test-selector="channel-goal-card" data-fixture></div>',
  shoutouts: '<div class="community-highlight-stack__card" data-fixture><div data-test-selector="shoutout-highlight"></div></div>',
  combos: '<button data-test-selector="combos-button" data-fixture></button>',
  chatButtons: '<div class="chat-input__buttons-container" data-fixture></div>',
  pointsBits: '<div class="community-points-summary" data-test-selector="community-points-summary"><div data-test-selector="bits-balance" data-fixture></div></div>',
  playerControls: '<div class="video-player"><div class="player-controls" data-fixture></div></div>',
  replayTimes: '<div class="vod-message"><div class="vod-message__header" data-fixture><button>1:02:03</button></div></div>',
};

/** A channel page with the player, side bar and the rest the page features use, as on twitch.tv. */
export const TWITCH_PAGE_FIXTURE =
  '<div id="side-nav" data-a-target="side-nav-bar-collapsed"><button data-a-target="side-nav-arrow" aria-label="Expand Side Nav"></button>' +
  '<a class="side-nav-card__link" href="/nora"><div class="side-nav-card__avatar"></div><div data-a-target="side-nav-live-status">1.2K</div></a>' +
  '<a class="side-nav-card__link" href="/olga"><div class="side-nav-card__avatar side-nav-card__avatar--offline"></div><div data-a-target="side-nav-live-status">Offline</div></a></div>' +
  '<nav><button data-a-target="whisper-box-button" aria-label="Whispers"></button></nav><div class="whispers-open-threads"></div>' +
  '<div class="video-player"><video></video><div data-a-target="player-overlay-click-handler"></div>' +
  '<div class="player-controls"><button data-a-target="player-play-pause-button"></button><button data-a-target="player-mute-unmute-button"></button></div>' +
  '<button data-a-target="content-classification-gate-overlay-start-watching-button">Start watching</button></div>' +
  '<div class="channel-info-content"><span class="live-time">1:02:03</span></div>' +
  '<div data-test-selector="drops-reward"><button data-a-target="drops-claim-button">Claim</button></div>' +
  '<div class="video-chat__message-list-wrapper"><ul><li><div class="vod-message"></div></li></ul></div>';

/** Two lines of a past broadcast's chat replay, as Twitch draws them. Needs a live check. */
export const TWITCH_REPLAY =
  '<div class="video-chat__message-list-wrapper"><ul>' +
  ['one KEKW', 'two'].map((t, i) => `<li><div class="vod-message" data-cyextv-uid="${100 + i}"><div class="vod-message__header"><button>0:0${i}:10</button></div><div class="vod-message__content"><div class="video-chat__message"><a class="video-chat__message-author" href="/nora"><span class="chat-author__display-name">Nora</span></a><div class="video-chat__message"><span>: </span><span class="message"><span class="text-fragment" data-a-target="chat-message-text">${t}</span></span></div></div></div></div></li>`).join('') +
  '</ul></div>';

/**
 * One chat replay line as twitch.tv drew it in November 2026 (class names trimmed to the stable
 * ones): the words are the last span of `.video-chat__message`, with no class of their own.
 */
export const TWITCH_REPLAY_LIVE =
  '<div class="video-chat__message-list-wrapper"><div><ul><li><div class="vod-message">' +
  '<div class="vod-message__header"><div><div><button class="tw-interactable"><div><p>59:51</p></div></button></div></div></div>' +
  '<div><div><div><span><div><a data-a-target="chat-badge"><img alt="Prime badge" class="chat-badge"></a></div></span>' +
  '<a class="tw-link video-chat__message-author" href="/nora_9"><span><span class="chat-author__display-name" data-a-target="chat-message-username" data-a-user="nora_9" data-test-selector="message-username">Nora_9</span></span></a>' +
  '<div class="video-chat__message"><span>:</span><span><span class="text-fragment" data-a-target="chat-message-text">hello KEKW</span><div><div><div tabindex="0"><img alt="Kappa" class="chat-line__message--emote"></div></div></div></span></div>' +
  '</div><div class="video-chat__message-menu"><div></div></div></div></div></div></li></ul></div></div>';

type FakeFiber = { memoizedProps: Record<string, unknown>; return: FakeFiber | null };

/** A chain of fibers, the first item nearest the element. */
const chain = (props: Record<string, unknown>[]): FakeFiber | null =>
  props.reduceRight<FakeFiber | null>((up, p) => ({ memoizedProps: p, return: up }), null);

/**
 * The React props above a replay line and the replay list on twitch.tv (November 2026), with fake
 * IDs: the line's component two fibers up holds `messageContext` ({ author, comment }, the
 * commenter as a bare ID string); about 50 fibers above the list sits the chat panel with
 * `channelID` and `channelLogin`, and nearer components have `channelID` alone.
 */
export function twitchReplayProps(): { line: FakeFiber | null; list: FakeFiber | null } {
  const filler = (n: number) => Array.from({ length: n }, (_, i) => ({ className: `Layout-${i}` }));
  const messageContext = {
    author: { id: '1000001', name: 'nora_9', displayName: 'Nora_9' },
    comment: {
      channelId: '2000002',
      commenter: '1000001',
      videoId: '3000003',
      contentOffset: 3588,
      id: '00000000-0000-4000-8000-000000000001',
      message: { id: 'fake', isAction: false, tokens: [], userColor: '#DAA520' },
      userBadges: { bits: '1000' },
    },
  };
  const line = chain([{ className: 'vod-message' }, { className: 'vod-message', display: 'flex' }, { messageContext, currentUser: null, timeStampOffset: 3588 }, ...filler(8)]);
  const list = chain([
    { className: 'video-chat__message-list-wrapper', tabIndex: -1 },
    ...filler(32),
    { currentVideoTime: 3607, videoID: '3000003', channelID: '2000002', blockedUsers: {} },
    ...filler(17),
    { videoID: '3000003', channelLogin: 'Nora_Channel', channelID: '2000002' },
    ...filler(10),
  ]);
  return { line, list };
}

export const KICK_FIXTURES: Record<string, string> = {
  sidebar: '<div id="sidebar-wrapper" data-fixture></div>',
  sidebarFollowing: '<div id="sidebar-wrapper"><div data-testid="sidebar-following" data-fixture></div></div>',
  sidebarRecommended: '<div id="sidebar-wrapper"><div data-testid="sidebar-recommended" data-fixture></div></div>',
  pinned: '<div data-testid="pinned-message" data-fixture></div>',
  predictions: '<div data-testid="prediction-card" data-fixture></div>',
  giftBanners: '<div data-testid="gift-banner" data-fixture></div>',
  leaderboard: '<div id="channel-chatroom"><div data-testid="gift-leaderboard" data-fixture></div></div>',
  emoteButton: '<button id="chat-emotes-btn" data-fixture></button>',
  kicksButton: '<button data-testid="kicks-gift-button" data-fixture></button>',
};


/** A chat list with two messages, the box and the button slot, as on each site. */
export const TWITCH_CHAT =
  '<div data-test-selector="chat-scrollable-area__message-container">' +
  ['one', 'two'].map((t) => `<div class="chat-line__message" data-a-target="chat-line-message"><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name">nora</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${t}</span></span></div>`).join('') +
  '</div><div><button data-a-target="emote-picker-button"></button></div><div data-a-target="chat-input" contenteditable="true"></div><button data-a-target="chat-send-button">Chat</button>';

export const KICK_CHAT =
  '<div id="chatroom-messages">' +
  ['one', 'two'].map((t, i) => `<div data-index="${i}"><div><span>02:06 AM</span><div><button title="nora">nora</button></div><span aria-hidden="true">:&nbsp;</span><span class="font-normal">${t}</span></div></div>`).join('') +
  '</div><div><div data-testid="chat-input" contenteditable="true"></div></div><div id="slot"></div><button id="send-message-button">Send</button>';

/**
 * The top bar on twitch.tv, signed in: each item wrapped in a few divs as on the live site, the
 * cyex.tv button's neighbours (Get Bits, Get Ad-Free) and the controls on the right.
 */
export const TWITCH_TOP_BAR =
  '<nav class="top-nav" data-a-target="top-nav-container"><div class="left"><a href="/" aria-label="Twitch Home">Twitch</a></div><div class="search"><input type="search"></div>' +
  '<div class="right">' +
  '<div class="item"><div class="top-nav__prime"><button aria-label="Prime offers"></button></div></div>' +
  '<div class="item"><div><div><button data-a-target="top-nav-get-bits-button" aria-label="Get Bits">Get Bits</button></div></div></div>' +
  '<div class="item"><div><a href="https://www.twitch.tv/turbo" aria-label="Get Ad-Free">Get Ad-Free</a></div></div>' +
  '<div class="item"><div><button data-a-target="whisper-box-button" aria-label="Whispers"></button></div></div>' +
  '<div class="item"><div><button aria-label="Open Notifications"></button></div></div>' +
  '<div class="item"><button data-a-target="user-menu-toggle" aria-label="Open user menu"></button></div>' +
  '</div></nav>';

/** The top bar on kick.com, signed in: logo, search, then the notification and user buttons. Needs a live check. */
export const KICK_TOP_BAR =
  '<nav class="fixed top-0 flex"><div class="left"><a href="/">Kick</a></div><div class="middle"><input type="search"></div>' +
  '<div class="right"><button data-testid="notifications-button" aria-label="Notifications"></button><button data-testid="user-menu" aria-label="User menu"></button></div></nav>';
