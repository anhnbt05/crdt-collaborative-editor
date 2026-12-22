import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const jobs = Object.fromEntries([...workflow.matchAll(/^  ([a-z][a-z0-9-]*):\r?\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\r?\n|$(?![\s\S]))/gm)]
  .map((match) => [match[1], match[2]]));

function condition(job) {
  const expression = jobs[job]?.match(/^    if: (.+)$/m)?.[1].trim();
  assert.ok(expression, `${job} must have an explicit job-level condition`);
  return expression;
}

function runs(job, ref, event, enabled) {
  // These delivery gates deliberately use simple comparison/boolean expressions.
  return runInNewContext(condition(job), { github: { ref, event_name: event }, vars: { DEPLOY_ENABLED: enabled } }, { timeout: 100 });
}

test('dev pushes trigger the full validation workflow with read-only default permissions', () => {
  assert.match(workflow, /push:\s*\r?\n\s+branches: \[main, dev\]/);
  assert.match(workflow, /^permissions:\s*\r?\n  contents: read\s*\r?\nenv:/m);
  for (const job of ['quality', 'browser', 'secrets', 'infrastructure', 'container']) {
    assert.ok(jobs[job], `${job} must remain enabled for development validation`);
    assert.doesNotMatch(jobs[job], /^    if:/m, `${job} must not silently skip dev`);
    assert.doesNotMatch(jobs[job], /(?:packages|id-token|attestations): write/);
  }
  assert.match(jobs.quality, /pnpm audit --audit-level low/);
  assert.match(jobs.quality, /pnpm build/);
  assert.match(jobs.quality, /tsc --noEmit/);
  assert.match(jobs.quality, /pnpm test:unit/);
  assert.match(jobs.browser, /pnpm test:e2e:pwa/);
  assert.match(jobs.secrets, /fetch-depth: 0/);
  assert.match(jobs.secrets, /gitleaks\/gitleaks-action@/);
  assert.match(jobs.container, /push: false/);
  assert.match(jobs.container, /severity: HIGH,CRITICAL/);
  assert.match(jobs.container, /exit-code: '1'/);
});

for (const ref of ['refs/heads/dev', 'refs/heads/feature/example', 'refs/pull/123/merge']) {
  for (const event of ['push', 'pull_request', 'workflow_dispatch']) {
    test(`${event} on ${ref} cannot publish or deploy even when deployment is enabled`, () => {
      assert.equal(runs('publish', ref, event, 'true'), false);
      assert.equal(runs('deploy', ref, event, 'true'), false);
    });
  }
}

test('main retains its delivery policy while PRs and a disabled activation switch cannot deploy', () => {
  for (const event of ['push', 'workflow_dispatch']) {
    assert.equal(runs('publish', 'refs/heads/main', event, 'true'), true);
    assert.equal(runs('deploy', 'refs/heads/main', event, 'true'), true);
    assert.equal(runs('deploy', 'refs/heads/main', event, 'false'), false);
  }
  assert.equal(runs('publish', 'refs/heads/main', 'pull_request', 'true'), false);
  assert.equal(runs('deploy', 'refs/heads/main', 'pull_request', 'true'), false);
  const publication = workflow.indexOf('  publish:');
  const beforePublication = workflow.slice(0, publication);
  for (const step of beforePublication.split(/(?=^      - )/m).filter((step) => /docker save|name: tested-container/.test(step))) {
    assert.match(step, /if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
  }
});

test('publishing verifies the transferred image, runs the registry publisher and keeps provenance', () => {
  assert.match(jobs.publish, /actions\/checkout@/);
  assert.ok(jobs.publish.indexOf('actions/checkout@') < jobs.publish.indexOf('actions/download-artifact@'));
  assert.match(jobs.publish, /sha256sum -c image.tar.gz.sha256/);
  assert.match(jobs.publish, /docker load --input image.tar.gz/);
  assert.match(jobs.publish, /id: push\s+run: node scripts\/publish-image.mjs/);
  assert.match(jobs.publish, /actions\/attest-build-provenance@/);
  assert.match(jobs.publish, /packages: write/);
});
