// Settings-page items for the Notifications category. Either switch needs the browser's
// notifications permission: the page calls `requestFor(key, next)` from src/permissions.ts
// straight from the click.
import type { Section } from '../../options/schema';

export const NOTIFY_SECTIONS: Section[] = [
  {
    title: 'Desktop notifications',
    hint: 'Nothing leaves your browser for these.',
    items: [
      {
        kind: 'toggle',
        key: 'notify.mentions',
        label: 'When you’re mentioned',
        hint: 'At most one every 10s per chat. Click it to go there. Needs mention highlights on.',
      },
      { kind: 'toggle', key: 'notify.onlyUnfocused', label: 'Only when chat isn’t in view', hint: 'Stays quiet while you’re looking at that chat.' },
      {
        kind: 'toggle',
        key: 'notify.live',
        label: 'When a followed channel goes live',
        hint: 'Reads Twitch’s side bar, so keep a Twitch tab open and stay signed in. Click it to open the channel.',
      },
    ],
  },
  {
    title: 'Live alerts',
    hint: 'For followed channels going live.',
    items: [
      { kind: 'toggle', key: 'alerts.liveSound', label: 'Sound', hint: 'Plays in the Twitch tab, with or without notifications.' },
      {
        kind: 'choice',
        key: 'alerts.liveScope',
        label: 'Which channels',
        options: [
          ['all', 'Every followed channel'],
          ['listed', 'Only the channels listed'],
        ],
      },
      { kind: 'names', key: 'alerts.liveChannels', label: 'Channels', hint: 'For “Only the channels listed”.', placeholder: 'Channel name' },
    ],
  },
  {
    title: 'Twitch’s bell',
    items: [
      {
        kind: 'toggle',
        key: 'alerts.bell',
        label: 'New items under the bell',
        hint: 'Tells you how many are new. Twitch doesn’t say what they are.',
      },
    ],
  },
];
