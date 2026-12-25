// Rules of our pages' stylesheets that a test document can't measure.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = (name) => readFileSync(new URL(`../src/${name}.css`, import.meta.url), 'utf8');

describe('the stylesheets', () => {
  it('keep a menu button’s reset weaker than any class', () => {
    expect(css('menu/menu')).toContain(':where(.menu) :where(button, input) { font: inherit; color: inherit; }');
  });

  it('fill a picked role, and mark picks in forced colors', () => {
    expect(css('onboarding/onboarding')).toMatch(/\.role\.on \{ background:/);
    for (const name of ['popup/popup', 'menu/menu', 'onboarding/onboarding']) expect(css(name)).toContain('@media (forced-colors: active)');
  });

  it('keep long words inside the popup', () => {
    expect(css('popup/popup')).toContain('body > main, body > main > section { grid-template-columns: minmax(0, 1fr); }');
  });
});
