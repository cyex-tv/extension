// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { HEADER_CSS, LAYER_CSS } from '../src/features/people/card-header';

it('gives our card buttons and icons their look on both sites, apart from Twitch’s own card', () => {
  for (const part of ['.cyextv-tools{', '.cyextv-name-copy svg', '.cyextv-tools svg', '.cyextv-identity{', '.cyextv-badge-tip{']) {
    expect(LAYER_CSS).toContain(part);
  }
  // Kick loads this one on a page with a busy chat, where `:has()` is worked out for every row.
  expect(LAYER_CSS).not.toContain(':has(');
  expect(LAYER_CSS).not.toContain('viewer-card');
  expect(HEADER_CSS).toContain('.viewer-card');
});
