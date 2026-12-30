// Settings-page items for the deck tools groups (src/features/tools-settings.ts), as data in the
// settings page's own item types. Wired into src/options/schema.ts: the user card under Users,
// the extra badge sets under Emotes and badges, the message box helpers under Writing. The mod
// tools' and live alerts' items sit with their own categories (moderation/schema.ts,
// notify/schema.ts). Switches that need a permission ask for it from the click (src/permissions.ts).
import type { Item, Section } from '../options/schema';
import { CARD_ITEMS, type CardItem } from './tools-settings';

const CARD_LABEL: Record<CardItem, [string, string]> = {
  chips: ['Staff, Partner and Affiliate', 'From api.ivr.fi.'],
  verifiedBot: ['Verified bot', 'Marks bots Twitch verified. From api.ivr.fi.'],
  paint: ['Paint name', 'The cyex.tv or 7TV paint they wear.'],
  badges: ['Badges', 'All badges they wear in this chat.'],
  userId: ['User ID', 'With a copy button.'],
  chatColor: ['Chat color', 'As a hex code, with a copy button.'],
  seventvProfile: ['7TV profile button', 'Opens their 7TV page, if they have one.'],
  avatars: ['Profile pictures', 'Shows their cyex.tv or 7TV picture. Click the icon on it for the Twitch one.'],
  follow: ['Follow button', 'When Twitch’s card has none. Opens their channel.'],
  created: ['Account created', 'The date, and how long ago. From api.ivr.fi.'],
  followers: ['Followers', 'From api.ivr.fi.'],
  lastLive: ['Last live', 'With the stream’s title. From api.ivr.fi.'],
  sub: ['Sub status', 'Tier and months in this channel. From api.ivr.fi.'],
  gifter: ['Who gifted the sub', 'Next to the sub status.'],
  followAge: ['Follow age', 'How long they’ve followed this channel. From api.ivr.fi.'],
};

export const USERCARD_SECTIONS: Section[] = [
  {
    title: 'Shown on the card',
    hint: 'Mostly Twitch only. What you turn off isn’t looked up.',
    items: CARD_ITEMS.map((k): Item => ({ kind: 'toggle', key: `card.show.${k}`, label: CARD_LABEL[k][0], hint: CARD_LABEL[k][1] })),
  },
  {
    title: 'Looked up elsewhere',
    hint: 'Asks public services about the person on the card. Nothing about you is sent.',
    items: [
      {
        kind: 'toggle',
        key: 'card.ivr',
        label: 'Look people up on api.ivr.fi',
        hint: 'Needed for everything marked api.ivr.fi above, a free community service. Asks for access once.',
      },
      {
        kind: 'toggle',
        key: 'card.roles',
        label: 'Roles in other channels',
        hint: 'Where they’re mod, VIP, founder or artist. From roles.tv, a public index. Asks for access once.',
      },
    ],
  },
  {
    title: 'Your buttons',
    hint: 'Sends a command from your message box. {user} is the person, {channel} this chat. Your custom commands work too, while they’re on.',
    items: [
      {
        kind: 'rules',
        key: 'card.buttons',
        label: 'Buttons',
        fields: [
          { key: 'command', label: 'Command', kind: 'text', placeholder: 'Command, like /shoutout {user}' },
          { key: 'label', label: 'Label', kind: 'text', placeholder: 'Shoutout' },
        ],
        blank: { label: '', command: '' },
      },
    ],
  },
];

export const BADGE_SETS_SECTION: Section = {
  title: 'More badge sets',
  hint: 'Badges from other chat apps. Each asks for access once.',
  items: [
    { kind: 'toggle', key: 'badgeSets.ffzap', label: 'FFZ:AP', hint: 'FrankerFaceZ Add-On Pack supporters. From api.ffzap.com.' },
    { kind: 'toggle', key: 'badgeSets.chatsen', label: 'Chatsen', hint: 'From raw.githubusercontent.com.' },
    { kind: 'toggle', key: 'badgeSets.dankchat', label: 'DankChat', hint: 'From flxrs.com.' },
    { kind: 'toggle', key: 'badgeSets.satorino', label: 'Satorino', hint: 'From satorino.satos.cc.' },
    { kind: 'toggle', key: 'badgeSets.homies', label: 'Chatterino Homies', hint: 'From chatterinohomies.com and itzalex.github.io.' },
  ],
};

export const BOX_SECTION: Section = {
  title: 'While you write',
  items: [
    { kind: 'number', key: 'box.cheerConfirm', label: 'Ask before cheering', hint: 'Asks for your OK from this many Bits, and always when the word is an emote’s name too. Twitch only.', min: 0, max: 1_000_000, unit: 'Bits', zero: 'No limit' },
    { kind: 'toggle', key: 'box.counter', label: 'Character count', hint: 'Shows when you get close to the limit.' },
    { kind: 'toggle', key: 'box.countdown', label: 'Slow mode and timeout countdown', hint: 'How long until you can write again.' },
    { kind: 'toggle', key: 'box.drafts', label: 'Keep drafts per channel', hint: 'Unsent text is still there when you come back to a chat. This tab only.' },
    { kind: 'toggle', key: 'box.flags', label: 'Flag shortcodes', hint: ':flag_ch: becomes the flag when you send.' },
  ],
};
