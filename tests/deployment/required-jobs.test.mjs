import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { jobFailures, requiredAiJobs, requiredAppJobs } from '../../scripts/ci/job-policy.mjs';
import { affectedScopes } from '../../scripts/ci/scopes.mjs';

const scopesFor = paths => Object.fromEntries(Object.entries(affectedScopes(paths)).map(([key, value]) => [key, String(value)]));
const appContext = paths => ({ scopes: scopesFor(paths), mainDelivery: true, azureEnabled: true });
const successes = names => Object.fromEntries(names.map(name => [name, { result: 'success' }]));

test('documentation allows unrelated skipped jobs and requires the scope detector and secret scan', () => {
  const required = requiredAppJobs(appContext(['README.md']));
  assert.deepEqual(required, ['changes', 'secrets']);
  assert.deepEqual(jobFailures({ ...successes(required), publish: { result: 'skipped' }, deploy: { result: 'skipped' } }, required), []);
});

test('app changes on main require successful publication and enabled Azure deployment', () => {
  const required = requiredAppJobs(appContext(['client/src/app/App.tsx']));
  assert.deepEqual(required, ['changes', 'secrets', 'quality', 'browser', 'container', 'publish', 'deploy']);
  for (const name of required) {
    for (const result of ['skipped', 'failure', 'cancelled']) {
      assert.equal(jobFailures({ ...successes(required), [name]: { result } }, required).length, 1, `${name}: ${result}`);
    }
    const missing = successes(required);
    delete missing[name];
    assert.equal(jobFailures(missing, required).length, 1, `missing ${name}`);
  }
});

test('pull requests and disabled deployments retain their deliberate publication rules', () => {
  const context = appContext(['server/src/index.ts']);
  const pullRequest = requiredAppJobs({ ...context, mainDelivery: false });
  assert.ok(!pullRequest.includes('publish') && !pullRequest.includes('deploy'));
  const disabled = requiredAppJobs({ ...context, azureEnabled: false });
  assert.ok(disabled.includes('publish') && !disabled.includes('deploy'));
  assert.deepEqual(jobFailures({ ...successes(disabled), deploy: { result: 'skipped' } }, disabled), []);
});

test('test-only changes validate the app without requiring image publication', () => {
  const required = requiredAppJobs(appContext(['tests/e2e/workspace.spec.ts']));
  assert.ok(required.includes('quality') && required.includes('browser'));
  assert.ok(!required.includes('publish') && !required.includes('deploy'));
});

test('AI changes require the aggregate workflow so a skipped nested delivery cannot disappear', () => {
  const required = requiredAppJobs(appContext(['ai/src/syncwrite_ai/main.py']));
  assert.deepEqual(required, ['changes', 'secrets', 'ai', 'ai-release']);
  assert.equal(jobFailures({ ...successes(required), 'ai-release': { result: 'skipped' } }, required).length, 1);
  const delivery = requiredAiJobs({ mainDelivery: true, publish: true, renderConfigured: true });
  assert.deepEqual(delivery, ['container', 'publish', 'deploy']);
  for (const name of delivery)
    assert.equal(jobFailures({ ...successes(delivery), [name]: { result: 'skipped' } }, delivery).length, 1);
});

test('AI checks permit intentionally skipped publication on PRs and test-only changes', () => {
  for (const context of [
    { mainDelivery: false, publish: true, renderConfigured: true },
    { mainDelivery: true, publish: false, renderConfigured: true },
  ]) assert.deepEqual(requiredAiJobs(context), ['container']);
  assert.deepEqual(requiredAiJobs({ mainDelivery: true, publish: true, renderConfigured: false }), ['container', 'publish']);
});

test('missing scope outputs and failed unexpected jobs cannot produce green checks', () => {
  assert.throws(() => requiredAppJobs({ ...appContext([]), scopes: {} }), /Invalid app scope/);
  assert.deepEqual(jobFailures({ unrelated: { result: 'failure' } }, []), ['unrelated: failure']);
});

test('the real CLI fails when publish or deploy was silently skipped', () => {
  const context = appContext(['client/src/app/App.tsx']);
  const required = requiredAppJobs(context);
  const script = fileURLToPath(new URL('../../scripts/ci/verify-jobs.mjs', import.meta.url));
  for (const skipped of ['publish', 'deploy']) {
    const needs = { ...successes(required), changes: { result: 'success', outputs: context.scopes }, [skipped]: { result: 'skipped' } };
    const result = spawnSync(process.execPath, [script, 'app'], {
      encoding: 'utf8',
      env: { ...process.env, WORKFLOW_NEEDS: JSON.stringify(needs), GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push', DEPLOY_ENABLED: 'true', GITHUB_STEP_SUMMARY: '' },
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`${skipped}: required success, received skipped`));
  }
});
