// Every chat feature, in the order they see a message. A feature group adds its factory here.
// Clean text comes first (so the rest see the words as shown), then ignores: a hidden message
// skips everything after it.
import { autoClaim } from './cleanup/auto-claim';
import { hideClutter } from './cleanup/hide-clutter';
import { hideEmotes } from './cleanup/hide-emote';
import { richTooltips } from './cleanup/rich-tooltips';
import { emoteMenu, tabComplete } from './composer';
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
import { playerStats, skipMature, videoClick } from './page/player';
import { sideExpand, sidePreview } from './page/sidebar';
import { streamerMode } from './streamer/index';
import type { Feature } from './types';

export type FeatureFactory = () => Feature;

export const FEATURES: FeatureFactory[] = [
  cleanMessages,
  ignores,
  highlights,
  repeats,
  ...LOOKS,
  hideClutter,
  hideEmotes,
  autoClaim,
  richTooltips,
  nicknames,
  usercardNotes,
  usercardMessages,
  // After the looks (timestamps): mod buttons go in front of them.
  () => moderation(),
  keepOnClear,
  shortcuts,
  tabComplete,
  emoteMenu,
  emoteClick,
  linkPreviews,
  translate,
  liveAlerts,
  // Page features: nothing per message, only the page around chat.
  streamerMode,
  skipMature,
  playerStats,
  videoClick,
  sidePreview,
  sideExpand,
  whispersHide,
  claimDrops,
  // Only places its block; the app processes those lines like any other.
  history,
];
