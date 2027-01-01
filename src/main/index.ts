// Runs in the page's own world (manifest `world: "MAIN"`), because Twitch and Kick keep the
// sender's and the channel's IDs only in their React props, which content scripts can't see.
// It copies what the content script needs onto `data-cyextv-*` attributes and does nothing
// else, with one exception: on Twitch it answers the user card's request for that person's
// messages from Twitch's mod view, through the page's own GraphQL client (./modlogs.ts).
//
// - each chat message: `data-cyextv-uid` (the sender's platform user ID), `data-cyextv-first`
//   (Twitch: the sender's first message in the channel), and for the mod tools `data-cyextv-msgid`
//   (Twitch's message id), `data-cyextv-badges` (the sender's badge names) and `data-cyextv-flags`
//   (Twitch's mod-only flags: monitored, restricted, raider, returning), for the built-in
//   highlights `data-cyextv-reply` (the login it replies to) and `data-cyextv-redeemed`
//   (highlighted with channel points);
// - Twitch notice rows: `data-cyextv-notice` (sub, raid, announcement or streak);
// - <html>: `data-cyextv-channel` (Twitch's channel ID), `data-cyextv-others` (other emote
//   extensions found: 7tv, bttv, ffz), `data-cyextv-role` (Twitch: broadcaster, mod or none in this chat);
// - Twitch's offline picture: `data-cyextv-offline` (its channel, `login:id`), for offline screens;
// - the message pinned over chat, on both sites: `data-cyextv-uid` (./pins.ts);
// - chat replay lines (past broadcasts, clips): `data-cyextv-uid`, and on <html> the video owner's
//   `data-cyextv-channel` and `data-cyextv-channel-login`;
// - <html> `data-cyextv-self-id`: the signed-in viewer's own ID, on both sites;
// - Kick: <html> `data-cyextv-self` (the signed-in name, from Kick's own user endpoint), on rows
//   `data-cyextv-sent` (when, and the message's ID), `data-cyextv-replay` (a past broadcast's or
//   clip's chat) and `data-cyextv-removed` (deleted), and while the content script asks, every
//   message Kick holds, drawn or not (./kick-feed.ts);
// - only while the content script asks (`data-cyextv-want-stats` on <html>, the stats overlay):
//   `data-cyextv-player-stats`, numbers read from Twitch's player once a second.
import {
  badgeInfo,
  hydrated,
  publicCard,
  kickSelf,
  tagKickLine,
  watchKickChat,
  statsText,
  twitchChannelId,
  twitchExtras,
  twitchFirst,
  twitchKinds,
  twitchMessage,
  twitchLine,
  twitchNotice,
  twitchOffline,
  twitchPlayerStats,
  twitchReplayChannel,
  twitchReplaySender,
  twitchSender,
  openMention,
  badgeCatalogue,
  twitchViewerRole,
  twitchViewerId,
} from './react';
import { listenKickFeed } from './kick-feed';
import { watchPins } from './pins';
import { listenProfiles } from './card-profile';
import { listen } from './modlogs';
import { listenInsert, listenKickInsert } from './insert';
import { listen as listenEmotes } from './site-emotes';
import { HYDRATED_EVENT } from '../sites/hydrated';
import { clipLines } from '../sites/clip-lines';
import { OFFLINE_TAG, TWITCH_OFFLINE_PICTURE } from '../sites/twitch-offline';
import { noticeFromMarkup, TWITCH_NOTICE } from '../sites/twitch-notices';

const TWITCH_MESSAGE = '[data-a-target="chat-line-message"]';
const KICK_MESSAGE = '#chatroom-messages [data-index]';
const TWITCH_REPLAY = '.vod-message';
const TWITCH_REPLAY_LIST = '.video-chat__message-list-wrapper';

const kick = location.hostname.endsWith('kick.com');
const html = document.documentElement;

function tag(el: Element) {
  if (kick) {
    if (!tagKickLine(el)) again(el);
    return;
  }
  if (el.hasAttribute('data-cyextv-uid')) return;
  const message = twitchMessage(el);
  const user = message?.user as {userID?: unknown; color?: unknown} | undefined;
  const id = typeof user?.userID === 'string' && /^\d+$/.test(user.userID) ? user.userID : twitchSender(el);
  if (typeof message?.isFirstMsg === 'boolean' ? message.isFirstMsg : twitchFirst(el)) el.setAttribute('data-cyextv-first', '');
  const color = user?.color ?? message?.color;
  if (typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)) el.setAttribute('data-cyextv-chat-color', color);
  const line = twitchLine(el, message);
  if (line.id) el.setAttribute('data-cyextv-msgid', line.id);
  if (line.badges) el.setAttribute('data-cyextv-badges', line.badges);
  if (line.flags) el.setAttribute('data-cyextv-flags', line.flags);
  // Chat features: /me lines (`data-cyextv-action`), shared chat lines from other channels (`data-cyextv-shared`).
  const kinds = twitchKinds(el, html.dataset.cyextvChannel ?? null, message);
  if (kinds.action) el.setAttribute('data-cyextv-action', '');
  if (kinds.shared) el.setAttribute('data-cyextv-shared', '');
  // Built-in highlights: who the line replies to, and channel-point highlights.
  const extras = twitchExtras(el, message);
  if (extras.reply) el.setAttribute('data-cyextv-reply', extras.reply);
  if (extras.redeemed) el.setAttribute('data-cyextv-redeemed', '');
  if (id) el.setAttribute('data-cyextv-uid', id);
  else again(el);
}

/** Props not there yet (a line drawn before React filled it in): try again on the next look. */
function again(el: Element) {
  if (retry.size < RETRY_MAX && (tries.get(el) ?? 0) < RETRY_TRIES) {
    tries.set(el, (tries.get(el) ?? 0) + 1);
    retry.add(el);
  }
}

/** Lines without a sender yet, looked at again (at most this many). */
const RETRY_MAX = 200;
const retry = new Set<Element>();
/** Each line is looked at again a few times only (system lines never get a sender). */
const RETRY_TRIES = 4;
const tries = new WeakMap<Element, number>();

function tagNotice(el: Element) {
  if (el.getAttribute('data-cyextv-notice') || el.parentElement?.closest(TWITCH_NOTICE)) return;
  const kind = twitchNotice(el) ?? noticeFromMarkup(el);
  if (kind || !el.hasAttribute('data-cyextv-notice')) el.setAttribute('data-cyextv-notice', kind ?? '');
}

/** Tags the chat lines (and notice rows, replay lines) in or at `root`. */
function tagIn(root: Element | Document, replay = !!document.querySelector(TWITCH_REPLAY_LIST)) {
  // An ordinary chat line cannot contain another line or a notice.
  if (!kick && root instanceof Element && root.matches(TWITCH_MESSAGE)) {
    tag(root);
    return;
  }
  const each = (sel: string, fn: (el: Element) => void) => {
    if (root instanceof Element && root.matches(sel)) fn(root);
    root.querySelectorAll(sel).forEach(fn);
  };
  each(kick ? KICK_MESSAGE : TWITCH_MESSAGE, tag);
  if (kick) return;
  each(TWITCH_NOTICE, tagNotice);
  clipLines(root).forEach(tagReplay);
  if (!replay) return;
  each(TWITCH_REPLAY, tagReplay);
}

function tagReplay(el: Element) {
  if (el.hasAttribute('data-cyextv-uid')) return;
  const id = twitchReplaySender(el);
  if (id) el.setAttribute('data-cyextv-uid', id);
}

/** Looks left for an offline picture whose channel the props don't name yet. */
const OFFLINE_TRIES = 20;
let offlineTries = OFFLINE_TRIES;
function tagOffline(chat: Element | null) {
  const picture = document.querySelector(TWITCH_OFFLINE_PICTURE.join(', '));
  if (!picture) {
    offlineTries = OFFLINE_TRIES;
    return;
  }
  const channel = chat ? twitchOffline(picture, chat) : null;
  if (channel) {
    offlineTries = OFFLINE_TRIES;
    if (picture.getAttribute(OFFLINE_TAG) !== channel) picture.setAttribute(OFFLINE_TAG, channel);
    return;
  }
  picture.removeAttribute(OFFLINE_TAG);
  if (offlineTries-- > 0) setTimeout(soonMeta, 500);
}

/** The message pinned over chat, looked for with each batch of the page's changes. */
const pins = watchPins(document, kick);

/** The channel, your role and a replay's owner, read from the page's props above the lists. */
function meta() {
  for (const el of [...retry]) {
    retry.delete(el);
    if (el.isConnected) tag(el);
  }
  if (!kick) {
    const container = document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]');
    tagOffline(container);
    const channel = container ? twitchChannelId(container) : null;
    if (channel && html.dataset.cyextvChannel !== channel) html.dataset.cyextvChannel = channel;
    const role = container ? twitchViewerRole(container) : null;
    const viewer = container ? twitchViewerId(container) : null;
    if (viewer && html.dataset.cyextvSelfId !== viewer) html.dataset.cyextvSelfId = viewer;
    if (html.dataset.cyextvPresence === 'on') {
      if (viewer && html.dataset.cyextvViewer !== viewer) html.dataset.cyextvViewer = viewer;
      else if (!viewer) delete html.dataset.cyextvViewer;
    }
    if (role && html.dataset.cyextvRole !== role) html.dataset.cyextvRole = role;
    const clip = container ? [] : clipLines(document);
    const replay = document.querySelector(TWITCH_REPLAY_LIST) ?? clip[0];
    if (replay) {
      // Lines drawn before React filled in their props: the list is short, so look again here.
      replay.querySelectorAll(`${TWITCH_REPLAY}:not([data-cyextv-uid])`).forEach(tagReplay);
      clip.forEach(tagReplay);
      // A live chat on the same page names the channel already.
      const owner = container ? null : twitchReplayChannel(replay);
      if (owner && html.dataset.cyextvChannel !== owner.id) html.dataset.cyextvChannel = owner.id;
      if (owner && html.dataset.cyextvChannelLogin !== owner.login) html.dataset.cyextvChannelLogin = owner.login;
    }
  }
}

// The stats overlay: Twitch's player is read once a second, only while the content script asks.
let statsTimer: ReturnType<typeof setInterval> | null = null;
function stats() {
  const want = !kick && html.hasAttribute('data-cyextv-want-stats');
  if (want && !statsTimer) {
    statsTimer = setInterval(() => {
      const video = document.querySelector('.video-player video, [data-a-target="video-player"] video');
      const s = video ? twitchPlayerStats(video) : null;
      const text = s ? statsText(s) : '';
      if (text) html.setAttribute('data-cyextv-player-stats', text);
      else html.removeAttribute('data-cyextv-player-stats');
    }, 1000);
  } else if (!want && statsTimer) {
    clearInterval(statsTimer);
    statsTimer = null;
    html.removeAttribute('data-cyextv-player-stats');
  }
}
new MutationObserver(stats).observe(html, { attributes: true, attributeFilter: ['data-cyextv-want-stats'] });
stats();

function others(): string {
  const w = window as unknown as Record<string, unknown>;
  const found: string[] = [];
  if (document.querySelector('[id^="seventv"], [class*="seventv-"]')) found.push('7tv');
  if ('BetterTTV' in w || document.querySelector('[id^="bttv-"], [class*="bttv-"]')) found.push('bttv');
  if ('FrankerFaceZ' in w || 'ffz' in w) found.push('ffz');
  return found.join(',');
}

// Only what was added is looked at (Twitch changes far more of its page every second than chat);
// the props above the lists are read at most every META_MS.
const META_MS = 250;
let added = new Set<Element>();
let queued = false;
let metaTimer: ReturnType<typeof setTimeout> | null = null;
let metaAt = 0;
function soonMeta() {
  if (metaTimer) return;
  metaTimer = setTimeout(() => {
    metaTimer = null;
    metaAt = Date.now();
    meta();
  }, Math.max(0, META_MS - (Date.now() - metaAt)));
}
// A quiet room may have no new lines after the socket connects.
if (!kick) new MutationObserver(soonMeta).observe(html, { attributes: true, attributeFilter: ['data-cyextv-presence'] });
function flush() {
  if (queued || !added.size) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    const batch = added;
    added = new Set<Element>();
    // Replay lines only live inside a replay list. Avoid scanning the document per batch.
    for (const n of batch) {
      if (!n.isConnected) continue;
      // Hydration often adds both a subtree and its descendants in one delivery.
      let parent = n.parentElement;
      while (parent && !batch.has(parent)) parent = parent.parentElement;
      if (parent) continue;
      const replay = !kick && !n.matches(TWITCH_MESSAGE) && !!(n.closest(TWITCH_REPLAY_LIST) || n.querySelector(TWITCH_REPLAY_LIST));
      tagIn(n, replay);
    }
    pins.look();
    soonMeta();
  });
}
function watchTwitch() {
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.addedNodes.length && r.target instanceof Element) {
        // Only revisit previously seen empty shells when their contents arrive.
        const notice = r.target.closest('[data-cyextv-notice=""]');
        if (notice) tagNotice(notice);
      }
      for (const n of r.addedNodes) {
        if (!(n instanceof Element) || n.hasAttribute('data-cyextv') || n.classList.contains('cyextv-emote') || n.classList.contains('cyextv-badges')) continue;
        added.add(n);
      }
    }
    flush();
  }).observe(html, { childList: true, subtree: true });
}
if (kick) {
  // Kick: only the chat is watched.
  watchKickChat(document, (nodes) => {
    for (const n of nodes) added.add(n);
    flush();
  });
  // The pinned message opens outside the list.
  setInterval(pins.look, 500);
  void kickSelf(html);
  listenKickFeed(document);
} else watchTwitch();
tagIn(document);
meta();

// Other extensions load at their own pace; look for them for the first minute.
let checks = 0;
const timer = setInterval(() => {
  const found = others();
  if (html.dataset.cyextvOthers !== found) html.dataset.cyextvOthers = found;
  if (++checks >= 12) clearInterval(timer);
}, 5000);
html.dataset.cyextvOthers = others();
if (!kick) {
  listen(document);
  listenEmotes(document);
  listenProfiles(document);
  document.addEventListener('cyextv-public-card', e => {
    const link = e.target;
    if (link instanceof HTMLAnchorElement && link.closest('.viewer-card-header__display-name')) publicCard(link);
  });
  document.addEventListener('cyextv-badge-info', e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.matches(':is(.viewer-card button, [data-a-target="chat-badge"]) img[src*="/badges/v1/"]')) badgeInfo(img);
  });
  document.addEventListener('cyextv-badge-catalogue', e => {
    const list = e.target;
    if (list instanceof HTMLElement && list.matches('[data-test-selector="chat-scrollable-area__message-container"]')) {
      list.dataset.cyextvArt = JSON.stringify(badgeCatalogue(list));
    }
  });
  document.addEventListener('click', e => {
    if (!e.isTrusted || e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target instanceof Element && e.target.closest('[data-cyextv-at]');
    if (target && openMention(target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  listenInsert(document);
} else {
  listenKickInsert(document);
  document.addEventListener(HYDRATED_EVENT, (e) => {
    if (e.target instanceof Element && hydrated(e.target)) e.preventDefault();
  });
}
