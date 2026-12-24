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
      hint: 'Point at a link to see its title, picture and real address. The link goes to the source below; the extension never opens it.',
    },
    {
      kind: 'choice',
      key: 'links.resolver',
      label: 'Link previews from',
      hint: 'cyex uses embed.cyex.app for well-known sites and Chatterino for the rest. Chatterino uses braize.pajlada.com for all links.',
      options: [
        ['cyex', 'cyex'],
        ['chatterino', 'Chatterino'],
      ],
    },
    {
      kind: 'choice',
      key: 'links.thumbnails',
      label: 'Preview size',
      hint: 'Needs Link previews.',
      needs: { key: 'links.enabled' },
      options: [
        ['small', 'Small'],
        ['medium', 'Medium'],
        ['large', 'Large'],
      ],
    },
  ],
};
