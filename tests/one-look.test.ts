// Every surface reads as one product: corners from the shared tokens, one look for questions over
// the page, one way of writing labels and hints.
// @ts-expect-error node's own module: the project has no node types
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../src/options/schema';
import { tooBigMessage } from '../src/settings';
import { askCss } from '../src/ui/site-tokens';

const menuCss: string = readFileSync('src/menu/menu.css', 'utf8');
const sources: Record<string, string> = Object.fromEntries(
  ['src/features', 'src/health'].flatMap((dir) =>
    (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.ts'))
      .map((f) => [`${dir}/${f.replaceAll('\\', '/')}`, readFileSync(`${dir}/${f}`, 'utf8') as string]),
  ),
);

describe('surfaces on the site', () => {
  it('take their corners from the shared tokens', () => {
    const own = Object.entries(sources).flatMap(([file, text]) =>
      // 1 and 2px are marks a few pixels big; 0, percentages and 999px are shapes, not corners.
      [...text.matchAll(/border-radius: ?([3-9]|1\d)px/g)].map((m) => `${file}: ${m[0]}`),
    );
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(own).toEqual([]);
  });

  it('a question keeps the fill of the button that acts under the pointer, in contrast themes too', () => {
    const css = askCss('.q', '.yes', 'red', 'white');
    expect(css).toContain('.q button.yes,.q button.yes:hover{background:red;border-color:red;color:white}');
    expect(css.indexOf('.q button.yes:hover{')).toBeGreaterThan(css.indexOf('.q button:hover{'));
    expect(css).toMatch(/forced-colors:active\)\{\.q button\.yes,\.q button\.yes:hover\{forced-color-adjust:none;background:Highlight/);
    for (const [file, sel] of [['names/clicks.ts', 'cyextv-ban'], ['composer/box.ts', 'cyextv-cheer']] as const)
      expect(sources[`src/features/${file}`]).toContain(`askCss('.${sel}-ask', '.${sel}-yes'`);
  });
});

describe('the settings', () => {
  it('buttons that ask again hold the room of their longer label', () => {
    expect(menuCss).toMatch(/\.btn\[data-wide\]::after \{ content: attr\(data-wide\); height: 0;/);
  });

  it('names of things on the site keep their capital after Hide', () => {
    const labels = CATEGORIES.flatMap((c) => c.pages).flatMap((p) => p.sections).flatMap((s) => s.items).map((i) => ('label' in i ? i.label : ''));
    expect(labels.filter((l) => /^Hide (bits|kick|hype|prime)/.test(l))).toEqual([]);
    expect(labels).toContain('Hide Bits button');
  });

  it('labels have no full stop, hints end with one', () => {
    const said = CATEGORIES.flatMap((c) => c.pages).flatMap((p) => p.sections).flatMap((s) => [s, ...s.items]) as { label?: string; title?: string; hint?: string }[];
    const names = said.map((x) => x.label ?? x.title ?? '');
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((n) => /\.$/.test(n))).toEqual([]);
    expect(said.map((x) => x.hint).filter((h) => h && !/[.?”)]$/.test(h))).toEqual([]);
  });

  it('sizes use a decimal comma', () => {
    expect(tooBigMessage(1536)).toContain('1,5 KB');
  });
});
