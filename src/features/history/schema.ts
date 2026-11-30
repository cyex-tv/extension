// Settings-page items for chat history (Chat category). Switching it on, or switching on the
// logs.cyex.app gap fill, needs a host permission: the page calls `requestFor(key, next)` from
// src/permissions.ts straight from the click (see that file).
import type { Section } from '../../options/schema';
import { HISTORY_MAX } from '../../settings';

export const HISTORY_SECTION: Section = {
  title: 'Recent history',
  hint: 'Twitch only. Kick has no history service.',
  items: [
    {
      kind: 'toggle',
      key: 'history.enabled',
      label: 'Recent history',
      hint: 'Shows the last messages, dimmed, above chat when you open a Twitch chat. Asks recent-messages.zneix.eu for the channel’s recent lines; your browser asks for access to it once.',
    },
    {
      kind: 'toggle',
      key: 'history.fromLogs',
      label: 'Fill gaps from logs.cyex.app',
      hint: 'When the history service has nothing for a channel, the history comes from logs.cyex.app instead. Asks for access to logs.cyex.app.',
    },
    { kind: 'number', key: 'history.lines', label: 'History to load', hint: `Up to this many. The history service keeps ${HISTORY_MAX} per channel.`, min: 1, max: HISTORY_MAX, unit: 'lines' },
  ],
};
