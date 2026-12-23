// The licence texts of everything bundled into the package (package.json's dependencies and theirs),
// read from node_modules at build time.
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

/** Where `name` is installed, seen from `from`, as Node looks it up. */
function locate(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name);
    if (existsSync(join(at, 'package.json'))) return at;
    if (dirname(dir) === dir) throw new Error(`${name} is not installed: run npm ci`);
  }
}

/** The text of the package's licence file (and NOTICE); throws when it ships none. */
async function texts(dir, name) {
  const files = (await readdir(dir)).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort();
  if (!files.length) throw new Error(`${name} has no licence file to include`);
  const parts = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8')));
  return parts.map((t) => t.replace(/\r\n/g, '\n').trim()).join('\n\n');
}

export async function notices(root) {
  const found = new Map();
  async function walk(dir) {
    for (const name of Object.keys((await readJson(join(dir, 'package.json'))).dependencies ?? {})) {
      const at = locate(name, dir);
      const pkg = await readJson(join(at, 'package.json'));
      const key = `${name} ${pkg.version}`;
      if (found.has(key)) continue;
      found.set(key, `${key} (${pkg.license ?? 'licence below'})\n\n${await texts(at, name)}`);
      await walk(at);
    }
  }
  await walk(root);
  const head = 'Third-party software included in this extension. The extension itself is AGPL-3.0, see LICENSE.';
  const body = [...found.keys()].sort().map((k) => found.get(k));
  return `${[head, ...body].join(`\n\n${'-'.repeat(72)}\n\n`)}\n`;
}
