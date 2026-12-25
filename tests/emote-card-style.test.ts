// @vitest-environment jsdom
// The card shares the hover preview's look, whose own styles can come later in the page and must not win there.
import { expect, it } from 'vitest';
import { emoteClick } from '../src/features/composer/emote-click';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

it('keeps the card’s own picture size whatever the order of the styles', () => {
  const card = emoteClick();
  card.start!({ doc: document, site: twitch, settings: DEFAULTS, index: null as never, now: () => 0, channel: () => null, others: () => [], local: null });
  const css = document.getElementById('cyextv-emoteClick')!.textContent!;
  expect(css).toContain('.cyextv-tip.cyextv-emote-card img{');
  // Named by its own class alone, a rule ties with the preview's.
  expect(css.match(/(?<!\.cyextv-tip)\.cyextv-emote-card/g)).toBeNull();
  card.stop!();
});
