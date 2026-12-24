// The toolbar and store icons: the cyex.tv mark (three hollow square bars, the middle one in the
// accent) on transparency. The outer bars are a grey that shows on light and dark browsers alike,
// as one file has to do for both. Drawn here so no binary files live in the repo.
import { deflateSync } from 'node:zlib';

const GREY = [154, 156, 164];
// The beta and the self-reloading test build differ by the middle bar, so they can sit next to the store one.
const MIDDLE = { store: [20, 90, 255], beta: [0, 184, 212], dev: [255, 176, 0] };
// Whole pixels per size, so the bars stay sharp: [line width, outer bar, middle bar], bars as
// [x, y, w, h]. The third bar is the first one moved down. 32 is the mark's own grid; 128 is that
// times three inside the stores' 16 px margin; 16 has taller bars, or their insides would close up.
const LAYOUT = {
  16: [1, [1, 1, 9, 4], [5, 6, 10, 4]],
  32: [2, [3, 5, 15, 6], [10, 13, 18, 6]],
  48: [3, [4, 6, 23, 10], [15, 19, 28, 10]],
  128: [6, [25, 31, 45, 18], [46, 55, 54, 18]],
};

function draw(size, flavour) {
  const [line, top, mid] = LAYOUT[size];
  const bottom = [top[0], size - top[1] - top[3], top[2], top[3]];
  const px = Buffer.alloc(size * size * 4);
  for (const [bar, colour] of [[top, GREY], [bottom, GREY], [mid, MIDDLE[flavour]]]) {
    const [bx, by, w, h] = bar;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x >= line && x < w - line && y >= line && y < h - line) continue;
        px.set([...colour, 255], ((by + y) * size + bx + x) * 4);
      }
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
