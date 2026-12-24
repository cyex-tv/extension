import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { icons } from './icons.mjs';

/** The pixel at x, y of one of our PNGs (RGBA, no row filters), as [r, g, b, a]. */
function pixel(png, x, y) {
  const size = png.readUInt32BE(16);
  const data = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const at = y * (size * 4 + 1) + 1 + x * 4;
  return [...data.subarray(at, at + 4)];
}

const GREY = [154, 156, 164, 255];
const ACCENT = [20, 90, 255, 255];

describe('the icons', () => {
  it('are hollow bars on nothing: grey outside, the accent in the middle, at every size', () => {
    for (const [size, png] of Object.entries(icons())) {
      const n = Number(size);
      const colours = new Set();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) colours.add(pixel(png, x, y).join());
      // No tile, and no half-covered pixels that would blur an edge.
      expect([...colours].sort(), size).toEqual(['0,0,0,0', GREY.join(), ACCENT.join()].sort());
      // The inside of the middle bar is see-through, its edge is not.
      expect(pixel(png, Math.floor(n * 0.6), n / 2)[3], size).toBe(0);
      const column = Array.from({ length: n }, (_, y) => pixel(png, Math.floor(n * 0.6), y).join());
      expect(column, size).toContain(ACCENT.join());
    }
  });

  it('leave the stores’ margin around the 128 px art', () => {
    const png = icons()[128];
    for (let i = 0; i < 128; i++) for (const edge of [15, 112]) expect(pixel(png, edge, i)[3] + pixel(png, i, edge)[3]).toBe(0);
  });

  it('show on light and on dark browsers', () => {
    const light = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (c[i] / 255 <= 0.04045 ? c[i] / 255 / 12.92 : ((c[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
    const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    for (const ground of [[255, 255, 255], [223, 227, 234], [60, 60, 60], [32, 33, 36]]) expect(contrast(GREY, ground), ground.join()).toBeGreaterThan(2);
  });

  it('tell the beta and the test build apart from the store build', () => {
    const middles = ['store', 'beta', 'dev'].map((f) => pixel(icons(f)[32], 16, 13).join());
    expect(new Set(middles).size).toBe(3);
  });
});
