// The settings page's items for the chat parity features (src/features/chat-settings.ts), in the
// page's own item types. src/options/schema.ts puts each section on its sub-page.
import type { Section } from '../options/schema';
import { ALERT_FIELDS, WHEN_FIELDS } from './highlights/schema';

const CLICKS: [string, string][] = [
  ['card', 'User card'],
  ['reply', 'Reply'],
  ['mention', 'Mention'],
  ['copy', 'Copy name'],
  ['timeout', 'Time out (mods)'],
  ['ban', 'Ban, after you confirm (mods)'],
  ['logs', 'Logs'],
  ['none', 'Nothing'],
];

const lines: Section = {
  title: 'Lines',
  items: [
    { kind: 'toggle', key: 'lines.daySeparators', label: 'Day separators', hint: 'A line with the date when a new day starts.' },
    { kind: 'toggle', key: 'lines.scrollMarks', label: 'Scroll marks', hint: 'Ticks on the chat’s edge at mentions and highlights. Click one to jump there.' },
    { kind: 'toggle', key: 'lines.copyButton', label: 'Copy button', hint: 'In the buttons a line shows on hover. Shift copies with the time and name.' },
    {
      kind: 'choice',
      key: 'lines.meStyle',
      label: '/me messages',
      hint: 'Twitch draws them in the chatter’s color.',
      options: [
        ['colored', 'Colored'],
        ['italic', 'Italic'],
        ['both', 'Both'],
        ['none', 'Plain'],
      ],
    },
    {
      kind: 'choice',
      key: 'lines.mentionStyle',
      label: 'Mentions',
      hint: 'How @name looks in messages, from the colors of people who chatted here. Twitch.',
      options: [
        ['colored', 'Their color'],
        ['painted', 'Their paint'],
        ['default', 'Like the site'],
      ],
    },
    { kind: 'toggle', key: 'lines.hideShared', label: 'Hide shared chat', hint: 'Twitch: messages from the other channels when streams share their chat.' },
  ],
};

const similar: Section = {
  title: 'Similar messages',
  hint: 'Messages very like one sent just before. Never highlighted ones, nor yours unless you say so.',
  items: [
    {
      kind: 'choice',
      key: 'similar.mode',
      label: 'Similar messages',
      options: [
        ['off', 'Off'],
        ['dim', 'Dim'],
        ['hide', 'Hide'],
      ],
    },
    { kind: 'number', key: 'similar.threshold', label: 'How alike', hint: 'In percent of the letters.', min: 50, max: 100, unit: '%' },
    { kind: 'number', key: 'similar.maxAge', label: 'Within', hint: 'Up to 10 minutes.', min: 1, max: 600, unit: 's' },
    { kind: 'number', key: 'similar.depth', label: 'Compared with', hint: 'How many of the latest messages.', min: 1, max: 20, unit: 'messages' },
    { kind: 'toggle', key: 'similar.sameUser', label: 'Same chatter only', hint: 'Only someone repeating themself.' },
    { kind: 'toggle', key: 'similar.own', label: 'Check your own messages', hint: 'Your lines count too. Ctrl+H hides or shows near-duplicates in this tab.' },
  ],
};

const names: Section[] = [
  {
    title: 'Names',
    items: [
      {
        kind: 'choice',
        key: 'names.display',
        label: 'Names show as',
        hint: 'The second name only shows when it differs beyond capitals. Twitch; Kick has no display names.',
        options: [
          ['both', 'Display (login)'],
          ['display', 'Display name'],
          ['login', 'Login'],
          ['loginDisplay', 'login (Display)'],
        ],
      },
    ],
  },
  {
    title: 'Clicking a name',
    hint: 'User card is the site’s own. Logs opens the card at their logs.',
    items: [
      { kind: 'choice', key: 'names.click.plain', label: 'Click', options: CLICKS },
      { kind: 'choice', key: 'names.click.ctrl', label: 'Ctrl or Cmd click', options: CLICKS },
      { kind: 'choice', key: 'names.click.shift', label: 'Shift click', options: CLICKS },
      { kind: 'choice', key: 'names.click.middle', label: 'Middle click', options: CLICKS },
    ],
  },
];

const badges: Section = {
  title: 'Badges',
  hint: 'Lines from people wearing a badge: moderator, vip, subscriber, founder, broadcaster or any badge’s name.',
  items: [
    {
      kind: 'rules',
      key: 'highlight.badges',
      label: 'Badges',
      fields: [
        { key: 'badge', label: 'Badge', kind: 'text', placeholder: 'Badge, like vip' },
        { key: 'sound', label: 'Sound', kind: 'bool', hint: 'Plays the chime.' },
        ...ALERT_FIELDS,
        { key: 'color', label: 'Color', kind: 'color', hint: 'Tints the message. Empty goes back to amber.' },
        ...WHEN_FIELDS,
      ],
      blank: { badge: '', color: '', sound: false },
    },
  ],
};

const highlightLook: Section = {
  title: 'Look',
  hint: 'For every highlight.',
  items: [
    {
      kind: 'choice',
      key: 'highlight.style',
      label: 'Highlights show as',
      options: [
        ['standard', 'Tint and bar'],
        ['minimal', 'Bar only'],
        ['none', 'Nothing'],
      ],
    },
    { kind: 'number', key: 'highlight.opacity', label: 'Tint strength', min: 5, max: 60, unit: '%' },
  ],
};

const composer: Section[] = [
  {
    title: 'Suggestions',
    items: [
      { kind: 'toggle', key: 'composer.commandCompletion', label: 'Commands after /', hint: 'Tab finishes the site’s commands and yours. Mod commands only where you are a mod.' },
      {
        kind: 'choice',
        key: 'composer.colon',
        label: 'Emote suggestions',
        hint: 'A short list while you type. Tab or Enter adds one.',
        options: [
          ['colon', 'After :'],
          ['always', 'Always'],
          ['off', 'Off'],
        ],
      },
      {
        kind: 'choice',
        key: 'composer.match',
        label: 'Match',
        options: [
          ['start', 'Starts with'],
          ['includes', 'Includes'],
        ],
      },
      { kind: 'toggle', key: 'composer.emoji', label: 'Emoji in suggestions', hint: 'After a colon, like :fire.' },
    ],
  },
  {
    title: 'Sending',
    items: [
      { kind: 'toggle', key: 'composer.ctrlEnter', label: 'Ctrl+Enter keeps the text', hint: 'Sends and leaves the message in the box, to send it again.' },
      { kind: 'toggle', key: 'composer.commands', label: 'Custom commands', hint: 'Your /name commands are filled in before sending. Set them under Custom commands.' },
      {
        kind: 'toggle',
        key: 'composer.bypassDuplicate',
        label: 'Send the same message again',
        hint: 'Twitch refuses a repeat within 30 s. This adds an invisible character so it goes through.',
      },
    ],
  },
];

const quickReplies: Section = {
  title: 'Quick replies',
  hint: 'Phrases you type often (a greeting, a link, a rule). Save up to 20 on this device; the button by the message box puts one into the box, and you send it yourself.',
  items: [{ kind: 'toggle', key: 'composer.quickReplies', label: 'Quick replies button' }, { kind: 'localList', list: 'quickReplies' }],
};

const commands: Section = {
  title: 'Custom commands',
  hint: 'Type /name and it sends what you set. {user} is you, {channel} the channel, {1} {2} the words after it.',
  items: [{ kind: 'localList', list: 'commands' }],
};

const emoteLooks: Section = {
  title: 'Effects and unlisted',
  items: [
    { kind: 'toggle', key: 'emoteFx.effects', label: 'Emote effects', hint: 'BTTV’s w! h! v! z! before an emote, and FFZ’s flip, rotate and grow emotes.' },
    { kind: 'toggle', key: 'emoteFx.modifiers', label: 'Emote modifiers', hint: 'cyex.tv�s KEKW+w, catJAM+f+rb: flip, stretch, spin and more, when the channel allows them.' },
    {
      kind: 'choice',
      key: 'emoteFx.unlisted',
      label: 'Unlisted 7TV emotes',
      hint: 'Emotes 7TV hasn’t reviewed for its catalogue. Blurred ones clear on hover.',
      options: [
        ['blur', 'Blur'],
        ['hide', 'Hide'],
        ['show', 'Show'],
      ],
    },
    { kind: 'number', key: 'emoteFx.spacing', label: 'Emote spacing', hint: 'Extra space either side. Below 0 brings them closer.', min: -6, max: 10, unit: 'px', zero: 'Like the site' },
  ],
};

const aliases: Section = {
  title: 'Your names for emotes',
  hint: 'Only for you: tooltips and completion use them, your messages keep the real name.',
  items: [{ kind: 'toggle', key: 'emoteFx.aliases', label: 'Use your names' }, { kind: 'localList', list: 'aliases' }],
};

export const PARITY = { lines, similar, names, badges, highlightLook, composer, quickReplies, commands, emoteLooks, aliases };
