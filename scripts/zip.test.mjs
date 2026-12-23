import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { zip } from './zip.mjs';

/** Reads a zip back through its central directory, as an unzip tool does. */
function unzip(buf) {
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const packed = buf.readUInt32LE(at + 20);
    const length = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + length);
    expect(buf.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    out.push([name, inflateRawSync(buf.subarray(start, start + packed)).toString('utf8')]);
    at += 46 + length;
  }
  return out;
}

const file = (name, text) => ({ name, data: Buffer.from(text) });

describe('the package zip', () => {
  const files = [file('manifest.json', '{}'), file('icons/16.png', 'png'.repeat(500)), file('empty.txt', '')];

  it('holds every file, sorted by name', () => {
    expect(unzip(zip(files))).toEqual([['empty.txt', ''], ['icons/16.png', 'png'.repeat(500)], ['manifest.json', '{}']]);
  });

  it('gives the same bytes whatever order the files are read in', () => {
    expect(zip([...files].reverse()).equals(zip(files))).toBe(true);
  });
});
