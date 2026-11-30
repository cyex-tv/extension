// Runs in the page's own world (manifest `world: "MAIN"`), because Twitch and Kick keep the
// sender's and the channel's IDs only in their React props, which content scripts can't see.
// It copies what the content script needs onto `data-cyextv-*` attributes and does nothing
// else, with one exception: on Twitch it answers the user card's request for that person's
// messages from Twitch's mod view, through the page's own GraphQL client (./modlogs.ts).
//
// - each chat message: `data-cyextv-uid` (the sender's platform user ID), `data-cyextv-first`
//   (Twitch: the sender's first message in the channel), and for the mod tools `data-cyextv-msgid`
//   (Twitch's message id), `data-cyextv-badges` (the sender's badge names) and `data-cyextv-flags`
//   (Twitch's mod-only flags: monitored, restricted, raider, returning);
// - <html>: `data-cyextv-channel` (Twitch's channel ID), `data-cyextv-others` (other emote
//   extensions found: 7tv, bttv, ffz), `data-cyextv-role` (Twitch: broadcaster, mod or none in this chat);
// - chat replay lines (past broadcasts, clips): `data-cyextv-uid`, and on <html> the video owner's
//   `data-cyextv-channel` and `data-cyextv-channel-login`;
// - only while the content script asks (`data-cyextv-want-stats` on <html>, the stats overlay):
//   `data-cyextv-player-stats`, numbers read from Twitch's player once a second.
import {
  kickBadges,
  kickSender,
  statsText,
  twitchChannelId,
  twitchFirst,
  twitchKinds,
  twitchLine,
  twitchPlayerStats,
  twitchReplayChannel,
  twitchReplaySender,
  twitchSender,
  twitchViewerRole,
} from './react';
import { listen } from './modlogs';

const TWITCH_MESSAGE = '[data-a-target="chat-line-message"]';
const KICK_MESSAGE = '#chatroom-messages [data-index]';
const TWITCH_REPLAY = '.vod-message';
const TWITCH_REPLAY_LIST = '.video-chat__message-list-wrapper';

const kick = location.hostname.endsWith('kick.com');
const html = document.documentElement;

function tag(el: Element) {
  if (el.hasAttribute('data-cyextv-uid')) return;
  const id = kick ? kickSender(el) : twitchSender(el);
  if (!kick && twitchFirst(el)) el.setAttribute('data-cyextv-first', '');
  if (kick) {
    const badges = kickBadges(el);
    if (badges) el.setAttribute('data-cyextv-badges', badges);
  } else {
    const line = twitchLine(el);
    if (line.id) el.setAttribute('data-cyextv-msgid', line.id);
    if (line.badges) el.setAttribute('data-cyextv-badges', line.badges);
    if (line.flags) el.setAttribute('data-cyextv-flags', line.flags);
    // Chat features: /me lines (`data-cyextv-action`), shared chat lines from other channels (`data-cyextv-shared`).
    const kinds = twitchKinds(el, html.dataset.cyextvChannel ?? null);
    if (kinds.action) el.setAttribute('data-cyextv-action', '');
    if (kinds.shared) el.setAttribute('data-cyextv-shared', '');
  }
  if (id) el.setAttribute('data-cyextv-uid', id);
}

function scan(root: ParentNode) {
  root.querySelectorAll(kick ? KICK_MESSAGE : TWITCH_MESSAGE).forEach(tag);
  if (!kick) {
    const container = document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]');
    const channel = container ? twitchChannelId(container) : null;
    if (channel && html.dataset.cyextvChannel !== channel) html.dataset.cyextvChannel = channel;
    const role = container ? twitchViewerRole(container) : null;
    if (role && html.dataset.cyextvRole !== role) html.dataset.cyextvRole = role;
    const replay = document.querySelector(TWITCH_REPLAY_LIST);
    if (replay) {
      root.querySelectorAll(TWITCH_REPLAY).forEach((el) => {
        if (el.hasAttribute('data-cyextv-uid')) return;
        const id = twitchReplaySender(el);
        if (id) el.setAttribute('data-cyextv-uid', id);
      });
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

let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    scan(document);
  });
}).observe(html, { childList: true, subtree: true });
scan(document);

// Other extensions load at their own pace; look for them for the first minute.
let checks = 0;
const timer = setInterval(() => {
  const found = others();
  if (html.dataset.cyextvOthers !== found) html.dataset.cyextvOthers = found;
  if (++checks >= 12) clearInterval(timer);
}, 5000);
html.dataset.cyextvOthers = others();
if (!kick) listen(document);
