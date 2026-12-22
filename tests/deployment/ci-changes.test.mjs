import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { affectedScopes } from '../../scripts/ci/scopes.mjs';
import { changedPaths } from '../../scripts/ci/detect-changes.mjs';

const selected = paths => Object.entries(affectedScopes(paths)).filter(([, value]) => value).map(([name]) => name).sort();

for (const path of ['README.md', 'ai/README.md', 'ai/ARCHITECTURE.md', 'docs/chatbot-deployment.md', '.github/ISSUE_TEMPLATE/bug_report.yml']) {
  test(`${path} does not start component tests or deployment`, () => assert.deepEqual(selected([path]), []));
}
for (const path of ['client/src/app/App.tsx', 'server/src/index.ts', 'shared/access.ts']) {
  test(`${path} checks/releases only the shared web/backend image`, () => {
    assert.deepEqual(selected([path]), ['app', 'app_release']);
  });
}
test('Python runtime changes check/release only AI; Python tests do not publish', () => {
  assert.deepEqual(selected(['ai/src/syncwrite_ai/core/config.py']), ['ai', 'ai_release']);
  assert.deepEqual(selected(['ai/tests/test_config.py']), ['ai']);
});
test('runtime Markdown assets are included even though contributor docs are skipped', () => {
  assert.deepEqual(selected(['ai/src/syncwrite_ai/prompts/policy.md']), ['ai', 'ai_release']);
  assert.deepEqual(selected(['client/public/help.md']), ['app', 'app_release']);
});
test('test-only changes validate without releasing runtime images', () => {
  assert.deepEqual(selected(['tests/e2e/collaborative.spec.ts']), ['app']);
  assert.deepEqual(selected(['tests/deployment/render-ai.test.mjs']), ['delivery']);
});
test('infrastructure and Render adapters select their own checks', () => {
  assert.deepEqual(selected(['infra/nginx/syncwrite.conf']), ['delivery', 'infrastructure']);
  assert.deepEqual(selected(['scripts/render/client.mjs']), ['ai', 'ai_release', 'delivery']);
});
test('Node dependency changes do not rebuild the Python image', () => {
  assert.deepEqual(selected(['pnpm-lock.yaml']), ['app', 'app_release', 'delivery']);
});
test('shared CI, unclassified inputs and manual runs validate every component', () => {
  const all = ['ai', 'ai_release', 'app', 'app_release', 'delivery', 'infrastructure'];
  for (const path of ['.github/workflows/ci.yml', 'scripts/ci/scopes.mjs', '.gitattributes', 'new-build-input/config.json']) {
    assert.deepEqual(selected([path]), all);
  }
  assert.ok(Object.values(affectedScopes([], true)).every(Boolean));
});
test('mixed changes retain every affected component', () => {
  assert.deepEqual(selected(['README.md', 'client/src/app/App.tsx', 'ai/src/syncwrite_ai/main.py']),
    ['ai', 'ai_release', 'app', 'app_release']);
});
test('manual runs and new branches use full validation instead of guessing a baseline', () => {
  const unexpectedGit = () => assert.fail('No diff is needed');
  assert.equal(changedPaths('workflow_dispatch', {}, '', unexpectedGit), null);
  assert.equal(changedPaths('push', { before: '0'.repeat(40) }, 'a'.repeat(40), unexpectedGit), null);
});
test('unavailable force-push history selects full validation', () => {
  const unavailableGit = () => { throw new Error('Unknown revision'); };
  assert.equal(changedPaths('push', { before: 'a'.repeat(40) }, 'b'.repeat(40), unavailableGit), null);
  assert.equal(changedPaths('pull_request', { pull_request: { base: { sha: 'a'.repeat(40) }, head: { sha: 'b'.repeat(40) } } }, '', unavailableGit), null);
});
test('push ranges cover multiple commits, deletions and both sides of a rename', () => {
  const root = mkdtempSync(join(tmpdir(), 'syncwrite-ci-diff-'));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const save = (path, text) => writeFileSync(join(root, path), text);
  const commit = () => {
    git(['add', '-A']);
    git(['-c', 'user.name=CI Fixture', '-c', 'user.email=ci@example.invalid', 'commit', '-qm', 'fixture']);
    return git(['rev-parse', 'HEAD']).trim();
  };
  try {
    git(['init', '-q']);
    save('old.py', 'runtime');
    save('deleted.txt', 'remove');
    const before = commit();
    git(['mv', 'old.py', 'README.md']);
    git(['rm', 'deleted.txt']);
    commit();
    save('new.py', 'changed in a second commit');
    const head = commit();
    assert.deepEqual(changedPaths('push', { before }, head, git).sort(), ['README.md', 'deleted.txt', 'new.py', 'old.py']);
    assert.deepEqual(changedPaths('pull_request', { pull_request: { base: { sha: before }, head: { sha: head } } }, '', git).sort(),
      ['README.md', 'deleted.txt', 'new.py', 'old.py']);
    save('README.md', 'documentation update');
    const docs = commit();
    save('event.json', JSON.stringify({ before: head }));
    execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/ci/detect-changes.mjs', import.meta.url))], {
      cwd: root,
      env: { ...process.env, GITHUB_EVENT_NAME: 'push', GITHUB_SHA: docs,
        GITHUB_EVENT_PATH: join(root, 'event.json'), GITHUB_OUTPUT: join(root, 'outputs'),
        GITHUB_STEP_SUMMARY: join(root, 'summary') },
    });
    const outputs = readFileSync(join(root, 'outputs'), 'utf8').trim().split('\n');
    assert.equal(outputs.length, 6);
    assert.ok(outputs.every(output => output.endsWith('=false')));
    assert.match(readFileSync(join(root, 'summary'), 'utf8'), /Changed files: 1/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
