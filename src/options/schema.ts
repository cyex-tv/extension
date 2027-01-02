// The settings menu, as data: categories in the rail, sub-pages in a category (the content column
// scrolls through all of them, each with a sticky head), sections on a sub-page (each with its own
// Reset), items in a section. Worded like cyex deck's settings, so the two read the same. The menu
// (src/menu/view.ts) draws it, in the page's dialog and on the options page; tests check every key
// points at a real setting.
import { type HideOption, KICK_HIDE, TWITCH_HIDE } from '../hide';
import type { HiddenIn, HighlightRule, IgnoreRule, PersonRule } from '../settings';
import type { BadgeRule } from '../features/chat-settings';
import { PARITY } from '../features/schema';
import { HISTORY_SECTION } from '../features/history/schema';
import { LINKS_SECTION } from '../features/links/schema';
import { MODERATION_SECTIONS } from '../features/moderation/schema';
import { NOTIFY_SECTIONS } from '../features/notify/schema';
import { TRANSLATE_SECTION } from '../features/translate/schema';
// Deck parity, chat part.
import { CHAT_EXTRAS_SECTION, SCROLL_SECTION } from '../features/scroll/schema';
import { ALERT_FIELDS, BUILTIN_SECTION, HIDDEN_IN_SECTION, LOOKALIKE_SECTION, SILENT_SECTION, WHEN_FIELDS } from '../features/highlights/schema';
// Deck tools (user card, extra badge sets, message box helpers).
import { BADGE_SETS_SECTION, BOX_SECTION, USERCARD_SECTIONS } from '../features/tools-schema';
import type { CardButton } from '../features/tools-settings';
import { RUN_ALONGSIDE, RUN_ALONGSIDE_HINT } from '../popup/model';

export type RuleField = {
  /** The field in the rule; dotted for nested ones (`when.channels`). */
  key: string;
  label: string;
  /** `choice` is a short list (`options`); `list` is words split at commas and spaces. */
  kind: 'text' | 'bool' | 'color' | 'choice' | 'list';
  hint?: string;
  placeholder?: string;
  options?: [string, string][];
  /** The color an unset `color` field stands for. */
  fallback?: string;
  /** Fields with the same group fold into one "details" under the row (rule conditions). */
  group?: string;
};

/** What must hold for an item to do anything: a switch that is on, or a choice that isn't `not`. */
export type Needs = { key: string; not?: string; is?: string };

export type Item =
  | { kind: 'color'; key: string; label: string; hint?: string }
  | { kind: 'toggle'; key: string; label: string; hint?: string; needs?: Needs }
  | { kind: 'choice'; key: string; label: string; hint?: string; options: [string, string][]; needs?: Needs }
  | { kind: 'number'; key: string; label: string; hint?: string; needs?: Needs; min: number; max: number; unit: string; zero?: string }
  | { kind: 'names'; key: string; label: string; hint?: string; placeholder: string; raw?: boolean; /** Entries are channels, stored as `platform:name`. */ channels?: boolean; /** Entries are lengths, stored in seconds or minutes. */ durations?: 's' | 'min' }
  | { kind: 'rules'; key: string; label: string; hint?: string; fields: RuleField[]; blank: HighlightRule | PersonRule | IgnoreRule | BadgeRule | HiddenIn | CardButton }
  /** One fixed object's fields in a row (a built-in highlight: on, colour, sound, list, notify). */
  | { kind: 'flags'; key: string; label: string; hint?: string; fields: RuleField[] }
  /** Drawn by the menu itself: the provider order and switches. */
  | { kind: 'providers' }
  | { kind: 'cosmetics' }
  /** Drawn by the menu: nicknames and notes, from the device's storage. */
  | { kind: 'notes' }
  /** Drawn by the menu: the emotes hidden with a right-click, with Show. */
  | { kind: 'hiddenEmotes' }
  /** A link to another extension page, as a row with a button. */
  | { kind: 'link'; label: string; hint?: string; href: string; text: string }
  /** Drawn by the menu: a list kept on this device (quick replies, custom commands, emote aliases). */
  | { kind: 'localList'; list: 'quickReplies' | 'commands' | 'aliases' }
  /** A list of keys and what they do (read only). */
  | { kind: 'shortcuts'; keys: [string, string][] }
  /** Drawn by the menu: export, import and reset everything. */
  | { kind: 'backup' }
  /** Favorites sync: its state and buttons (src/options/sync.ts). */
  | { kind: 'sync'; label: string; hint: string }
  /** Drawn by the menu: other emote extensions on the page, what is left to them, and Run alongside. */
  | { kind: 'compat' };

export type Section = { title: string; hint?: string; items: Item[] };
/** One sticky head in the content column; its sections follow under it. */
export type SubPage = { id: string; title: string; hint?: string; sections: Section[] };
/**
 * The rail's groups. A category with no sub-pages isn't drawn, so one can be added as data
 * without touching the menu.
 */
export const GROUPS = ['Chat', 'Layout', 'Extension'] as const;
export type Group = (typeof GROUPS)[number];
/** A rail entry that opens into its sub-pages. `icon` is a 24-grid Lucide path. */
export type Category = { id: string; title: string; hint: string; group: Group; icon: string; pages: SubPage[] };

const ICON = {
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  emotes: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  highlights: 'm12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z',
  filters: 'M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6A16 16 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M14.1 14.1a3 3 0 1 1-4.2-4.2',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
  writing: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  layout: 'M3 3h18v18H3zM9 3v18M14 9h4M14 13h4',
  // The sites' own marks, redrawn as one-colour outlines for the Layout group: Twitch's speech
  // bubble with its two strokes, Kick's stepped K.
  twitch: 'M5 3h15v10l-4 4h-4l-3 3v-3H5zM11 7v4M15.5 7v4',
  kick: 'M4 3h6v5h2V5.5h2V3h6v6h-2v2h-2v2h2v2h2v6h-6v-2.5h-2V16h-2v5H4z',
  moderation: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  notifications: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  channels: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  extension: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  streamer: 'M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
};

const LEFT_TO_7TV = `Left to 7TV when it’s installed, unless “${RUN_ALONGSIDE}” is on.`;

// Page features (Twitch): the player, the side bar, chat replay, whispers and drops.
const PLAYER_TWEAKS: Section = {
  title: 'Player tweaks',
  hint: LEFT_TO_7TV,
  items: [
    { kind: 'toggle', key: 'page.skipMature', label: 'Skip the mature-content warning', hint: 'Clicks “Start watching” for you.' },
    { kind: 'toggle', key: 'page.stats', label: 'Video stats', hint: 'Latency, buffer, resolution and frames, in the player’s corner.' },
    {
      kind: 'choice',
      key: 'page.videoClick',
      label: 'Clicking the video',
      hint: 'Double-click still opens full screen.',
      options: [
        ['none', 'Like Twitch'],
        ['pause', 'Pauses'],
        ['mute', 'Mutes'],
      ],
    },
  ],
};
const OFFLINE_CHANNELS: Section = {
  title: 'Offline channels',
  items: [
    {
      kind: 'choice',
      key: 'page.offlineScreens',
      label: 'Offline screens',
      hint: 'A cyex.tv subscriber’s own screen in place of their offline picture, always without sound.',
      options: [
        ['animated', 'Animated'],
        ['still', 'Still'],
        ['off', 'Off'],
      ],
    },
  ],
};
const SIDEBAR_TWEAKS: Section = {
  title: 'Previews',
  hint: LEFT_TO_7TV,
  items: [
    { kind: 'toggle', key: 'page.sidePreview', label: 'Stream preview on hover', hint: 'Point at a live channel to see its thumbnail.' },
    { kind: 'toggle', key: 'page.sideExpand', label: 'Open on hover when collapsed', hint: 'A collapsed side bar opens while you point at it.' },
  ],
};
const WHISPERS: Section = {
  title: 'Whispers',
  items: [
    {
      kind: 'choice',
      key: 'page.whispers',
      label: 'Hide whispers',
      hint: 'Hides the button and windows. You still receive whispers.',
      options: [
        ['never', 'Never'],
        ['fullscreen', 'In full screen'],
        ['always', 'Always'],
      ],
    },
  ],
};
const REPLAY: Section = {
  title: 'Chat replay',
  hint: 'Chat next to past broadcasts and clips.',
  items: [
    { kind: 'toggle', key: 'page.replay', label: 'Emotes, badges and paints', hint: 'Shown in the replay as in live chat.' },
    ...hideSections(TWITCH_HIDE, 'chat.hide', ['Chat replay']).flatMap((x) => x.items),
  ],
};
const DROPS: Section = {
  title: 'Drops',
  items: [{ kind: 'toggle', key: 'page.claimDrops', label: 'Claim finished drops', hint: 'Clicks Claim for you when a drop is ready on the page you’re on.' }],
};
const STREAMER_SECTIONS: Section[] = [
  {
    title: 'When',
    hint: 'The cyex.tv button’s tooltip shows when it’s on.',
    items: [
      {
        kind: 'choice',
        key: 'streamer.when',
        label: 'Streamer mode',
        hint: 'Automatic turns it on while you’re live, on your own Twitch channel page.',
        options: [
          ['auto', 'Automatic'],
          ['always', 'Always'],
          ['never', 'Never'],
        ],
      },
      { kind: 'toggle', key: 'streamer.shortcut', label: 'Keyboard shortcut', hint: 'Alt+Shift+S turns it on or off in this tab until you reload.' },
    ],
  },
  {
    title: 'While on',
    items: [
      { kind: 'toggle', key: 'streamer.links', label: 'Hide link previews', hint: 'Ours and Twitch’s.' },
      { kind: 'toggle', key: 'streamer.avatars', label: 'Hide avatars', hint: 'In the side bar and on usercards.' },
      { kind: 'toggle', key: 'streamer.modNotes', label: 'Hide notes', hint: 'Your private notes about people, and notes like “(timed out 10m)”.' },
      { kind: 'toggle', key: 'streamer.whispers', label: 'Hide whispers', hint: 'The button and windows on Twitch.' },
      { kind: 'toggle', key: 'streamer.sounds', label: 'Mute our sounds', hint: 'Mention and highlight sounds.' },
      { kind: 'toggle', key: 'streamer.notifications', label: 'No desktop notifications', hint: 'Mentions and channels going live.' },
    ],
  },
];

/** A part's name as its switch says it: "Hide …", keeping the capital of a name. */
function hideLabel(label: string): string {
  return `Hide ${/^(Prime|Get|Kicks?|Hype|Bits)\b/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)}`;
}

/** One section per hide group, in the catalog's order: only the groups named. */
function hideSections(options: readonly HideOption[], prefix: string, groups: string[]): Section[] {
  return groups.map((g) => ({
    title: g,
    items: options.filter((o) => o.group === g).map((o) => ({ kind: 'toggle' as const, key: `${prefix}.${o.key}`, label: hideLabel(o.label), hint: o.hint })),
  }));
}

const TIMES = { key: 'chat.timestamps' };
const TIMES_HINT = 'Needs Show timestamps.';
const COLOR_HINT = 'Clear it for the default.';
const HIDE_HINT = 'You can bring them back any time.';

export const CATEGORIES: Category[] = [
  {
    id: 'chat',
    group: 'Chat',
    icon: ICON.chat,
    title: 'Chat',
    hint: 'How chat looks and behaves.',
    pages: [
      {
        id: 'messages',
        title: 'Messages',
        sections: [
          {
            title: 'Messages',
            items: [
              {
                kind: 'choice',
                key: 'chat.deleted',
                label: 'Deleted messages',
                hint: 'Messages a mod removed, and those of people timed out or banned. Left to 7TV, BetterTTV or FrankerFaceZ when installed.',
                options: [
                  ['strike', 'Strike'],
                  ['faded', 'Faded'],
                  ['hidden', 'Hidden'],
                  ['site', 'Like the site'],
                ],
              },
              { kind: 'toggle', key: 'chat.readableColors', label: 'Readable name colors', hint: 'Adjusts names that are too dark or too light to read. Left to BetterTTV or FrankerFaceZ when installed.' },
              { kind: 'toggle', key: 'chat.alternate', label: 'Alternate line backgrounds' },
              { kind: 'toggle', key: 'chat.separators', label: 'Lines between messages' },
              { kind: 'toggle', key: 'chat.compact', label: 'Compact lines', hint: 'Less space between messages.' },
              { kind: 'toggle', key: 'chat.lastRead', label: 'Last-read line', hint: 'Marks where you stopped reading when you switched away.' },
            ],
          },
          PARITY.lines,
          CHAT_EXTRAS_SECTION,
          SCROLL_SECTION,
          {
            title: 'Timestamps',
            hint: 'These replace the site’s own times.',
            items: [
              { kind: 'toggle', key: 'chat.timestamps', label: 'Show timestamps', hint: 'Like 14:03, before each message.' },
              { kind: 'toggle', key: 'chat.seconds', label: 'Seconds', hint: TIMES_HINT, needs: TIMES },
              {
                kind: 'choice',
                key: 'chat.clock',
                label: 'Time format',
                hint: TIMES_HINT,
                needs: TIMES,
                options: [
                  ['24h', '24h'],
                  ['12h', '12h'],
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'text',
        title: 'Text',
        sections: [
          {
            title: 'Text',
            hint: 'Chat text only.',
            items: [
              { kind: 'number', key: 'chat.fontSize', label: 'Text size', min: 9, max: 32, unit: 'px', zero: 'Like the site' },
              {
                kind: 'choice',
                key: 'chat.font',
                label: 'Font',
                options: [
                  ['site', 'Like the site'],
                  ['system', 'System'],
                  ['serif', 'Serif'],
                  ['mono', 'Mono'],
                ],
              },
              { kind: 'number', key: 'chat.lineHeight', label: 'Line height', hint: 'Space between the lines of one message.', min: 100, max: 200, unit: '%', zero: 'Like the site' },
            ],
          },
          {
            title: 'Chat width',
            hint: 'Twitch only. Kick has its own handle.',
            items: [{ kind: 'shortcuts', keys: [['Drag', 'The left edge of chat, to make it wider or narrower'], ['Double-click', 'The same edge, for Twitch’s own width']] }],
          },
          {
            title: 'Clean text',
            items: [
              { kind: 'toggle', key: 'chat.cleanInvisible', label: 'Remove invisible characters', hint: 'Hidden characters can stop an emote from showing.' },
              { kind: 'toggle', key: 'chat.cleanZalgo', label: 'Tame stacked accents', hint: 'Stops “zalgo” text from spilling over other messages.' },
            ],
          },
        ],
      },
      {
        id: 'repeats',
        title: 'Repeats',
        sections: [
          {
            title: 'Repeats',
            items: [
              {
                kind: 'choice',
                key: 'chat.repeats',
                label: 'Repeated messages',
                hint: 'When several people send the same thing within 20s. Count shows it once with “×3”. Count and dim keeps them all, faded.',
                options: [
                  ['off', 'Off'],
                  ['count', 'Count'],
                  ['dim', 'Count and dim'],
                ],
              },
            ],
          },
        ],
      },
      { id: 'similar', title: 'Similar messages', sections: [PARITY.similar] },
      // Switching these on asks the browser for access first (src/permissions.ts).
      { id: 'history', title: 'History', sections: [HISTORY_SECTION] },
      { id: 'links', title: 'Link previews', sections: [LINKS_SECTION] },
      { id: 'translate', title: 'Translate', sections: [TRANSLATE_SECTION] },
    ],
  },
  {
    id: 'emotes',
    group: 'Chat',
    icon: ICON.emotes,
    title: 'Emotes and badges',
    hint: 'What shows in chat, and from which provider.',
    pages: [
      {
        id: 'emotes',
        title: 'Emotes',
        sections: [
          {
            title: 'Emotes',
            items: [
              {
                kind: 'choice',
                key: 'animations',
                label: 'Animations',
                options: [
                  ['on', 'On'],
                  ['hover', 'On hover'],
                  ['off', 'Off'],
                ],
              },
              { kind: 'toggle', key: 'animateOnlyFocused', label: 'Animate only when focused', hint: 'Everything pauses while the window is in the background. Needs Animations on.', needs: { key: 'animations', is: 'on' } },
              { kind: 'toggle', key: 'shareEmoteCounts', label: 'Help count channel emotes', hint: 'Sends cyex.tv the platform and channel ID and, if your browser is picked, which cyex.tv emotes chat uses and how often. Never messages or names.' },
              { kind: 'toggle', key: 'tooltips', label: 'Tooltips', hint: 'The names of emotes, badges and paints when you point at them.' },
              { kind: 'toggle', key: 'chat.richTooltips', label: 'Large previews', hint: 'Shows the emote large. Needs Tooltips.', needs: { key: 'tooltips' } },
              { kind: 'number', key: 'chat.emoteScale', label: 'Emote size', hint: 'Not for Twitch’s and Kick’s own emotes.', min: 50, max: 300, unit: '%', zero: 'Like the site' },
              {
                kind: 'choice',
                key: 'chat.emoteClick',
                label: 'Clicking an emote',
                hint: 'Twitch’s own emotes only open their card.',
                options: [
                  ['card', 'Opens its card'],
                  ['insert', 'Adds it to your message'],
                  ['copy', 'Copies its name'],
                  ['off', 'Nothing'],
                ],
              },
              { kind: 'toggle', key: 'chat.badgeCards', label: 'Badge cards', hint: 'Click a badge to see it large, with the others that person wears.' },
            ],
          },
        ],
      },
      { id: 'effects', title: 'Effects and unlisted', sections: [PARITY.emoteLooks] },
      { id: 'aliases', title: 'Your names for emotes', sections: [PARITY.aliases] },
      {
        id: 'hidden',
        title: 'Hidden emotes',
        sections: [
          {
            title: 'Hidden emotes',
            hint: 'Right-click an emote in chat to hide it. The list stays on this device.',
            items: [
              { kind: 'toggle', key: 'chat.emoteHide', label: 'Hide emotes with a right-click', hint: 'Hold Shift or Ctrl for the browser’s own menu. Turning this off shows all emotes again but keeps your list.' },
              {
                kind: 'choice',
                key: 'chat.hiddenEmoteStyle',
                label: 'A hidden emote shows as',
                options: [
                  ['text', 'Its name'],
                  ['none', 'Nothing'],
                ],
              },
              { kind: 'hiddenEmotes' },
            ],
          },
        ],
      },
      {
        id: 'providers',
        title: 'Providers',
        sections: [
          { title: 'Which wins', hint: 'When two providers use the same name, the higher one wins.', items: [{ kind: 'providers' }] },
          { title: 'Badges and paints', hint: 'Pick whose badges and paints you see.', items: [
            { kind: 'cosmetics' },
            { kind: 'toggle', key: 'nameFonts', label: 'Name fonts', hint: 'Show the fonts subscribers pick for their name.' },
          ] },
          BADGE_SETS_SECTION,
          { title: '7TV', items: [
            { kind: 'toggle', key: 'sevenMirror', label: 'Load 7TV images from a mirror', hint: 'Uses cdn.lilb.dev, run by a third party, instead of 7TV’s cdn.7tv.app.' },
            { kind: 'toggle', key: 'sevenPresence', label: 'Share 7TV presence', hint: 'Sends your account and channel IDs to 7TV, so your cosmetics load when you join and others see them when you write.' },
          ] },
          {
            title: 'Other extensions',
            items: [
              {
                kind: 'toggle',
                key: 'overrideOthers',
                label: RUN_ALONGSIDE,
                hint: RUN_ALONGSIDE_HINT,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'highlights',
    group: 'Chat',
    icon: ICON.highlights,
    title: 'Highlights',
    hint: 'Make messages stand out or play a sound.',
    pages: [
      {
        id: 'builtin',
        title: 'Built in',
        sections: [
          {
            title: 'Built in',
            items: [
              { kind: 'toggle', key: 'chat.mentions', label: 'Your name', hint: 'Highlights messages that mention you.' },
              { kind: 'toggle', key: 'chat.mentionSound', label: 'Sound for your name', hint: 'Plays your alert sound.' },
              { kind: 'toggle', key: 'chat.mentionsInbox', label: 'Keep a list of mentions', hint: 'The latest 50, in the toolbar popup. They stay on this device.' },
              { kind: 'toggle', key: 'chat.firstMessages', label: 'First messages', hint: 'Highlights someone’s first message in the channel.' },
              { kind: 'toggle', key: 'chat.ownMessages', label: 'Your own messages' },
              { kind: 'names', key: 'chat.myNames', label: 'Your other names', hint: 'Nicknames or other accounts that should count as you.', placeholder: 'Name' },
            ],
          },
          {
            title: 'Sound',
            hint: 'Used for your name and for rules with Sound on.',
            items: [
              {
                kind: 'choice',
                key: 'chat.sound',
                label: 'Sound',
                options: [
                  ['chime', 'Chime'],
                  ['ping', 'Ping'],
                  ['pop', 'Pop'],
                ],
              },
              { kind: 'number', key: 'chat.volume', label: 'Volume', min: 0, max: 100, unit: '%' },
            ],
          },
          BUILTIN_SECTION,
          SILENT_SECTION,
        ],
      },
      {
        id: 'words',
        title: 'Words',
        sections: [
          {
            title: 'Words',
            items: [
              {
                kind: 'rules',
                key: 'chat.highlights',
                label: 'Words',
                fields: [
                  { key: 'pattern', label: 'Words or a regex', kind: 'text', placeholder: 'Words' },
                  { key: 'wholeWord', label: 'Whole word', kind: 'bool', hint: 'Not inside longer words.' },
                  { key: 'matchCase', label: 'Match case', kind: 'bool', hint: 'Capitals have to match too.' },
                  { key: 'regex', label: 'Regex', kind: 'bool', hint: 'The pattern is a regular expression.' },
                  { key: 'wordsOnly', label: 'Color only the matched words', kind: 'bool', hint: 'Colors the words, not the whole message.' },
                  { key: 'lookalikes', label: 'Match look-alike letters', kind: 'bool', hint: 'Also finds fancy letters, accents and Cyrillic а for a.' },
                  { key: 'sound', label: 'Sound', kind: 'bool', hint: 'Plays your alert sound.' },
                  ...ALERT_FIELDS,
                  { key: 'color', label: 'Color', kind: 'color', hint: COLOR_HINT },
                  ...WHEN_FIELDS,
                ],
                blank: { pattern: '', regex: false, wholeWord: true, matchCase: false, color: '', sound: false, wordsOnly: false },
              },
            ],
          },
        ],
      },
      {
        id: 'people',
        title: 'People',
        sections: [
          {
            title: 'People',
            items: [
              {
                kind: 'rules',
                key: 'chat.people',
                label: 'People',
                fields: [
                  { key: 'name', label: 'Name', kind: 'text', placeholder: 'Username, or a regex' },
                  { key: 'regex', label: 'Regex', kind: 'bool', hint: 'Matches usernames, like ^bot_ (any case).' },
                  { key: 'sound', label: 'Sound', kind: 'bool' },
                  ...ALERT_FIELDS,
                  { key: 'color', label: 'Color', kind: 'color', hint: COLOR_HINT, fallback: '#a970ff' },
                  ...WHEN_FIELDS,
                ],
                blank: { name: '', color: '', sound: false },
              },
            ],
          },
          {
            title: 'Never highlight',
            items: [{ kind: 'names', key: 'chat.neverHighlight', label: 'Never highlight', hint: 'Never highlighted, never a sound. Good for bots.', placeholder: 'Username, like nightbot' }],
          },
        ],
      },
      { id: 'badges', title: 'Badges', sections: [PARITY.badges] },
      { id: 'look', title: 'Look', sections: [PARITY.highlightLook] },
    ],
  },
  {
    id: 'filters',
    group: 'Chat',
    icon: ICON.filters,
    title: 'Filters',
    hint: 'Hide words and people. Only you see the difference.',
    pages: [
      {
        id: 'ignores',
        title: 'Ignored words',
        sections: [
          {
            title: 'Words',
            items: [
              {
                kind: 'rules',
                key: 'chat.ignores',
                label: 'Words',
                fields: [
                  { key: 'pattern', label: 'Words or a regex', kind: 'text', placeholder: 'Words' },
                  { key: 'matchCase', label: 'Match case', kind: 'bool' },
                  { key: 'regex', label: 'Regex', kind: 'bool' },
                  { key: 'hide', label: 'Hide message', kind: 'bool', hint: 'Hides the whole message instead of swapping the words.' },
                  { key: 'swap', label: 'Swap for', kind: 'text', placeholder: '***', hint: 'Replaces the words.' },
                  ...WHEN_FIELDS,
                ],
                blank: { pattern: '', regex: false, matchCase: false, hide: false, swap: '***' },
              },
            ],
          },
          LOOKALIKE_SECTION,
        ],
      },
      {
        id: 'people',
        title: 'Hidden people',
        sections: [
          {
            title: 'Hidden for you',
            items: [{ kind: 'names', key: 'chat.hiddenPeople', label: 'People', hint: 'Hidden in every chat.', placeholder: 'Username' }],
          },
          HIDDEN_IN_SECTION,
        ],
      },
    ],
  },
  {
    id: 'users',
    group: 'Chat',
    icon: ICON.users,
    title: 'Users',
    hint: 'What usercards show, and your names for people.',
    pages: [
      {
        id: 'usercard',
        title: 'Usercard',
        sections: [
          {
            title: 'Usercard',
            items: [
              { kind: 'toggle', key: 'chat.usercardMessages', label: 'Messages', hint: 'What they wrote in this chat since you opened it.' },
              {
                kind: 'choice',
                key: 'chat.usercardLogs',
                label: 'Earlier messages',
                hint: 'Recent uses Twitch’s history if you can see it, then recent-messages.zneix.eu. cyex logs goes further back, from logs.cyex.app.',
                options: [
                  ['recent', 'Recent'],
                  ['twitch-logs', 'cyex logs'],
                  ['twitch', 'Twitch only'],
                  ['off', 'Off'],
                ],
              },
              { kind: 'toggle', key: 'chat.usercardNames', label: 'Earlier names', hint: 'Names they used before, from logs.cyex.app. Asks for access once. Needs Messages.', needs: { key: 'chat.usercardMessages' } },
              { kind: 'toggle', key: 'chat.usercardNotes', label: 'Nickname and notes', hint: 'Give someone a nickname or keep a note about them.' },
              { kind: 'toggle', key: 'chat.nicknames', label: 'Show nicknames in chat', hint: 'Point at the nickname to see the real name and your note.' },
            ],
          },
          ...USERCARD_SECTIONS,
        ],
      },
      { id: 'names', title: 'Names', sections: PARITY.names },
      {
        id: 'notes',
        title: 'Nicknames and notes',
        sections: [{ title: 'Nicknames and notes', hint: 'Your nicknames, notes and name colors. Only on this device.', items: [{ kind: 'notes' }] }],
      },
    ],
  },
  {
    id: 'moderation',
    group: 'Chat',
    icon: ICON.moderation,
    title: 'Moderation',
    hint: 'For channels you moderate.',
    pages: MODERATION_SECTIONS.map((section) => ({ id: section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title: section.title, sections: [section] })),
  },
  {
    id: 'notifications',
    group: 'Chat',
    icon: ICON.notifications,
    title: 'Notifications',
    hint: 'For mentions and channels going live.',
    pages: [{ id: 'desktop', title: 'Desktop', sections: NOTIFY_SECTIONS }],
  },
  {
    id: 'writing',
    group: 'Chat',
    icon: ICON.writing,
    title: 'Writing',
    hint: 'Completion, the emote menu and shortcuts.',
    pages: [
      {
        id: 'composer',
        title: 'Message box',
        sections: [
          {
            title: 'Completion',
            items: [
              { kind: 'toggle', key: 'chat.tabComplete', label: 'Tab completion', hint: 'Press Tab to finish an emote or name. After @ it only finds people.' },
              { kind: 'toggle', key: 'chat.tabPreview', label: 'Preview emotes on Tab', hint: 'Shows the emote you picked and the ones the next Tab brings.' },
              { kind: 'toggle', key: 'chat.mentionComma', label: 'Mention users with a comma', hint: 'At the start of a message, Tab writes “@name, ”.' },
            ],
          },
          ...PARITY.composer,
          BOX_SECTION,
        ],
      },
      { id: 'quick-replies', title: 'Quick replies', sections: [PARITY.quickReplies] },
      { id: 'commands', title: 'Custom commands', sections: [PARITY.commands] },
      {
        id: 'emote-menu',
        title: 'Emote menu',
        sections: [
          {
            title: 'Emote menu',
            items: [
              { kind: 'toggle', key: 'chat.emoteMenu', label: 'Emote menu', hint: 'All emotes, Twitch’s and Kick’s included, with your favorites and most used.' },
              { kind: 'toggle', key: 'chat.emoteMenuOnly', label: 'Hide the site’s own emote button', hint: 'So there’s only one. It comes back if the site’s emotes can’t be loaded.' },
            ],
          },
          {
            title: 'Favorites sync',
            items: [{ kind: 'sync', label: 'Sync favorites', hint: 'The same favorites in every browser, through your cyex.tv account.' }],
          },
        ],
      },
      {
        id: 'shortcuts',
        title: 'Shortcuts',
        sections: [
          {
            title: 'Keyboard',
            items: [
              { kind: 'toggle', key: 'chat.shortcuts', label: 'Shortcuts', hint: 'Covers Alt+E, /, Ctrl+H and picking a message. The others always work.' },
              {
                kind: 'shortcuts',
                keys: [
                  ['Alt+E', 'Open or close the emote menu'],
                  ['/', 'Jump to the message box (outside a text field)'],
                  ['Tab', 'Finish an emote or chatter name; again for the next match'],
                  ['Shift+Tab', 'Go back to the previous match'],
                  ['Esc', 'Close the emote menu'],
                  ['Arrows, Enter', 'Move in the emote menu and add the emote'],
                  ['Right-click', 'Favorite an emote in the menu'],
                  ['Ctrl+H', 'Hide or show similar messages in this tab'],
                  ['Alt+Up, Alt+Down', 'Pick a chat line (chat holds still)'],
                  ['R or Enter', 'Reply to the picked line'],
                  ['M', 'Mention its sender in the message box'],
                  ['C', 'Copy the picked line'],
                  ['P', 'Pin the picked line (mods)'],
                  ['Esc', 'Let go of the picked line'],
                  ['Hold Alt', 'Pause chat (pick another key under Chat → Messages)'],
                  ['Left, Right', 'Go from one emote to the next in a chat line, once one has focus'],
                  ['Up, Down', 'Bring back messages you sent, from the message box'],
                  ['Ctrl+Enter', 'Send and keep the text (switch it on under Message box)'],
                  ['Alt+Shift+S', 'Streamer mode on or off in this tab'],
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'twitch',
    group: 'Layout',
    icon: ICON.twitch,
    title: 'Twitch',
    hint: `Hide parts of Twitch you don’t use. ${HIDE_HINT}`,
    pages: [
      { id: 'navigation', title: 'Navigation', sections: [...hideSections(TWITCH_HIDE, 'chat.hide', ['Top bar']), WHISPERS] },
      { id: 'sidebar', title: 'Side bar', sections: [...hideSections(TWITCH_HIDE, 'chat.hide', ['Side bar']), SIDEBAR_TWEAKS] },
      {
        id: 'channel',
        title: 'Channel and chat',
        sections: [
          ...hideSections(TWITCH_HIDE, 'chat.hide', ['Under the stream', 'Over chat', 'In chat', 'By the message box']),
          { title: 'Channel points', items: [{ kind: 'toggle', key: 'chat.autoClaim', label: 'Claim bonus points', hint: 'Clicks the bonus chest for you, even while points are hidden.' }] },
          DROPS,
          REPLAY,
        ],
      },
      { id: 'player', title: 'Player', sections: [PLAYER_TWEAKS, OFFLINE_CHANNELS, ...hideSections(TWITCH_HIDE, 'chat.hide', ['Player'])] },
    ],
  },
  {
    id: 'kick',
    group: 'Layout',
    icon: ICON.kick,
    title: 'Kick',
    hint: `Hide parts of Kick you don’t use. ${HIDE_HINT}`,
    pages: [
      { id: 'sidebar', title: 'Side bar', sections: hideSections(KICK_HIDE, 'chat.hideKick', ['Side bar']) },
      { id: 'chat', title: 'Chat', sections: hideSections(KICK_HIDE, 'chat.hideKick', ['Over chat', 'By the message box']) },
    ],
  },
  {
    id: 'streamer',
    group: 'Extension',
    icon: ICON.streamer,
    title: 'Streamer mode',
    hint: 'Keeps private things off your stream.',
    pages: [{ id: 'mode', title: 'When it is on and what it hides', sections: STREAMER_SECTIONS }],
  },
  {
    id: 'channels',
    group: 'Extension',
    icon: ICON.channels,
    title: 'Channels',
    hint: 'Channels where cyex.tv stays off.',
    pages: [
      {
        id: 'off',
        title: 'Switched off',
        sections: [
          {
            title: 'Switched off',
            items: [{ kind: 'names', key: 'disabledChannels', label: 'Channels', placeholder: 'name, twitch:name, kick:name or address', raw: true, channels: true, hint: 'A plain name means Twitch. You can also switch the open channel in the popup or on Home.' }],
          },
        ],
      },
    ],
  },
  {
    id: 'extension',
    group: 'Extension',
    icon: ICON.extension,
    title: 'Extension',
    hint: 'Look, backup and setup.',
    pages: [
      {
        id: 'look',
        title: 'Look',
        sections: [
          {
            title: 'Extension controls',
            items: [
              {
                kind: 'choice',
                key: 'theme',
                label: 'Theme',
                hint: 'System follows Twitch or Kick there, and your device elsewhere.',
                options: [
                  ['dark', 'Dark'],
                  ['light', 'Light'],
                  ['system', 'System'],
                ],
              },
              {
                kind: 'choice', key: 'corners', label: 'Corner style',
                hint: 'Sharp squares off cyex.tv, Twitch and Kick. Rounded leaves the sites as they are.',
                options: [['rounded', 'Rounded'], ['sharp', 'Sharp']],
              },
            ],
          },
          {
            title: 'Twitch and Kick appearance',
            hint: 'Restyles the sites’ own controls.',
            items: [
              { kind: 'toggle', key: 'twitchCorners', label: 'Round chat buttons', hint: 'Rounds the send, settings and emote buttons. Only with Rounded corners.' },
              { kind: 'toggle', key: 'twitchAccent', label: 'Custom accent', hint: 'Your own color for buttons, links and tabs.' },
              { kind: 'color', key: 'twitchColor', label: 'Accent color', hint: 'Needs Custom accent.' },
            ],
          },
        ],
      },
      {
        id: 'compat',
        title: 'Compatibility',
        sections: [{ title: 'Other extensions', hint: 'Checked on the Twitch or Kick page you have open.', items: [{ kind: 'compat' }] }],
      },
      {
        id: 'backup',
        title: 'Backup',
        sections: [
          {
            title: 'Backup',
            hint: 'Includes settings, nicknames, notes and your other lists. The file can hold private notes, so keep it to yourself.',
            items: [{ kind: 'backup' }],
          },
        ],
      },
      {
        id: 'welcome',
        title: 'Setup',
        sections: [
          {
            title: 'Setup',
            items: [{ kind: 'link', label: 'Setup', hint: 'Go through the first steps again.', href: 'onboarding.html', text: 'Run setup again' }],
          },
        ],
      },
    ],
  },
];

/** Earlier ids of the settings page, so old links (`options.html#usercard`) still land. */
export const OLD_IDS: Record<string, string> = { ignores: 'filters', usercard: 'users', about: 'extension' };

export const findCategory = (id: string): Category | undefined => CATEGORIES.find((c) => c.id === (OLD_IDS[id] ?? id));

/** Every section of a category, in order. */
export const sectionsOf = (c: Category): Section[] => c.pages.flatMap((p) => p.sections);

/** Where a setting is drawn, as the options page's address (`chat/history`); null when it isn't. */
export function pageOf(key: string): string | null {
  for (const c of CATEGORIES) for (const p of c.pages) if (p.sections.some((s) => s.items.some((i) => 'key' in i && i.key === key))) return `${c.id}/${p.id}`;
  return null;
}

/** A section by its category id and title (tests, and links into the menu). */
export function findSection(category: string, title: string): Section | undefined {
  const c = findCategory(category);
  return c ? sectionsOf(c).find((s) => s.title === title) : undefined;
}

/** Reads a dotted key from an object. */
export function getPath(obj: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Whether the setting an item depends on is off, so the item does nothing for now. */
export function unmet(settings: unknown, item: Item): boolean {
  if (!('needs' in item) || !item.needs) return false;
  const value = getPath(settings, item.needs.key);
  const { is, not } = item.needs;
  if (is !== undefined) return value !== is;
  return not === undefined ? value !== true : value === not;
}

/** A copy of `obj` with the dotted key set; the original is untouched. */
export function setPath<T>(obj: T, key: string, value: unknown): T {
  const [head, ...rest] = key.split('.');
  const base = (obj ?? {}) as Record<string, unknown>;
  return { ...base, [head!]: rest.length ? setPath(base[head!], rest.join('.'), value) : value } as T;
}
