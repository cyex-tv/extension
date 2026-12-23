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

const DARK = [8, 9, 12, 255];
const LIGHT = [232, 232, 234, 255];
const ACCENT = [20, 90, 255, 255];

describe('the icons', () => {
  it('are a dark tile with light outer bars and the accent in the middle, at every size', () => {
    for (const [size, png] of Object.entries(icons())) {
      const n = Number(size);
      const colours = new Set();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (pixel(png, x, y)[3] === 255) colours.add(pixel(png, x, y).join());
      expect([...colours].sort(), size).toEqual([DARK.join(), LIGHT.join(), ACCENT.join()].sort());
      // The tile's corners are cut away; its middle is the accent bar.
      expect(pixel(png, 0, 0)[3], size).toBe(0);
      expect(pixel(png, Math.floor(n * 0.6), Math.floor(n / 2)), size).toEqual(ACCENT);
    }
  });

  it('leave the stores’ margin around the 128 px art', () => {
    const png = icons()[128];
    expect(pixel(png, 15, 64)[3]).toBe(0);
    expect(pixel(png, 16, 64)).toEqual(DARK);
    expect(pixel(png, 111, 64)).toEqual(DARK);
    expect(pixel(png, 112, 64)[3]).toBe(0);
  });

  it('tell the beta and the test build apart from the store build', () => {
    const at = (flavour, x, y) => pixel(icons(flavour)[32], x, y);
    expect(at('store', 16, 2)).toEqual(DARK);
    expect(at('beta', 16, 2)).toEqual(LIGHT);
    expect(at('dev', 16, 2)).toEqual(DARK);
    expect(at('dev', 16, 16)).toEqual([255, 176, 0, 255]);
  });
});
