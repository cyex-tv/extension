import { expect, it } from 'vitest';
import { badge } from '../src/cosmetics/seventv';
import { names } from '../src/settings';

it('cleans a login list the same way however often it is loaded', () => {
  expect(names(['@ Bob', '@@x', ' @bob ', '@'])).toEqual(['bob', 'x']);
});

it('takes 7TV badge pictures from 7TV only', () => {
  const at = (url: string) => badge('B', { name: 'B', host: { url, files: [{ name: '1x.webp' }] } });
  expect(at('//cdn.7tv.app/badge/B')?.urls[0]).toBe('https://cdn.7tv.app/badge/B/1x.webp');
  expect(at('https://pictures.example/badge/B')).toBeNull();
  expect(at('https://cdn.7tv.app.evil.example/B')).toBeNull();
});
