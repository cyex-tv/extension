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

it('keeps the header icons at 3:1 or better on any banner', () => {
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const hex = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const ground = /\.viewer-card-header__banner \.cyextv-tools\{[^}]*background:#([0-9a-f]{8})/.exec(HEADER_CSS)![1]!;
  const alpha = parseInt(ground.slice(6), 16) / 255;
  // White, black and a mid grey banner; our grey icons, Twitch's own mark.
  for (const banner of [255, 0, 128]) {
    const under = lum(hex(ground).map((v) => v * alpha + banner * (1 - alpha)));
    for (const icon of ['efeff1', 'a970ff']) expect((lum(hex(icon)) + 0.05) / (under + 0.05)).toBeGreaterThanOrEqual(3);
  }
});
