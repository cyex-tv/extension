// What changed in each version, newest first. The menu's Changelog draws it and Home shows the
// newest entry. Dates as 2026/11/30; one short line per change, in the menu's voice.

export type ChangelogEntry = { version: string; date: string; items: string[] };

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.1.8',
    date: '2027/01/02',
    items: [
      'Sync favorites: connect your cyex.tv account and your favorite emotes follow you to your other browsers. It’s off until you connect, in the settings or the emote menu’s Favorites tab.',
    ],
  },
  {
    version: '0.1.7',
    date: '2027/01/01',
    items: [
      'Your personal cyex.tv emotes are in the emote menu, and Tab and “:” suggest them too, from the moment you open a chat.',
      'When someone changes their badge, paint or name font, you see it in chat right away.',
      'The reply button stands right after the message, or beside the pin button when the line is full. The two have the same shape and never overlap.',
      'The pin button is inside the hovered line’s box, and emotes on Kick no longer touch the line below.',
      'With line buttons on, Twitch’s and Kick’s own buttons for the same actions are hidden, so none shows twice.',
      'The pinned message over chat shows emotes, the sender’s personal ones too, and their paint and name font.',
      'Hiding Kick’s pinned message works with Kick’s new chat header.',
    ],
  },
  {
    version: '0.1.6',
    date: '2026/12/30',
    items: [
      'Typing “:” shows one short list of emotes, five at most. Twitch’s own long list no longer opens over it.',
      'The list keeps up when you delete letters, and goes away when the message box is empty.',
      'Emote and badge cards close as soon as you press anywhere outside them, on the video too.',
    ],
  },
  {
    version: '0.1.5',
    date: '2026/12/30',
    items: [
      'Clicking a name inside a message always opens that person’s usercard.',
      'The mod buttons on a usercard show whose card it is, and only the site’s own badges count as a mod or the streamer.',
      'Emote effects stay inside their own message.',
      'A cheer that is also the name of an emote always asks before it’s sent.',
      'Regex rules read the whole message, not just its start.',
      'Imported settings keep buttons that send commands switched off until you turn them on.',
      'Changed emotes, badges and paints load with fewer requests.',
    ],
  },
  {
    version: '0.1.4',
    date: '2026/12/26',
    items: [
      'cyex.tv subscribers can pick a font for their name. You see it in chat, in mentions and on usercards, together with their paint.',
      'Don’t want them? Turn off “Name fonts” under Emotes, Providers.',
      'Pointing at a badge shows its real name, not its description. On Kick the label looks like Kick’s own.',
      'Large animated paints load much faster.',
      'In the emote card, the picture no longer covers the emote’s name.',
      'Our Discord and X are one click away, on the menu’s Home page and in the toolbar pop-up.',
    ],
  },
  {
    version: '0.1.3',
    date: '2026/12/25',
    items: [
      'Kick gets usercards with paints, badges, chat history and your notes, plus emote cards, replies on every message, highlights and mentions.',
      'On Kick, nothing is missed while the tab is in the background or chat is paused, and deleted messages stay readable.',
      'The emote menu opens on your channel’s emotes and shows the one you point at large. Tab and “:” know Twitch’s and Kick’s own emotes too.',
      'Pressing Tab shows a small preview above the message box: the emote you picked, and the ones the next Tab brings.',
      'Click any badge for a small card with all the badges that person wears. Badges and paints show their name when you point at them.',
      'Channels’ own FrankerFaceZ mod and VIP badges now show on Twitch.',
      'Zero-width emotes now sit on top of emoji, Twitch emotes and other extensions’ emotes.',
      'Sharp corners and hidden avatars now cover stories, Streaming Together, Hype Trains and co-streams in the side bar.',
      'Buttons, menus and cards look the same everywhere, and usercards are more compact.',
      'Setup is shorter and takes you straight to Twitch, Kick or cyex.tv.',
      'New defaults, if you never changed them: recent chat history is on, and usercards read messages from it instead of logs.cyex.app.',
      'Reply sits at the end of a Twitch message, Pin at the top right for moderators. The Copy button is gone.',
      'Unsent messages stay with their channel, and chat pause keeps your place.',
      'Mod tools tell you when a ban or timeout didn’t go through. Streamer mode also hides your private notes.',
      'Cheering Bits asks first, also with your own commands and the Send button.',
      'The settings button is there in popouts, theatre mode and narrow windows. Chat width works in theatre mode too.',
      'See emote counts from this browser on your channel dashboard. You can also help count, with an optional switch under Emotes.',
      'Browser access is only asked for when a feature needs it, and given back when it doesn’t.',
      'Faster and steadier: chat does less work, long streams use less memory, and changing a setting no longer makes emotes flicker.',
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
