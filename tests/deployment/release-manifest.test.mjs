import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertReleaseIdentity } from '../../infra/linux/lib/release.mjs';

const commit = 'a'.repeat(40);
const hostname = 'crdt.example.test';
const production = { development: false, buildId: commit, siteUrl: `https://${hostname}` };

test('accepts the exact production source and HTTPS origin', () => {
  assert.doesNotThrow(() => assertReleaseIdentity(production, commit, hostname));
});

for (const [name, manifest] of [
  ['development build', { ...production, development: true }],
  ['different source commit', { ...production, buildId: 'b'.repeat(40) }],
  ['foreign origin', { ...production, siteUrl: 'https://foreign.example.test' }],
  ['HTTP origin', { ...production, siteUrl: `http://${hostname}` }],
  ['origin containing a path', { ...production, siteUrl: `https://${hostname}/document` }],
  ['missing identity', {}],
  ['missing manifest', null],
]) {
  test(`refuses ${name}`, () => {
    assert.throws(() => assertReleaseIdentity(manifest, commit, hostname));
  });
}

test('refuses abbreviated commits and malformed hostnames', () => {
  assert.throws(() => assertReleaseIdentity(production, commit.slice(0, 7), hostname));
  for (const host of ['localhost', 'example..test', '-invalid.test', 'example.test/path', 'example.test:443']) {
    assert.throws(() => assertReleaseIdentity(production, commit, host));
  }
});

test('CLI succeeds for a matching file and fails for a mismatched file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'syncwrite-release-test-'));
  try {
    const file = join(directory, 'release.json');
    const entry = fileURLToPath(new URL('../../infra/linux/verify-release.mjs', import.meta.url));
    writeFileSync(file, JSON.stringify(production));
    assert.equal(spawnSync(process.execPath, [entry, file, commit, hostname]).status, 0);
    writeFileSync(file, JSON.stringify({ ...production, buildId: 'b'.repeat(40) }));
    assert.equal(spawnSync(process.execPath, [entry, file, commit, hostname]).status, 1);
  } finally {
    assert.equal(resolve(dirname(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('syncwrite-release-test-'));
    rmSync(directory, { recursive: true, force: true });
  }
});
