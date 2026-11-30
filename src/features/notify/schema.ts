// Settings-page items for the Notifications category. Either switch needs the browser's
// notifications permission: the page calls `requestFor(key, next)` from src/permissions.ts
// straight from the click.
import type { Section } from '../../options/schema';

export const NOTIFY_SECTIONS: Section[] = [
  {
    title: 'Desktop notifications',
    hint: 'Shown by your system. Nothing leaves your browser for these.',
    items: [
      {
        kind: 'toggle',
        key: 'notify.mentions',
        label: 'When you’re mentioned',
        hint: 'A message that mentions you, Twitch or Kick, at most one every 10 seconds per chat. Needs mention highlights on. Click it to go to the chat.',
      },
      { kind: 'toggle', key: 'notify.onlyUnfocused', label: 'Only when chat isn’t in view', hint: 'No notification while the chat’s tab is open in front of you.' },
      {
        kind: 'toggle',
        key: 'notify.live',
        label: 'When a followed channel goes live',
        hint: 'Read from the followed channels in Twitch’s side bar, so it needs a Twitch tab open and you signed in. Click it to open the channel.',
      },
    ],
  },
  {
    title: 'Live alerts',
    hint: 'For “When a followed channel goes live”, and the sound on its own.',
    items: [
      { kind: 'toggle', key: 'alerts.liveSound', label: 'Sound', hint: 'Plays the mention sound in the Twitch tab. Works without notifications.' },
      {
        kind: 'choice',
        key: 'alerts.liveScope',
        label: 'Which channels',
        options: [
          ['all', 'Every followed channel'],
          ['listed', 'Only the channels listed'],
        ],
      },
      { kind: 'names', key: 'alerts.liveChannels', label: 'Channels', hint: 'Used with “Only the channels listed”.', placeholder: 'Channel name' },
    ],
  },
  {
    title: 'Twitch’s bell',
    items: [
      {
        kind: 'toggle',
        key: 'alerts.bell',
        label: 'New items under the bell',
        hint: 'How many are new, as a notification. Twitch only draws the items themselves while its menu is open, so the count is all the page shows.',
      },
    ],
  },
];
