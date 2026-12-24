// Settings-page items for chat history (Chat category). Switching it on, or switching on the
// logs.cyex.app gap fill, needs a host permission: the page calls `requestFor(key, next)` from
// src/permissions.ts straight from the click (see that file).
import type { Section } from '../../options/schema';
import { HISTORY_MAX, HISTORY_MIN, HISTORY_SERVICE_MAX, SCROLLBACK_MAX, SCROLLBACK_MIN } from '../../settings';

export const HISTORY_SECTION: Section = {
  title: 'Recent chat history',
  hint: 'Twitch only.',
  items: [
    {
      kind: 'toggle',
      key: 'history.enabled',
      label: 'Recent chat history',
      hint: 'Shows earlier messages when you open a chat. From recent-messages.zneix.eu. Asks for access once.',
    },
    {
      kind: 'toggle',
      key: 'history.fromLogs',
      label: 'Fill gaps from logs.cyex.app',
      hint: 'Adds what’s missing and loads more when you scroll up. Asks for access once.',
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
    { kind: 'number', key: 'chat.scrollback', label: 'Messages kept', hint: 'History and live chat together. The oldest go first.', min: SCROLLBACK_MIN, max: SCROLLBACK_MAX, unit: 'lines' },
  ],
};
