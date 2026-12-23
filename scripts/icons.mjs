// The toolbar and store icons: the cyex mark (three square bars, the middle one in the accent)
// on a dark tile with rounded corners, so it shows on light toolbars too. Drawn here so no
// binary files live in the repo.
import { deflateSync } from 'node:zlib';

const ACCENT = [20, 90, 255];
const DARK = [8, 9, 12];
const LIGHT = [232, 232, 234];
// The beta and the self-reloading test build differ by colour, so they can sit next to the store one.
const FLAVOURS = {
  store: { tile: DARK, outer: LIGHT, middle: ACCENT },
  beta: { tile: LIGHT, outer: DARK, middle: ACCENT },
  dev: { tile: DARK, outer: LIGHT, middle: [255, 176, 0] },
};
// Whole pixels per size, so the bars stay sharp: [tile margin, corner radius, outer bar, middle bar],
// bars as [x, y, w, h]. The third bar is the first one moved down. 128 keeps the stores' 16 px margin.
const LAYOUT = {
  16: [0, 3, [2, 2, 8, 3], [5, 6, 9, 3]],
  32: [0, 6, [4, 5, 14, 6], [11, 13, 17, 6]],
  48: [0, 9, [6, 7, 21, 9], [16, 19, 26, 9]],
  128: [16, 18, [28, 31, 42, 18], [49, 55, 51, 18]],
};
const SS = 4;

/** Whether a point is inside the tile (a square with round corners). */
function inTile(x, y, size, margin, radius) {
  const lo = margin + radius;
  const hi = size - margin - radius;
  if (x < margin || y < margin || x >= size - margin || y >= size - margin) return false;
  return Math.hypot(x - Math.min(Math.max(x, lo), hi), y - Math.min(Math.max(y, lo), hi)) <= radius;
}

function draw(size, flavour) {
  const { tile, outer, middle } = FLAVOURS[flavour];
  const [margin, radius, top, mid] = LAYOUT[size];
  const bottom = [top[0], size - top[1] - top[3], top[2], top[3]];
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cover = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) if (inTile(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS, size, margin, radius)) cover++;
      }
      if (!cover) continue;
      const inBar = ([bx, by, w, h]) => x >= bx && x < bx + w && y >= by && y < by + h;
      const [r, g, b] = inBar(mid) ? middle : inBar(top) || inBar(bottom) ? outer : tile;
      px.set([r, g, b, Math.round((cover / (SS * SS)) * 255)], (y * size + x) * 4);
    }
  }
  return px;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** An RGBA PNG of the icon at `size` px. */
export function png(size, flavour = 'store') {
  const px = draw(size, flavour);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) px.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function icons(flavour = 'store') {
  return Object.fromEntries([16, 32, 48, 128].map((s) => [s, png(s, flavour)]));
}
