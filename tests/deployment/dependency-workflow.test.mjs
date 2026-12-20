import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = (path) => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));

test('the build notices are reproducible and include the installed HTTP and query clients', () => {
  const generate = () => {
    execFileSync(process.execPath, ['scripts/third-party-notices.mjs'], {
      cwd: root,
      env: { ...process.env, npm_execpath: '' },
    });
    return readFileSync(new URL('../../client/public/third-party-notices.txt', import.meta.url), 'utf8');
  };
  const notices = generate();
  assert.equal(generate(), notices);
  for (const name of ['ky', '@tanstack/react-query']) {
    const dependency = json('client/node_modules/' + name + '/package.json');
    assert.ok(notices.includes('## ' + name + ' (' + dependency.version + ')'));
  }
});

test('Vite overrides resolve through the direct version and CI keeps frozen installation', () => {
  const manifest = json('package.json');
  assert.equal(manifest.pnpm.overrides.vite, '$vite');
  assert.equal(manifest.devDependencies.vite, json('client/package.json').devDependencies.vite);
  const setup = readFileSync(new URL('../../.github/actions/setup-workspace/action.yml', import.meta.url), 'utf8');
  assert.match(setup, /pnpm deps:check/);
  assert.match(setup, /pnpm install --frozen-lockfile/);
});
