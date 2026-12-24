// Every surface reads as one product: corners from the shared tokens, one look for questions over
// the page, one way of writing labels and hints.
// @ts-expect-error node's own module: the project has no node types
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../src/options/schema';
import { describe as say, formatDuration } from '../src/features/moderation/commands';
import { modCss } from '../src/features/moderation/style';
import { MOD_DEFAULTS, tooBigMessage } from '../src/settings';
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

describe('the mod tools', () => {
  const css = modCss(MOD_DEFAULTS);
  /** What the cascade leaves of a property for a plain selector of the sheet (later rules win). */
  const last = (sel: string, prop: string) =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1]!.trim().split(',').includes(sel))
      .flatMap((m) => m[2]!.split(';').filter((d) => d.startsWith(`${prop}:`)))
      .at(-1);

  it('have buttons and fields 28px high with 13px text, on the card and in the panels', () => {
    for (const sel of ['[data-cyextv-modbar] button', '.cyextv-mp button']) {
      expect(last(sel, 'height'), sel).toBe('height:28px');
      expect(last(sel, 'font'), sel).toMatch(/^font:600 13px\//);
    }
    for (const sel of ['[data-cyextv-modbar] input', '.cyextv-mp input']) expect(last(sel, 'height'), sel).toBe('height:28px');
  });

  it('show focus with a ring 2px away, on fields too', () => {
    expect(css).toContain('[data-cyextv-modbar] :is(button,input):focus-visible,.cyextv-mp input:focus-visible{outline:2px solid currentColor;outline-offset:2px}');
    expect(last('.cyextv-mp button:focus-visible', 'outline-offset')).toBe('outline-offset:2px');
    expect(css).not.toContain('outline:none');
  });

  it('keep the fill of the button that acts under the pointer, in contrast themes too', () => {
    for (const [cls, fill] of [['primary', 'var(--cx-text)'], ['danger', 'var(--cx-danger-fill)']]) {
      const b = `.cyextv-mp button.cyextv-mp-${cls}`;
      expect(css).toContain(`${b},${b}:hover{background:${fill};`);
      expect(css).toContain(`${b}:hover{filter:brightness(.92)}`);
      expect(css).toContain(`@media (forced-colors:active){${b},${b}:hover{forced-color-adjust:none;background:Highlight;`);
    }
  });

  it('hold the room of a longer label and of a longer count', () => {
    expect(css).toMatch(/\.cyextv-mp button\[data-wide\]::after\{content:attr\(data-wide\);height:0;/);
    expect(css).toMatch(/\.cyextv-mp\[data-kind="progress"\]\{width:\d+px/);
    expect(css).toMatch(/\.cyextv-mp-sent\{[^}]*min-height:2\.9em/);
    expect(sources['src/features/moderation/nukes.ts']).toContain("div('cyextv-mp-sent'");
  });

  it('say “Time out 10m” everywhere', () => {
    expect(say({ kind: 'timeout', login: 'nora', seconds: 600 })).toBe(`Time out ${formatDuration(600)}`);
    const other = Object.entries(sources).filter(([f, text]) => f.startsWith('src/features/moderation/') && /[`'"]Timeout (?:\$|\d)/.test(text));
    expect(other.map(([f]) => f)).toEqual([]);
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
