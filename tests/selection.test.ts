// The owner's strict rule: nothing selected, active or highlighted is marked with a bar, edge, rail
// or underline on any side. It gets a fill. And our own scroll bars all come from `slimScroll`.
import { describe, expect, it } from 'vitest';
import { slimScroll } from '../src/ui/scrollbar';

const sources = Object.entries((import.meta as unknown as { glob(p: string, o: object): unknown }).glob('../src/**/*.{ts,css,html}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(([path, text]) => ({ path: path.slice(3), text }));
const hits = (re: RegExp, allow: (line: string, path: string) => boolean = () => false) =>
  sources.flatMap(({ path, text }) => text.split('\n').flatMap((line, i) => (re.test(line) && !allow(line, path) ? [`${path}:${i + 1}`] : [])));

describe('nothing is marked with a bar on an edge', () => {
  it('reads every source file', () => expect(sources.length).toBeGreaterThan(100));

  it('has no inset shadow pushed to one side (it wraps around rounded corners)', () => {
    expect(hits(/inset\s+(?:-?[1-9]\d*px\s+-?\d+(?:px)?|0(?:px)?\s+-?[1-9]\d*px)/)).toEqual([]);
  });

  it('has no thick or accent border on one side, but for the grey rail of a translation', () => {
    const one = /border-(?:top|right|bottom|left|inline-start|inline-end|block-start|block-end)\s*:\s*(?:[2-9]px|[^;}]*--accent|[^;}]*--cyextv-hl)/;
    expect(hits(one, (line) => line.includes('${OUT_CLASS}'))).toEqual([]);
  });
});

describe('the slim scroll bar', () => {
  it('leaves scrollbar-width and scrollbar-color to browsers without the webkit parts', () => {
    const [plain, webkit] = slimScroll('.x').split('@supports') as [string, string];
    expect(plain).toContain('scrollbar-width:thin');
    expect(webkit).toContain('.x{scrollbar-width:auto;scrollbar-color:auto}');
    expect(webkit).toContain('.x::-webkit-scrollbar-button{display:none}');
  });

  it('is the only one our features draw', () => {
    expect(hits(/scrollbar-(?:width|color)\s*:/, (_l, path) => !path.startsWith('src/features/'))).toEqual([]);
  });
});
