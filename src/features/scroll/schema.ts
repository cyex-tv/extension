// Settings-page items for scrolling and the lines chat keeps (Chat → Messages).
import type { Section } from '../../options/schema';

export const CHAT_EXTRAS_SECTION: Section = {
  title: 'More in chat',
  items: [
    { kind: 'toggle', key: 'chat.emoteChanges', label: 'Show emote changes', hint: 'Says when a channel adds, removes or renames an emote.' },
    { kind: 'toggle', key: 'chat.plainNames', label: 'Clickable names without @', hint: 'Click a name in a message to open their card, if they chatted here.' },
  ],
};

export const SCROLL_SECTION: Section = {
  title: 'Scrolling',
  hint: 'Works next to Twitch’s own pause.',
  items: [
    { kind: 'toggle', key: 'chat.pauseOnHover', label: 'Pause on hover', hint: 'Chat stops while you point at it and counts what’s new. Click the count to go back.' },
    { kind: 'number', key: 'chat.pauseStill', label: 'Pause lasts', hint: 'Counts from when your pointer stops moving.', min: 0, max: 60, unit: 's', zero: 'Until it leaves' },
    {
      kind: 'choice',
      key: 'chat.pauseKey',
      label: 'Pause while holding',
      hint: 'Chat stops while you hold this key.',
      options: [
        ['alt', 'Alt'],
        ['ctrl', 'Ctrl'],
        ['shift', 'Shift'],
        ['none', 'None'],
      ],
    },
  ],
};
