// The settings page's "Moderation" category, as data in the settings page's own item types. It is
// wired into the page by src/options/schema.ts; every key points at `mod.*` in src/settings.ts.
import type { Item, Section } from '../../options/schema';

const COLORS: [string, string][] = [
  ['#d9822b', 'Amber'],
  ['#e5484d', 'Red'],
  ['#8e6cf0', 'Violet'],
  ['#2f9e6e', 'Green'],
  ['#3b82f6', 'Blue'],
];

const NUKE = { key: 'mod.nuke' };
const NUKE_HINT = 'Needs the /nuke command.';

const flagItems = (key: string, label: string, hint: string): Item[] => [
  { kind: 'toggle', key: `mod.flags.${key}`, label, hint },
  { kind: 'choice', key: `mod.flagColors.${key}`, label: `${label} color`, options: COLORS },
];

export const MODERATION_SECTIONS: Section[] = [
  {
    title: 'Mod tools',
    hint: 'Only in channels you moderate or own. Actions are sent as chat commands from your message box.',
    items: [
      { kind: 'toggle', key: 'mod.enabled', label: 'Mod tools', hint: 'Shows up once the site says you’re a mod.' },
      {
        kind: 'names',
        key: 'mod.buttons',
        label: 'Line buttons',
        hint: 'Next to each message, in this order. Delete and warn are Twitch only.',
        placeholder: 'Add delete, timeout, ban, warn, unban or pin',
        raw: true,
      },
      { kind: 'toggle', key: 'mod.slider', label: 'Mod slider', hint: 'Drag a message to the right to time out. Further is longer, all the way is a ban. Esc cancels.' },
      {
        kind: 'names',
        key: 'mod.timeouts',
        label: 'Timeout lengths',
        hint: 'Like 30s, 10m, 1h or 1d. A plain number is seconds. Up to 8, and the line button uses the first.',
        placeholder: 'Add a length, like 10m',
        raw: true,
        durations: 's',
      },
      { kind: 'toggle', key: 'mod.reasonLines', label: 'Note what you did', hint: 'Adds “(timed out 10m)” or “(banned)” to their messages after you act.' },
      {
        kind: 'names',
        key: 'modPlus.offIn',
        label: 'Off in these channels',
        hint: 'The chat mode menu stays, so you can turn them back on.',
        placeholder: 'Channel name',
      },
    ],
  },
  {
    title: 'Usercard',
    items: [
      { kind: 'toggle', key: 'mod.usercardBar', label: 'Mod bar on the usercard', hint: 'Timeout, ban, unban, warn and delete their last message. Warn and delete are Twitch only.' },
      { kind: 'toggle', key: 'mod.cardHighlight', label: 'Highlight their lines', hint: 'Marks their messages while their card is open.' },
      { kind: 'toggle', key: 'modPlus.roleButtons', label: 'Mod and VIP buttons', hint: 'Give or take mod and VIP. For broadcasters and lead mods.' },
    ],
  },
  {
    title: 'Chat modes',
    items: [
      { kind: 'toggle', key: 'mod.modesMenu', label: 'Chat mode menu', hint: 'Slow, followers-only, subscribers-only, emote-only, unique chat (Twitch only) and clear, by the message box.' },
      { kind: 'names', key: 'mod.slowPresets', label: 'Slow mode lengths', hint: '1s to 30m, like 30s or 2m. A plain number is seconds.', placeholder: 'Add a length, like 30s', raw: true, durations: 's' },
      { kind: 'toggle', key: 'modPlus.commercial', label: 'Ad breaks', hint: 'Start an ad break from the chat mode menu. For broadcasters.' },
      { kind: 'names', key: 'modPlus.adPresets', label: 'Ad break lengths', hint: '30s, 1m, 1m 30s, 2m, 2m 30s or 3m.', placeholder: 'Add a length, like 1m', raw: true, durations: 's' },
      { kind: 'names', key: 'mod.followerPresets', label: 'Followers-only lengths', hint: 'How long someone must have followed, like 10m, 1h or 1d. A plain number is minutes, 0 is any follower.', placeholder: 'Add a length, like 1d', raw: true, durations: 'min' },
    ],
  },
  {
    title: '/nuke',
    hint: 'Careful: this acts on everyone who said something.',
    items: [
      { kind: 'toggle', key: 'mod.nuke', label: '/nuke command', hint: '/nuke <words or /regex/> [delete | timeout 10m | ban] [30s]. Asks first, and /nuke undo reverses it.' },
      {
        kind: 'choice',
        key: 'mod.nukeAction',
        label: 'Default action',
        hint: NUKE_HINT,
        needs: NUKE,
        options: [
          ['timeout', 'Time out'],
          ['delete', 'Delete'],
          ['ban', 'Ban'],
        ],
      },
      { kind: 'number', key: 'mod.nukeDuration', label: 'Timeout length', hint: NUKE_HINT, needs: NUKE, min: 1, max: 1209600, unit: 's' },
      { kind: 'number', key: 'mod.nukeLookback', label: 'Look back', hint: `Messages seen here in this many seconds before. ${NUKE_HINT}`, needs: NUKE, min: 1, max: 300, unit: 's' },
      { kind: 'number', key: 'mod.nukeForward', label: 'Keep going', hint: `Also act on new matches for this long after you confirm. ${NUKE_HINT}`, needs: NUKE, min: 0, max: 300, unit: 's', zero: 'Off' },
    ],
  },
  {
    title: 'Clear and deleted',
    items: [{ kind: 'toggle', key: 'mod.keepOnClear', label: 'Keep messages on clear chat', hint: 'What was on screen stays, faded, above the cleared chat.' }],
  },
  {
    title: 'Mod-only highlights',
    hint: 'Twitch only.',
    items: [
      ...flagItems('monitored', 'Monitored suspicious users', 'People marked as someone to watch.'),
      ...flagItems('restricted', 'Restricted suspicious users', 'People whose messages only mods see.'),
      ...flagItems('raider', 'Raiders', 'People who came in with a raid.'),
      ...flagItems('returning', 'Returning chatters', 'People back after a while away.'),
    ],
  },
];
