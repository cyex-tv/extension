// The files for the store submissions, into dist/: a zip per browser from a clean build, and the
// source of this commit (Firefox's reviewers ask for it). Nothing is uploaded anywhere.
//   npm run package
import { execFileSync } from 'node:child_process';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zip } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

execFileSync(process.execPath, [join(root, 'scripts', 'build.mjs'), 'chrome', 'firefox'], { cwd: root, stdio: 'inherit' });

/** Every file under `dir`, as zip entries. */
async function entries(dir, prefix = '') {
  const out = [];
  for (const e of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await entries(dir, name)));
    else out.push({ name, data: await readFile(join(dir, name)) });
  }
  return out;
}

const out = (kind) => join(dist, `cyex-tv-${version}-${kind}.zip`);
for (const target of ['chrome', 'firefox']) await writeFile(out(target), zip(await entries(join(dist, target))));

const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } });
// LF whatever the machine's git settings are.
git(['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--format=zip', `--output=${out('source')}`, 'HEAD']);
if (git(['status', '--porcelain']).trim()) {
  console.warn('\nWarning: there are uncommitted changes. The browser zips include them, the source zip does not. Commit first for a release.');
}
for (const kind of ['chrome', 'firefox', 'source']) console.log(`packaged ${out(kind)}`);
