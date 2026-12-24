// Settings-page items for link previews (Chat category). Switching previews on, or picking
// another source while they're on, needs host access to that source only: the page calls
// `requestFor(key, next)` from src/permissions.ts straight from the click.
import type { Section } from '../../options/schema';

export const LINKS_SECTION: Section = {
  title: 'Links',
  items: [
    {
      kind: 'toggle',
      key: 'links.enabled',
      label: 'Link previews',
      hint: 'Hover a link for its title and picture, with the site it really goes to on top. The link is sent to the preview source below, never opened by the extension.',
    },
    {
      kind: 'choice',
      key: 'links.resolver',
      label: 'Link previews from',
      hint: 'cyex: embed.cyex.app for well-known sites, Chatterino’s for the rest. Chatterino: Chatterino’s public resolver (braize.pajlada.com) for every link.',
      options: [
        ['cyex', 'cyex'],
        ['chatterino', 'Chatterino'],
      ],
    },
    {
      kind: 'choice',
      key: 'links.thumbnails',
      label: 'Preview size',
      hint: 'How big the picture is in a link’s preview. Needs Link previews.',
      needs: { key: 'links.enabled' },
      options: [
        ['small', 'Small'],
        ['medium', 'Medium'],
        ['large', 'Large'],
      ],
    },
  ],
};
