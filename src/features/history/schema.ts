// Settings-page items for chat history (Chat category). Switching it on, or switching on the
// logs.cyex.app gap fill, needs a host permission: the page calls `requestFor(key, next)` from
// src/permissions.ts straight from the click (see that file).
import type { Section } from '../../options/schema';
import { HISTORY_MAX, HISTORY_MIN, HISTORY_SERVICE_MAX, SCROLLBACK_MAX, SCROLLBACK_MIN } from '../../settings';

export const HISTORY_SECTION: Section = {
  title: 'Recent history',
  hint: 'Twitch only. Kick has no history service.',
  items: [
    {
      kind: 'toggle',
      key: 'history.enabled',
      label: 'Recent history',
      hint: 'The last messages, dimmed, above a Twitch chat when it opens. From recent-messages.zneix.eu; your browser asks for access to it once.',
    },
    {
      kind: 'toggle',
      key: 'history.fromLogs',
      label: 'Fill gaps from logs.cyex.app',
      hint: 'When the history service has nothing for a channel, the history comes from logs.cyex.app instead. Asks for access to logs.cyex.app.',
    },
    {
      kind: 'number',
      key: 'history.lines',
      label: 'History to load',
      hint: `Up to this many. The service keeps ${HISTORY_SERVICE_MAX} per channel; past that, logs.cyex.app fills in when gap filling is on.`,
      min: HISTORY_MIN,
      max: HISTORY_MAX,
      unit: 'lines',
    },
    { kind: 'number', key: 'chat.scrollback', label: 'Messages kept', hint: 'History and live chat together. The oldest history lines go first; Twitch trims its own list.', min: SCROLLBACK_MIN, max: SCROLLBACK_MAX, unit: 'lines' },
  ],
};
