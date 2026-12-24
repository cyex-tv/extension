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
    hint: 'Only in channels where you are a mod, lead mod or the broadcaster. Every action is sent as a chat command from your own message box.',
    items: [
      { kind: 'toggle', key: 'mod.enabled', label: 'Mod tools', hint: 'Shown once the page says you moderate this chat.' },
      {
        kind: 'names',
        key: 'mod.buttons',
        label: 'Line buttons',
        hint: 'At the start of each line, in this order. Remove them all to show none. Delete and warn are Twitch only. Pin uses the site’s own button.',
        placeholder: 'Add delete, timeout, ban, warn, unban or pin',
        raw: true,
      },
      { kind: 'toggle', key: 'mod.slider', label: 'Mod slider', hint: 'Drag a line’s handle right: further is a longer timeout, all the way bans. Esc cancels.' },
      {
        kind: 'names',
        key: 'mod.timeouts',
        label: 'Timeout lengths',
        hint: 'Like 30s, 10m, 1h or 1d; a bare number is seconds. Up to 8; the first is the line button’s.',
        placeholder: 'Add a length, like 10m',
        raw: true,
        durations: 's',
      },
      { kind: 'toggle', key: 'mod.reasonLines', label: 'Note what you did', hint: 'Adds “(timed out 10m)” or “(banned)” to their lines after you act from here.' },
      {
        kind: 'names',
        key: 'modPlus.offIn',
        label: 'Off in these channels',
        hint: 'Mod tools stay hidden there; the chat mode menu still shows, to turn them back on.',
        placeholder: 'Channel name',
      },
    ],
  },
  {
    title: 'Usercard',
    items: [
      { kind: 'toggle', key: 'mod.usercardBar', label: 'Mod bar on the usercard', hint: 'Timeouts, ban, unban, warn with a reason, and delete their last message. Warn and delete are Twitch only.' },
      { kind: 'toggle', key: 'mod.cardHighlight', label: 'Highlight their lines', hint: 'Tints the lines of whoever’s card is open.' },
      { kind: 'toggle', key: 'modPlus.roleButtons', label: 'Mod and VIP buttons', hint: 'Mod, unmod, VIP and un-VIP on the mod bar. For the broadcaster and lead mods.' },
    ],
  },
  {
    title: 'Chat modes',
    items: [
      { kind: 'toggle', key: 'mod.modesMenu', label: 'Chat mode menu', hint: 'A button by the message box: slow, followers-only, subscribers-only, emote-only, unique chat, clear. Unique chat is Twitch only.' },
      { kind: 'names', key: 'mod.slowPresets', label: 'Slow mode lengths', hint: 'Like 30s or 2m; a bare number is seconds. 1s to 30m.', placeholder: 'Add a length, like 30s', raw: true, durations: 's' },
      { kind: 'toggle', key: 'modPlus.commercial', label: 'Ad breaks', hint: 'Ad break buttons in the chat mode menu, sent as /commercial. For the broadcaster.' },
      { kind: 'names', key: 'modPlus.adPresets', label: 'Ad break lengths', hint: '30s, 1m, 1m 30s, 2m, 2m 30s or 3m.', placeholder: 'Add a length, like 1m', raw: true, durations: 's' },
      { kind: 'names', key: 'mod.followerPresets', label: 'Followers-only lengths', hint: 'How long they must have followed, like 10m, 1h or 1d; a bare number is minutes, and 0 is any follower.', placeholder: 'Add a length, like 1d', raw: true, durations: 'min' },
    ],
  },
  {
    title: '/nuke',
    hint: 'Powerful: acts on everyone who said something. Off until you switch it on.',
    items: [
      { kind: 'toggle', key: 'mod.nuke', label: '/nuke command', hint: '/nuke <words or /regex/> [delete | timeout 10m | ban] [30s]. Asks first; /nuke undo takes it back.' },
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
    items: [{ kind: 'toggle', key: 'mod.keepOnClear', label: 'Keep messages on clear chat', hint: 'For everyone: a copy of what was on screen stays, faded, above the cleared chat.' }],
  },
  {
    title: 'Mod-only highlights',
    hint: 'Where Twitch puts them in the page; Kick shows none.',
    items: [
      ...flagItems('monitored', 'Monitored suspicious users', 'Lines from someone Twitch marked to watch.'),
      ...flagItems('restricted', 'Restricted suspicious users', 'Lines only mods see.'),
      ...flagItems('raider', 'Raiders', 'Lines from people who came in with a raid.'),
      ...flagItems('returning', 'Returning chatters', 'Lines from people back after a while away.'),
    ],
  },
];
