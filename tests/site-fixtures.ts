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
  userNotices: '<div class="user-notice-line" data-cyextv-notice="sub" data-fixture></div>',
  watchStreaks: '<div class="user-notice-line" data-cyextv-notice="streak" data-fixture></div>',
  raids: '<div class="user-notice-line" data-cyextv-notice="raid" data-fixture></div>',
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
  '<div class="video-player"><video></video><div class="video-player__overlay"><div style="background-image: url(https://static-cdn.jtvnw.net/jtv_user_pictures/x-channel_offline_image-1920x1080.png)"></div></div><div data-a-target="player-overlay-click-handler"></div>' +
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

/** Chat over a clip as twitch.tv drew it in December 2026 (class names that say nothing left out): no hooks but the name's. */
export const TWITCH_CLIP_CHAT =
  '<main><div class="chatColumn--cFFEc"><div aria-hidden="true" class="Layout-sc-1xcs6mc-0">' +
  '<div class="Layout-sc-1xcs6mc-0"><span class="CoreText-sc-1txzju1-0"><span><div><img alt="Turbo badge" class="chat-badge"></div></span><span><span class="chat-author__display-name" data-a-target="chat-message-username" data-a-user="nora_9" data-test-selector="message-username" style="color: rgb(0, 206, 255);">Nora_9</span></span><span>:</span>' +
  '<span><span class="text-fragment" data-a-target="chat-message-text">hello KEKW </span><div><div><div tabindex="0"><img alt="Kappa" class="chat-line__message--emote"></div></div></div></span></span></div>' +
  '<div class="Layout-sc-1xcs6mc-0"><span class="CoreText-sc-1txzju1-0"><span></span><span><span class="chat-author__display-name" data-a-target="chat-message-username" data-a-user="olga" data-test-selector="message-username">olga</span></span><span>:</span><span><span class="text-fragment" data-a-target="chat-message-text">not really</span></span></span></div>' +
  '</div></div></main>';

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

/** One Kick chat line as on kick.com (2026-11): a virtualised row moved with translateY, Kick's own time, the name button, ": ", the text. */
const kickLine = (t: string, i: number) =>
  `<div data-index="${i}" class="absolute inset-x-0 top-0" style="transform: translateY(${i * 30}px);"><div class="group/message relative px-2 lg:px-3"><div class="w-full min-w-0 shrink-0 rounded-lg px-2 break-words">` +
  `<div class="inline-flex max-w-full flex-nowrap items-baseline"><span class="text-neutral pr-1 font-semibold whitespace-nowrap">02:06 AM</span><div class="inline-flex min-w-0 flex-nowrap items-baseline rounded cursor-pointer"><button class="inline font-bold truncate" title="nora">nora</button></div><span class="inline-flex font-bold" aria-hidden="true">:&nbsp;</span></div>` +
  `<span class="leading-[1.55] font-normal">${t}</span></div></div></div>`;

/** Kick's chat list with `lines`, inside the chatroom as on kick.com. */
export const kickChatList = (lines: string[], attrs = '') =>
  `<div id="channel-chatroom" class="h-full max-h-full w-full"${attrs}><div class="contents"><div class="relative flex flex-1"><div class="relative shrink grow"><div id="chatroom-messages" class="relative h-full w-full"><div class="no-scrollbar relative">` +
  lines.map(kickLine).join('') +
  '</div></div></div></div></div></div>';

export const KICK_CHAT =
  kickChatList(['one', 'two']) +
  '<div><div data-testid="chat-input" contenteditable="true"></div></div><div id="slot"></div><button id="send-message-button">Send</button>';

/**
 * Two copies of Kick's chat: Kick draws its chat in a different place for narrow windows (under the
 * player) and wide ones (on the right), and hides by width what it doesn't draw. `display: none`
 * stands in for Kick's width rules; the visible copy is the second.
 */
export const KICK_TWO_CHATS = `<div class="phone" style="display: none">${kickChatList(['hidden one', 'hidden two'])}</div><div class="desktop">${kickChatList(['one', 'two', 'three'])}</div>`;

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

// kick.com keeps two top bars in the page (2026-11): a phone one (`nav.z-navbar`: logo, then browse,
// language, search and Log In as icons) and the desktop one (`nav.z-[402]`: side bar toggle and logo,
// search, then the language globe, Log In and Sign Up), and hides one by window width.
// `display: none` stands in for Kick's width rules: here the phone bar is the hidden one.
const KICK_PHONE_BAR =
  '<nav class="fixed top-0 z-navbar flex" style="display: none"><a class="shrink-0" title="Home" href="/">Kick</a>' +
  '<div class="flex items-center gap-4"><a data-testid="navbar-browse" aria-label="Browse" href="/browse"></a><button data-testid="navbar-display-language" aria-label="Display language"></button>' +
  '<button data-testid="navbar-search" aria-label="Search"></button><button aria-label="Log In" data-testid="login"></button></div></nav>';
const kickDesktopBar = (right: string) =>
  '<nav class="fixed inset-x-0 top-0 z-[402] flex"><div class="flex grow-0 items-center gap-2.5"><button data-testid="sidebar-collapse" aria-label="Collapse sidebar"></button><a class="shrink-0" title="Home" href="/">Kick</a></div>' +
  '<div class="flex grow items-center justify-center"><div class="w-[300px] shrink-0"><form class="flex items-center gap-2"><input type="search" data-testid="search"></form></div></div>' +
  `<div class="flex items-center gap-2 right">${right}</div></nav>`;

/** The top bars on kick.com, signed out: the visible desktop bar ends with the language globe, Log In and Sign Up. */
export const KICK_TOP_BAR_SIGNED_OUT =
  KICK_PHONE_BAR +
  kickDesktopBar('<button data-testid="navbar-display-language" aria-haspopup="menu"></button><button data-testid="login">Log In</button><button data-testid="sign-up">Sign Up</button>');

/** The top bars on kick.com, signed in: notifications and the user menu on the right. Signed-in hooks need a live check. */
export const KICK_TOP_BAR =
  KICK_PHONE_BAR + kickDesktopBar('<button data-testid="notifications-button" aria-label="Notifications"></button><button data-testid="user-menu" aria-label="User menu"></button>');

const kickHeaderBar = (right: string) =>
  '<header class="fixed inset-x-0 top-0 z-[402] grid"><div class="relative flex"><div class="group/logo"><a title="Home" href="/"></a><div><button data-testid="sidebar-collapse" aria-label="Collapse sidebar"></button></div></div></div>' +
  '<nav aria-label="Home" class="group/header-nav"><a data-testid="sidebar-home" aria-label="Home" href="/"></a><a data-testid="sidebar-following" aria-label="Following" href="/following"></a><a data-testid="sidebar-browse" aria-label="Browse" href="/browse"></a>' +
  '<div class="ms-0 flex"><div data-search-control="true"><button aria-label="Search"></button></div></div></nav>' +
  `<div class="justify-end">${right}</div></header>`;
/** The top bar on kick.com since December 2026, signed out (captured 2026/12/23): a `header` of three groups. */
export const KICK_HEADER = kickHeaderBar('<button data-testid="navbar-display-language" aria-label="Display language"></button><button data-testid="login">Log in</button><button data-testid="sign-up">Sign up</button>');
/** The same bar signed in. Its right group couldn't be captured: the KICKs button has no hook on purpose. */
export const KICK_HEADER_SIGNED_IN = kickHeaderBar('<button id="kicks">KICKs</button><div><button data-testid="notifications-button"></button></div><button data-testid="user-menu"></button>');

/** Kick's side bar and the leaderboard over its chat (2026/12/23). */
export const KICK_SIDEBAR =
  '<div id="sidebar-wrapper"><section id="rec"><div data-sidebar-header="true"><span>You might also like</span></div><div class="contents"><a data-testid="sidebar-recommended-channel-1" href="/one"></a><a data-testid="sidebar-recommended-channel-2" href="/two"></a></div></section></div>';
export const KICK_LEADERBOARD =
  '<div id="channel-chatroom"><div data-display="grid" data-island-part=""><div id="lb" data-leaderboard="true"><button data-toggle="true" aria-label="Expand leaderboard"></button><div></div></div></div></div>';
/** Kick's own button while its chat is held, in the block of the entries (2026/12/23). */
export const KICK_PAUSED = '<div class="pointer-events-none grid"><div class="col-start-1"><button data-scope="button" data-part="root"><span data-part="label">Chat paused for scrolling</span></button></div></div>';

// Kick's chat and usercard as captured on kick.com (2026/12/22, signed out), names anonymised and
// the longer class lists trimmed.
const KICK_BADGES =
  '<div class="flex items-center gap-1 self-center pr-1">' +
  '<div class="inline-flex shrink-0 items-center size-[calc(1em*(18/13))] justify-center"><div class="flex items-center justify-center" data-state="closed"><svg></svg></div></div>' +
  '<div class="inline-flex shrink-0 items-center size-[calc(1em*(18/13))]"><div data-state="closed"><img width="72" alt="BadgeName" class="size-[calc(1em*(18/13))]" src="https://ext.cdn.kick.com/chat/badges/1.png?width=72,format=webp,quality=50"></div></div></div>';

const kickHeader = (login: string, badges: string) =>
  '<div class="inline-flex max-w-full flex-nowrap items-baseline">' +
  '<span class="text-neutral pr-1 font-semibold whitespace-nowrap" style="display: var(--chatroom-timestamps-display);">11:11 PM</span>' +
  '<div class="inline-flex min-w-0 flex-nowrap items-baseline rounded cursor-pointer">' +
  badges +
  `<button class="inline font-bold truncate" title="${login}" data-prevent-expand="true" style="color: rgb(49, 214, 194);">${login}</button></div>` +
  '<span class="inline-flex font-bold" aria-hidden="true">:&nbsp;</span></div>';

/** One of Kick's own emotes; wide ones are twice as wide and `object-contain`. */
export const kickEmote = (id: string, name: string, wide = false) =>
  `<span class="relative mx-px inline-block h-[1.2em] align-middle w-[calc(var(--chatroom-font-size)*${wide ? 56 : 28}/13)]" data-emote-id="${id}" data-emote-name="${name}">` +
  `<div class="absolute top-1/2 left-0 -translate-y-1/2" data-state="closed"><img class="h-full w-full${wide ? ' object-contain' : ''}" alt="${name}" draggable="false" src="https://files.kick.com/emotes/${id}/fullsize"></div></span>`;

const kickRow = (i: number, inner: string) =>
  `<div data-index="${i}" class="absolute inset-x-0 top-0" style="transform: translateY(${5 + i * 30}px);"><div class="next:px-1.5 group/message relative px-2 lg:px-3">${inner}</div></div>`;
const kickPlain = (content: string) => `<div class="w-full min-w-0 shrink-0 rounded-lg px-2 break-words betterhover:group-hover/message:bg-surface-bg-highest">${content}</div>`;
const kickText = (text: string) => `<span class="leading-[1.55] font-normal">${text}</span>`;

export const KICK_LIVE = {
  badged: kickRow(0, kickPlain(kickHeader('viewer1', KICK_BADGES) + kickText(`hello ${kickEmote('5747996', 'collectiblesGoldenKEKW')}`))),
  plain: kickRow(1, kickPlain(kickHeader('viewer2', '') + kickText('no badges here'))),
  reply: kickRow(
    2,
    '<div class="w-full min-w-0 shrink-0 rounded-lg px-2 flex flex-col py-1 wrap-break-word" data-state="closed">' +
      '<button class="w-full min-w-0 shrink-0 truncate text-left font-medium text-white/40 cursor-pointer"><svg></svg><span class="ml-1">Replying to <span>viewer2</span>: <span class="inline">original text</span></span></button>' +
      `<div class="w-full min-w-0 shrink-0 wrap-break-word">${kickHeader('viewer3', '')}${kickText('agreed')}</div></div>`,
  ),
  wide: kickRow(3, kickPlain(kickHeader('viewer4', '') + kickText(kickEmote('37226', 'wideEmote', true)))),
  divider: kickRow(4, '<div class="flex items-center gap-2"><div class="h-px grow bg-surface-fg-brand"></div><div class="text-sm font-semibold text-surface-fg-brand">New messages</div></div>'),
};

/** Kick's list holding `rows` (from KICK_LIVE). */
export const kickLiveList = (rows: string[] = Object.values(KICK_LIVE)) =>
  `<div id="channel-chatroom" data-is-resizing="false"><div data-chat-entries="true"><div id="chatroom-messages" data-testid="chatroom-messages" class="relative h-full w-full overflow-y-auto contain-strict"><div>${rows.join('')}</div></div></div></div>`;

/** Kick's usercard, a child of <body>; aria-hidden is "true" even while it shows. */
export const KICK_USERCARD =
  '<div id="user-identity" class="fixed z-dialog" aria-hidden="true"><div class="flex cursor-auto flex-col gap-2"><div class="flex w-full flex-col gap-4 rounded bg-surface-bg-default px-2">' +
  '<div class="aspect-[304/107] rounded-lg"><img alt="" src="/img/default-channel-banners/offline.webp"><button aria-label="Close"></button></div>' +
  '<div class="size-16.5 rounded-full"><img alt="viewer1" src="https://files.kick.com/images/user/1/profile_image/a.webp"></div>' +
  '<a href="https://kick.com/viewer1" title="viewer1" class="text-xl font-semibold">viewer1</a>' +
  '<div class="flex items-center flex-wrap justify-center gap-2"><div data-testid="identity-badge-sub_gifter"></div></div>' +
  '<div class="grid auto-cols-fr grid-flow-col"><div><span class="text-sm font-semibold">Joined</span><span class="text-xs text-surface-fg-subtle">Apr 18, 2023</span></div></div>' +
  '<div><button aria-label="Follow">Follow</button><button aria-label="Mute">Mute</button></div>' +
  '</div></div></div>';
