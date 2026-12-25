// The settings page's items for the chat parity features (src/features/chat-settings.ts), in the
// page's own item types. src/options/schema.ts puts each section on its sub-page.
import type { Section } from '../options/schema';
import { ALERT_FIELDS, WHEN_FIELDS } from './highlights/schema';

const CLICKS: [string, string][] = [
  ['card', 'Usercard'],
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
    { kind: 'toggle', key: 'lines.daySeparators', label: 'Day separators', hint: 'Shows the date when a new day starts.' },
    { kind: 'toggle', key: 'lines.scrollMarks', label: 'Scroll marks', hint: 'Marks mentions and highlights along the edge of chat. Click one to jump there. Twitch only.' },
    {
      kind: 'choice',
      key: 'lines.meStyle',
      label: '/me messages',
      hint: 'Twitch uses the chatter’s color.',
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
      hint: 'How @name looks, for people who chatted here.',
      options: [
        ['colored', 'Their color'],
        ['painted', 'Their paint'],
        ['default', 'Like the site'],
      ],
    },
    { kind: 'toggle', key: 'lines.hideShared', label: 'Hide shared chat', hint: 'Hides messages from the other channels on a shared chat. Twitch only.' },
  ],
};

const similar: Section = {
  title: 'Similar messages',
  hint: 'Messages almost the same as a recent one. Highlights are never touched. Ctrl+H hides or shows them.',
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
    { kind: 'number', key: 'similar.threshold', label: 'How alike', hint: 'How much of the text has to match.', min: 50, max: 100, unit: '%' },
    { kind: 'number', key: 'similar.maxAge', label: 'Within', min: 1, max: 600, unit: 's' },
    { kind: 'number', key: 'similar.depth', label: 'Compared with', hint: 'How many recent messages to check.', min: 1, max: 20, unit: 'messages' },
    { kind: 'toggle', key: 'similar.sameUser', label: 'Same chatter only', hint: 'Only when people repeat themselves.' },
    { kind: 'toggle', key: 'similar.own', label: 'Check your own messages', hint: 'Off leaves your messages alone.' },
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
        hint: 'The second name shows only when it’s really different. Twitch only.',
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
    hint: 'Logs opens the usercard at their messages.',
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
  hint: 'Highlight people by badge: moderator, vip, subscriber, founder, broadcaster or any other.',
  items: [
    {
      kind: 'rules',
      key: 'highlight.badges',
      label: 'Badges',
      fields: [
        { key: 'badge', label: 'Badge', kind: 'text', placeholder: 'Badge, like vip' },
        { key: 'sound', label: 'Sound', kind: 'bool', hint: 'Plays your alert sound.' },
        ...ALERT_FIELDS,
        { key: 'color', label: 'Color', kind: 'color', hint: 'Clear it for amber.', fallback: '#d9822b' },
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
        ['standard', 'Tint'],
        ['minimal', 'Light tint'],
        ['none', 'Nothing'],
      ],
    },
    { kind: 'number', key: 'highlight.opacity', label: 'Tint strength', hint: 'Needs a tint above.', needs: { key: 'highlight.style', not: 'none' }, min: 5, max: 60, unit: '%' },
  ],
};

const composer: Section[] = [
  {
    title: 'Suggestions',
    items: [
      { kind: 'toggle', key: 'composer.commandCompletion', label: 'Commands after /', hint: 'Press Tab to finish a command. Mod commands show only where you’re a mod.' },
      {
        kind: 'choice',
        key: 'composer.colon',
        label: 'Emote suggestions',
        hint: 'A short list while you type. Tab or Enter picks one.',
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
      { kind: 'toggle', key: 'composer.ctrlEnter', label: 'Ctrl+Enter keeps the text', hint: 'Sends the message and leaves it in the box.' },
      { kind: 'toggle', key: 'composer.commands', label: 'Custom commands', hint: 'Turns your commands into their text when you send. Add them under Custom commands.' },
      {
        kind: 'toggle',
        key: 'composer.bypassDuplicate',
        label: 'Bypass duplicate message warning',
        hint: 'Twitch blocks repeats within 30s. This adds an invisible character so yours goes through.',
      },
    ],
  },
];

const quickReplies: Section = {
  title: 'Quick replies',
  hint: 'Save up to 20 phrases on this device. Pick one to put it in the message box, then send it yourself.',
  items: [{ kind: 'toggle', key: 'composer.quickReplies', label: 'Quick replies button' }, { kind: 'localList', list: 'quickReplies' }],
};

const commands: Section = {
  title: 'Custom commands',
  hint: 'Type /name to send your text. {user} is you, {channel} the channel, {1} and {2} the words after it.',
  items: [{ kind: 'localList', list: 'commands' }],
};

const emoteLooks: Section = {
  title: 'Effects and unlisted',
  items: [
    { kind: 'toggle', key: 'emoteFx.effects', label: 'Emote effects', hint: 'w! h! v! z! from BetterTTV, and flip, rotate and grow from FrankerFaceZ.' },
    { kind: 'toggle', key: 'emoteFx.modifiers', label: 'Emote modifiers', hint: 'Like KEKW+w or catJAM+f+rb on cyex.tv: flip, stretch, spin and more, if the channel allows it.' },
    {
      kind: 'choice',
      key: 'emoteFx.unlisted',
      label: 'Unlisted 7TV emotes',
      hint: 'Emotes 7TV hasn’t reviewed. Point at a blurred one to see it.',
      options: [
        ['blur', 'Blur'],
        ['hide', 'Hide'],
        ['show', 'Show'],
      ],
    },
    { kind: 'number', key: 'emoteFx.spacing', label: 'Emote spacing', hint: 'Below 0 moves emotes closer together.', min: -6, max: 10, unit: 'px', zero: 'Like the site' },
  ],
};

const aliases: Section = {
  title: 'Your names for emotes',
  hint: 'Rename emotes for yourself. Your messages still use the real name.',
  items: [{ kind: 'toggle', key: 'emoteFx.aliases', label: 'Use your names' }, { kind: 'localList', list: 'aliases' }],
};

export const PARITY = { lines, similar, names, badges, highlightLook, composer, quickReplies, commands, emoteLooks, aliases };
