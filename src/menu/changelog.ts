// What changed in each version, newest first. The menu's Changelog draws it and Home shows the
// newest entry. Dates as 2026/11/30; one short line per change, in the menu's voice.

export type ChangelogEntry = { version: string; date: string; items: string[] };

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.1.3',
    date: '2026/12/24',
    items: [
      'Kick: usercards with paints, badges, account facts, chat history and your notes. You can drag them.',
      'Kick: mentions, sounds, counts and emote use no longer miss messages while the tab is in the background or chat is paused.',
      'Kick: deleted messages keep their words, and past broadcasts keep their video times.',
      'Kick: emote cards, reply on every line, and a countdown for slow mode and timeouts.',
      'Kick: highlights, mentions, cyex.tv and 7TV badges, and your corner style and accent color.',
      'Chat pause keeps your place, also in very fast chats.',
      'Changing a setting no longer makes emotes, badges and paints flicker.',
      'The emote menu opens on your channel’s emotes and shows the one you point at large.',
      'Chat width works in theatre mode, and its grip is easier to grab.',
      'Usercards keep their size while details load.',
      'Mod tools say so when a ban or timeout could not be sent, and streamer mode also hides your private notes.',
      'The question before cheering Bits also comes for your own commands and the Send button.',
      'Tab and the list after “:” know Twitch’s and Kick’s own emotes too.',
      'The settings button is there in chat popouts, theatre mode and narrow windows.',
      'Long streams no longer make the tab use more and more memory.',
      'Setup asks about recent chat history, and Home links to help, privacy and source.',
      'New defaults, if you never changed them: recent chat history is on, and usercards read messages from it instead of logs.cyex.app.',
      'Zero-width emotes now sit on top of emoji, Twitch emotes and other extensions’ emotes too.',
      'Reply sits at the end of a Twitch message. Pin is at the top right for moderators. The Copy button is gone.',
      'Twitch chat does less work as new messages arrive. Usercards take up less space.',
      'See emote counts from this browser on your channel dashboard.',
      'Help estimate channel emote use with an optional switch in Emotes. Counts can have gaps.',
      'Clearer access prompts for earlier messages and more consistent chat pause notices.',
      'Changing a setting keeps deleted messages, folded repeats and your last read mark in chat.',
      'Emotes, badges and paints come back by themselves after a provider was down.',
      'Unsent messages stay with their channel, and Tab completes from the first word.',
      'Switches ask for browser access only when they need it, and unused access is given back.',
      'Settings search knows more everyday words, and settings that need another one say so.',
      'Buttons, menus and cards share one look on Twitch and Kick, in both themes and corner styles.',
    ],
  },
  {
    version: '0.1.2',
    date: '2026/12/14',
    items: [
      'Available from the Chrome Web Store and Firefox Add-ons, and updates itself from there.',
      'Small fixes from the stores’ automatic checks.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026/11/30',
    items: [
      'A cyex.tv button in the Twitch and Kick top bar opens every setting in a menu over the page.',
      'Settings are grouped into categories with sub-pages, with one search across all of them.',
      'Emotes from cyex.tv, 7TV, BetterTTV and FrankerFaceZ in chat, in an order you pick.',
      'Badges and name paints from cyex.tv, 7TV, BetterTTV, FrankerFaceZ and cyex deck.',
      'Chat looks: deleted messages, timestamps, readable name colors, text size, font, line height and repeats.',
      'Highlights for your name, words and people, with sounds, a mentions list and never-highlight names.',
      'Filters to hide words or people, only for you.',
      'Usercard extras: their messages in this chat, and your own nicknames and notes.',
      'Writing: Tab completion, an emote menu with favorites, and keyboard shortcuts.',
      'Hide parts of Twitch and Kick you don’t use, and claim bonus points on Twitch.',
      'Switch the extension off per channel, back up your settings to a file, and pick the theme.',
    ],
  },
];
