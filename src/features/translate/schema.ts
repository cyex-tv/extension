// Settings-page items for translation (Chat category). Switching it on needs host access to
// translate.googleapis.com: the page calls `requestFor('translate.enabled', next)` from
// src/permissions.ts straight from the click.
import type { Section } from '../../options/schema';
import { TRANSLATE_LANGUAGES } from '../../settings';

export const TRANSLATE_SECTION: Section = {
  title: 'Translation',
  items: [
    {
      kind: 'toggle',
      key: 'translate.enabled',
      label: 'Translate button',
      hint: 'Adds a Translate button at the end of each chat line. Pressing it sends that message to Google Translate; nothing is sent until you press it.',
    },
    { kind: 'choice', key: 'translate.to', label: 'Translate into', hint: 'Like the browser uses your browser’s language.', options: TRANSLATE_LANGUAGES.map(([code, name]) => [code, name] as [string, string]) },
  ],
};
