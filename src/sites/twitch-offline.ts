// Twitch's still offline picture: a `div` with a CSS background, the first layer of the player's
// overlay, drawn only for an offline channel that has set one (checked on twitch.tv 2026/12/23).
// Its class names are generated, so the picture's own address is the anchor. Shared by the
// adapter and the page script, which names the channel it belongs to (`OFFLINE_TAG`).
export const TWITCH_OFFLINE_PICTURE = ['.video-player__overlay > div[style*="channel_offline_image"]', '[data-a-target="video-player"] div[style*="channel_offline_image"]'] as const;

/** On the picture: `login:id` of the channel the player and the chat both show. */
export const OFFLINE_TAG = 'data-cyextv-offline';
