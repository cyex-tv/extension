// Settings-page items for the deck parity highlights: the built-ins deck has (replies, channel
// points, subs, announcements, watch streaks), silent chats, rule conditions and per-rule alerts,
// look-alike letters, and people hidden in one chat. src/options/schema.ts places them.
import type { RuleField, Section } from '../../options/schema';
import { BUILTIN_COLORS, type BuiltinKey } from '../chat-settings';

const CONDITIONS = 'Only when';

/** A rule's conditions (cyex deck's "when"), folded under the row. */
export const WHEN_FIELDS: RuleField[] = [
  { key: 'when.channels', label: 'Channels', kind: 'list', placeholder: 'Channels, like nora, lumen_fox', hint: 'Only in these chats (or never there, with the box below).', group: CONDITIONS },
  { key: 'when.notChannels', label: 'Not in these', kind: 'bool', hint: 'Everywhere but the channels above.', group: CONDITIONS },
  {
    key: 'when.role',
    label: 'Your role',
    kind: 'choice',
    hint: 'Your standing in that chat.',
    group: CONDITIONS,
    options: [
      ['', 'Any'],
      ['vip', 'VIP or more'],
      ['mod', 'Mod or more'],
      ['broadcaster', 'Broadcaster'],
    ],
  },
  { key: 'when.firstOnly', label: 'First message only', kind: 'bool', hint: 'Only someone’s first message in that chat (Twitch).', group: CONDITIONS },
  {
    key: 'when.live',
    label: 'Stream',
    kind: 'choice',
    hint: 'Twitch, on a channel page. Elsewhere this condition never holds.',
    group: CONDITIONS,
    options: [
      ['', 'Live or offline'],
      ['live', 'Live'],
      ['offline', 'Offline'],
    ],
  },
];

/** What a matching message also does: the mentions list and a desktop notification. */
export const ALERT_FIELDS: RuleField[] = [
  { key: 'show', label: 'Mentions list', kind: 'bool', hint: 'Also keep it in the toolbar popup’s mentions list.' },
  { key: 'notify', label: 'Notify', kind: 'bool', hint: 'A desktop notification too, while Notifications → When you’re mentioned is on.' },
];

const builtin = (key: BuiltinKey, label: string, hint: string): { kind: 'flags'; key: string; label: string; hint: string; fields: RuleField[] } => ({
  kind: 'flags',
  key: `highlight.builtins.${key}`,
  label,
  hint,
  fields: [
    { key: 'on', label: 'On', kind: 'bool' },
    { key: 'sound', label: 'Sound', kind: 'bool', hint: 'Plays your alert sound.' },
    ...ALERT_FIELDS,
    { key: 'color', label: 'Color', kind: 'color', hint: 'Tints the line. Empty goes back to the default.', fallback: BUILTIN_COLORS[key] },
  ],
});

export const BUILTIN_SECTION: Section = {
  title: 'More built in',
  hint: 'Messages Twitch marks as special.',
  items: [
    builtin('replies', 'Replies to you', 'Replies to your messages. In the mentions list by default.'),
    builtin('redeemed', 'Highlighted with points', 'Messages someone highlighted with channel points.'),
    builtin('subs', 'Subs and gifts', 'Subs, resubs and gifted subs.'),
    builtin('announcements', 'Announcements', 'Messages sent with /announce.'),
    builtin('watchStreaks', 'Watch streaks', 'Highlight streaks that Twitch shows in chat. To unhide them, open Layout → Twitch.'),
  ],
};

export const SILENT_SECTION: Section = {
  title: 'Silent chats',
  items: [{ kind: 'names', key: 'highlight.muted', label: 'Silent chats', hint: 'These chats never play sounds or send notifications. Highlights still show.', placeholder: 'Channel, like nora' }],
};

export const LOOKALIKE_SECTION: Section = {
  title: 'Look-alike letters',
  items: [{ kind: 'toggle', key: 'highlight.lookalikes', label: 'Match look-alike letters', hint: 'Ignores also match Cyrillic а for a, fullwidth and 𝐟𝐚𝐧𝐜𝐲 letters, and accents.' }],
};

export const HIDDEN_IN_SECTION: Section = {
  title: 'Hidden in one chat',
  items: [
    {
      kind: 'rules',
      key: 'chat.hiddenIn',
      label: 'Hidden in one chat',
      hint: 'Their messages don’t show in that chat only.',
      fields: [
        { key: 'name', label: 'Username', kind: 'text', placeholder: 'Username in channel, like nora in lumen_fox' },
        { key: 'channel', label: 'Channel', kind: 'text', placeholder: 'Channel' },
      ],
      blank: { name: '', channel: '' },
    },
  ],
};
