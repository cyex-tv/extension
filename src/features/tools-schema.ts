// Settings-page items for the deck tools groups (src/features/tools-settings.ts), as data in the
// settings page's own item types. Wired into src/options/schema.ts: the user card under Users,
// the extra badge sets under Emotes and badges, the message box helpers under Writing. The mod
// tools' and live alerts' items sit with their own categories (moderation/schema.ts,
// notify/schema.ts). Switches that need a permission ask for it from the click (src/permissions.ts).
import type { Item, Section } from '../options/schema';
import { CARD_ITEMS, type CardItem } from './tools-settings';

const CARD_LABEL: Record<CardItem, [string, string]> = {
  chips: ['Staff, Partner and Affiliate', 'Chips under the name. From api.ivr.fi.'],
  verifiedBot: ['Verified bot', 'A chip for bots Twitch verified. From api.ivr.fi.'],
  paint: ['Paint name', 'The name of their cyex.tv or 7TV paint, as seen on their lines.'],
  badges: ['Badges', 'Every badge on their latest line here: Twitch’s and the providers’.'],
  userId: ['User ID', 'Their Twitch ID, with a copy button.'],
  chatColor: ['Chat color', 'Their name color as a hex code, with a copy button.'],
  seventvProfile: ['7TV profile button', 'Opens their 7TV page, when they have one.'],
  avatars: ['Profile pictures', 'Show cyex.tv or 7TV pictures when available. Use the icon on the picture to switch back to Twitch.'],
  follow: ['Follow button', 'Where Twitch’s card has none: opens their channel page, which has it.'],
  created: ['Account created', 'The day the account was made, and how long ago. From api.ivr.fi.'],
  followers: ['Followers', 'How many follow them. From api.ivr.fi.'],
  lastLive: ['Last live', 'When they last streamed, with its title. From api.ivr.fi.'],
  sub: ['Sub status', 'Tier and months in this channel. From api.ivr.fi.'],
  gifter: ['Who gifted the sub', 'Next to the sub status.'],
  followAge: ['Follow age', 'Since when they follow this channel. From api.ivr.fi.'],
};

export const USERCARD_SECTIONS: Section[] = [
  {
    title: 'Shown on the card',
    hint: 'Most are Twitch only. Each one off is not looked up either.',
    items: CARD_ITEMS.map((k): Item => ({ kind: 'toggle', key: `card.show.${k}`, label: CARD_LABEL[k][0], hint: CARD_LABEL[k][1] })),
  },
  {
    title: 'Looked up elsewhere',
    hint: 'Public services cyex deck uses too, asked about the person whose card is open. Nothing about you is sent.',
    items: [
      {
        kind: 'toggle',
        key: 'card.ivr',
        label: 'Look people up on api.ivr.fi',
        hint: 'Account age, followers, chips, verified bot, last live, sub status and follow age. A free community API by the ivr.fi team. Asks for access to api.ivr.fi.',
      },
      {
        kind: 'toggle',
        key: 'card.roles',
        label: 'Roles in other channels',
        hint: 'Where they are mod, VIP, founder or artist. From roles.tv, a public index of Twitch roles. Asks for access to roles.tv.',
      },
    ],
  },
  {
    title: 'Your buttons',
    hint: 'On the card, sent from your message box. {user} is the person, {channel} this chat; your custom commands work too.',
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
  hint: 'Badges other chat clients hand out, before the name. Each asks for access to its list’s host once.',
  items: [
    { kind: 'toggle', key: 'badgeSets.ffzap', label: 'FFZ:AP', hint: 'Supporters of the FrankerFaceZ Add-On Pack, run by Lordmau5. From api.ffzap.com.' },
    { kind: 'toggle', key: 'badgeSets.chatsen', label: 'Chatsen', hint: 'Badges of the Chatsen mobile app. Its list sits on GitHub (raw.githubusercontent.com).' },
    { kind: 'toggle', key: 'badgeSets.dankchat', label: 'DankChat', hint: 'Badges of the DankChat Android app, run by flex3r. From flxrs.com.' },
    { kind: 'toggle', key: 'badgeSets.satorino', label: 'Satorino', hint: 'Twitch badges people equipped there. From satorino.satos.cc.' },
    { kind: 'toggle', key: 'badgeSets.homies', label: 'Chatterino Homies', hint: 'The Homies team’s badges and ones people made. From chatterinohomies.com and itzalex.github.io.' },
  ],
};

export const BOX_SECTION: Section = {
  title: 'While you write',
  items: [
    { kind: 'number', key: 'box.cheerConfirm', label: 'Ask before cheering', hint: 'A message that cheers this many Bits or more waits for your OK. Twitch.', min: 0, max: 1_000_000, unit: 'Bits', zero: 'Never asks' },
    { kind: 'toggle', key: 'box.counter', label: 'Character count', hint: 'Shows near the limit: 500, or 491 after /me.' },
    { kind: 'toggle', key: 'box.countdown', label: 'Slow mode and timeout countdown', hint: 'When Twitch says so in chat, how long until you can send again.' },
    { kind: 'toggle', key: 'box.drafts', label: 'Keep drafts per channel', hint: 'What you were writing comes back when you return to that chat. This tab only.' },
    { kind: 'toggle', key: 'box.flags', label: 'Flag shortcodes', hint: ':flag_ch: becomes the flag when you send.' },
  ],
};
