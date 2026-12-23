// Settings-page items for scrolling and the lines chat keeps (Chat → Messages).
import type { Section } from '../../options/schema';

export const CHAT_EXTRAS_SECTION: Section = {
  title: 'More in chat',
  items: [
    { kind: 'toggle', key: 'chat.emoteChanges', label: 'Show emote changes', hint: 'A line when a channel adds, removes or renames a cyex.tv, 7TV, BetterTTV or FrankerFaceZ emote.' },
    { kind: 'toggle', key: 'chat.plainNames', label: 'Clickable names without @', hint: 'A name typed without @ opens their card, when they chatted here. Dotted underline.' },
  ],
};

export const SCROLL_SECTION: Section = {
  title: 'Scrolling',
  hint: 'Twitch has its own pause too (Chat settings). Ours pins the view, so either works.',
  items: [
    { kind: 'toggle', key: 'chat.pauseOnHover', label: 'Pause on hover', hint: 'Chat holds still while the pointer is over it. A pill counts what came in; click it to go back.' },
    { kind: 'number', key: 'chat.pauseStill', label: 'Pause lasts', hint: 'Once the pointer rests over chat. Moving it pauses again.', min: 0, max: 60, unit: 's', zero: 'Until it leaves' },
    {
      kind: 'choice',
      key: 'chat.pauseKey',
      label: 'Pause while holding',
      hint: 'A key that holds chat while you press it.',
      options: [
        ['alt', 'Alt'],
        ['ctrl', 'Ctrl'],
        ['shift', 'Shift'],
        ['none', 'None'],
      ],
    },
  ],
};
