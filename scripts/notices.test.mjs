import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { notices } from './notices.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('third-party licences', () => {
  it('carry the licence text of every bundled dependency', async () => {
    const text = await notices(root);
    const { dependencies } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
    for (const [name, version] of Object.entries(dependencies)) expect(text).toContain(`${name} ${version}`);
    expect(text).toContain('Permission is hereby granted');
    expect(text).not.toContain('\r');
  });
});
