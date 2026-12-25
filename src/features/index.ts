import { inlineReply } from './actions/reply';
// Every chat feature, in the order they see a message. A feature group adds its factory here.
// Clean text comes first (so the rest see the words as shown), then ignores: a hidden message
// skips everything after it.
import { autoClaim } from './cleanup/auto-claim';
import { hideClutter } from './cleanup/hide-clutter';
import { hideEmotes } from './cleanup/hide-emote';
import { richTooltips } from './cleanup/rich-tooltips';
import { emoteMenu, tabComplete } from './composer';
import { badgeCard } from './composer/badge-card';
import { emoteClick } from './composer/emote-click';
import { highlights, ignores } from './highlights';
import { cleanMessages } from './looks/clean';
import { LOOKS } from './looks/index';
import { repeats } from './looks/repeats';
import { keepOnClear, moderation } from './moderation';
import { nicknames } from './people/notes';
import { usercardNotes } from './people/notes-card';
import { shortcuts } from './people/shortcuts';
import { history } from './history/index';
import { linkPreviews } from './links/index';
import { liveAlerts } from './notify/live';
import { translate } from './translate/index';
import { usercardMessages } from './people/usercard';
// Page features (player, side bar, whispers, drops) and streamer mode.
import { claimDrops, whispersHide } from './page/misc';
import { offlineScreens } from './page/offline';
import { playerStats, skipMature, videoClick } from './page/player';
import { sideExpand, sidePreview } from './page/sidebar';
import { streamerMode } from './streamer/index';
import type { Feature } from './types';
// Deck parity, chat part: pause, built-in highlights, emote changes, plain names, own colours, hotkeys.
import { chatLayout } from './scroll/chat-layout';
import { chatPause } from './scroll/pause';
import { noticeHighlights } from './highlights/notices';
import { emoteChanges } from './emotes/changes';
import { plainNameLinks } from './names/plain';
import { userColors } from './people/colors';
import { lineSelect } from './scroll/select';
// Chat parity (names, lines, similar messages, badge highlights, message box, emote looks).
import { badgeHighlights, highlightLook } from './highlights/badges';
import { nameClicks } from './names/clicks';
import { nameDisplay } from './names/display';
import { scrollMarks } from './lines/marks';
import { similarMessages } from './lines/similar';
import { daySeparators, hideShared, meStyle, mentionStyle } from './lines/messages';
import { composerSend } from './composer/send';
import { quickReplies } from './composer/quick';
import { emoteSuggest } from './composer/suggest';
import { emoteAliases } from './emotes/aliases';
import { emoteLooks } from './emotes/looks';
// Deck tools (user card facts, message box helpers, the notification bell).
import { hoverNames } from './cleanup/hover-names';
import { cardFacts } from './people/card-facts';
import { chatBox } from './composer/box';
import { bellAlerts } from './notify/bell';

export type FeatureFactory = () => Feature;

export const FEATURES: FeatureFactory[] = [
  cleanMessages,
  ignores,
  highlights,
  // Chat parity: badge highlights take what the word and people rules left; the rest read the marks.
  badgeHighlights,
  highlightLook,
  similarMessages,
  scrollMarks,
  repeats,
  ...LOOKS,
  hideClutter,
  hideEmotes,
  emoteLooks,
  emoteAliases,
  autoClaim,
  richTooltips,
  hoverNames,
  nicknames,
  usercardNotes,
  usercardMessages,
  // Deck tools: ahead of our other parts of the card.
  () => cardFacts(),
  // After the nicknames and paints: names and mentions read the final look.
  nameDisplay,
  nameClicks,
  mentionStyle,
  meStyle,
  daySeparators,
  hideShared,
  // After the looks (timestamps): mod buttons go in front of them.
  () => moderation(),
  keepOnClear,
  shortcuts,
  tabComplete,
  emoteMenu,
  emoteClick,
  badgeCard,
  () => emoteSuggest(),
  // Deck tools: before the send handler, so a big cheer is asked about first.
  () => chatBox(),
  () => composerSend(),
  () => quickReplies(),
  linkPreviews,
  translate,
  inlineReply,
  liveAlerts,
  // Deck tools.
  bellAlerts,
  // Page features: nothing per message, only the page around chat.
  streamerMode,
  skipMature,
  playerStats,
  videoClick,
  offlineScreens,
  sidePreview,
  sideExpand,
  whispersHide,
  claimDrops,
  // Only places its block; the app processes those lines like any other.
  history,
  // Deck parity, chat part. Pause counts the lines that came in, after everything else drew them.
  chatLayout,
  chatPause,
  noticeHighlights,
  emoteChanges,
  // After the names are drawn (nicknames, display): plain names read them, your colours go on them.
  plainNameLinks,
  () => userColors(),
  lineSelect,
];
