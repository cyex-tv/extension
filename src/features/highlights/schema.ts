// Settings-page items for the deck parity highlights: the built-ins deck has (replies, channel
// points, subs, announcements, watch streaks), silent chats, rule conditions and per-rule alerts,
// look-alike letters, and people hidden in one chat. src/options/schema.ts places them.
import type { RuleField, Section } from '../../options/schema';
import { BUILTIN_COLORS, type BuiltinKey } from '../chat-settings';

const CONDITIONS = 'Only when';

/** A rule's conditions (cyex deck's "when"), folded under the row. */
export const WHEN_FIELDS: RuleField[] = [
  { key: 'when.channels', label: 'Channels', kind: 'list', placeholder: 'Channels, like nora, lumen_fox', hint: 'Only in these chats.', group: CONDITIONS },
  { key: 'when.notChannels', label: 'Not in these', kind: 'bool', hint: 'Everywhere except the channels above.', group: CONDITIONS },
  {
    key: 'when.role',
    label: 'Your role',
    kind: 'choice',
    hint: 'What you are in that chat.',
    group: CONDITIONS,
    options: [
      ['', 'Any'],
      ['vip', 'VIP or more'],
      ['mod', 'Mod or more'],
      ['broadcaster', 'Broadcaster'],
    ],
  },
  { key: 'when.firstOnly', label: 'First message only', kind: 'bool', hint: 'Twitch only.', group: CONDITIONS },
  {
    key: 'when.live',
    label: 'Stream',
    kind: 'choice',
    hint: 'Only works on Twitch channel pages.',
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
  { key: 'show', label: 'Mentions list', kind: 'bool', hint: 'Adds it to the list in the toolbar popup.' },
  { key: 'notify', label: 'Notify', kind: 'bool', hint: 'Needs Notifications → When you’re mentioned.' },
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
    { key: 'color', label: 'Color', kind: 'color', hint: 'Clear it for the default.', fallback: BUILTIN_COLORS[key] },
  ],
});

export const BUILTIN_SECTION: Section = {
  title: 'More built in',
  hint: 'Twitch only.',
  items: [
    builtin('replies', 'Replies to you', 'Also in the mentions list, unless you turn that off.'),
    builtin('redeemed', 'Highlighted with points', 'Highlighted with channel points.'),
    builtin('subs', 'Subs and gifts', 'Subs, resubs and gifted subs.'),
    builtin('announcements', 'Announcements', 'Messages sent with /announce.'),
    builtin('watchStreaks', 'Watch streaks', 'If you hid them, bring them back under Layout → Twitch.'),
  ],
};

export const SILENT_SECTION: Section = {
  title: 'Silent chats',
  items: [{ kind: 'names', key: 'highlight.muted', label: 'Silent chats', hint: 'No sounds or notifications from these chats. Highlights still show.', placeholder: 'Channel, like nora' }],
};

export const LOOKALIKE_SECTION: Section = {
  title: 'Look-alike letters',
  items: [{ kind: 'toggle', key: 'highlight.lookalikes', label: 'Match look-alike letters', hint: 'Ignored words also match 𝐟𝐚𝐧𝐜𝐲 letters, accents and Cyrillic а for a.' }],
};

export const HIDDEN_IN_SECTION: Section = {
  title: 'Hidden in one chat',
  items: [
    {
      kind: 'rules',
      key: 'chat.hiddenIn',
      label: 'Hidden in one chat',
      hint: 'Hidden in that chat only.',
      fields: [
        { key: 'name', label: 'Username', kind: 'text', placeholder: 'Username in channel, like nora in lumen_fox' },
        { key: 'channel', label: 'Channel', kind: 'text', placeholder: 'Channel' },
      ],
      blank: { name: '', channel: '' },
    },
  ],
};
