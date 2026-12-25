import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const jobs = Object.fromEntries([...workflow.matchAll(/^  ([a-z][a-z0-9-]*):\r?\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\r?\n|$(?![\s\S]))/gm)]
  .map(match => [match[1], match[2]]));

function condition(job) {
  const match = jobs[job]?.match(/^    if: (.+)\r?\n((?:      [^\r\n]+\r?\n)*)/m);
  assert.ok(match, `${job} must have an explicit job-level condition`);
  return match[1].trim() === '>-' ? match[2].trim().replace(/\s+/g, ' ') : match[1].trim();
}

function dependenciesOf(job) {
  return jobs[job].match(/^    needs: (.+)$/m)?.[1].replaceAll(/[\[\]]/g, '').split(',').map(name => name.trim()) ?? [];
}

function ancestorsSucceeded(job, results) {
  return dependenciesOf(job).every(name =>
    (results[name] ?? 'success') === 'success' && ancestorsSucceeded(name, results));
}

function runs(job, { ref = 'refs/heads/main', event = 'push', enabled = 'true', scope = {}, results = {}, cancelled = false } = {}) {
  const dependencies = dependenciesOf(job);
  const needs = Object.fromEntries(dependencies.map(name => [name, { result: results[name] ?? 'success' }]));
  if (needs.changes) needs.changes.outputs = { app: 'true', ai: 'true', infrastructure: 'true', delivery: 'true', app_release: 'true', ...scope };
  const expression = condition(job).replaceAll('needs.*.result', 'results');
  if (!/\b(?:always|cancelled|failure|success)\s*\(/.test(expression) && !ancestorsSucceeded(job, results)) return false;
  return runInNewContext(expression, {
    github: { ref, event_name: event }, vars: { DEPLOY_ENABLED: enabled }, needs,
    results: Object.values(needs).map(value => value.result),
    cancelled: () => cancelled, always: () => true, contains: (values, value) => values.includes(value),
  }, { timeout: 100 });
}

test('development retains validation and read-only permissions with component conditions', () => {
  assert.match(workflow, /push:\s*\r?\n\s+branches: \[main, dev\]/);
  assert.match(workflow, /^permissions:\s*\r?\n  contents: read\s*\r?\nenv:/m);
  for (const [job, scope] of Object.entries({ ai: 'ai', quality: 'app', browser: 'app', container: 'app', infrastructure: 'infrastructure', delivery: 'delivery' })) {
    assert.equal(runs(job, { ref: 'refs/heads/dev' }), true);
    assert.equal(runs(job, { scope: { [scope]: 'false' } }), false);
    assert.doesNotMatch(jobs[job], /(?:packages|id-token|attestations): write/);
  }
  assert.match(jobs.quality, /pnpm audit --audit-level low/);
  assert.match(jobs.quality, /pnpm build/);
  assert.match(jobs.quality, /tsc --noEmit/);
  assert.match(jobs.quality, /pnpm test:unit/);
  assert.match(jobs.browser, /pnpm test:e2e:pwa/);
  assert.match(jobs.secrets, /fetch-depth: 0/);
  assert.doesNotMatch(jobs.secrets, /^    if:/m);
  assert.match(jobs.delivery, /pnpm --filter tests test:delivery/);
  assert.match(jobs.container, /push: false/);
  assert.match(jobs.container, /severity: HIGH,CRITICAL/);
});

test('database jobs support the pgvector migration on production-compatible PostgreSQL', () => {
  for (const job of ['quality', 'browser', 'container']) {
    assert.match(jobs[job], /image: pgvector\/pgvector:pg17/);
    assert.match(jobs[job], /pnpm --filter server db:migrate/);
  }
});

for (const ref of ['refs/heads/dev', 'refs/heads/feature/example', 'refs/pull/123/merge']) {
  for (const event of ['push', 'pull_request', 'workflow_dispatch']) {
    test(`${event} on ${ref} cannot publish or deploy`, () => {
      assert.equal(runs('publish', { ref, event }), false);
      assert.equal(runs('deploy', { ref, event }), false);
    });
  }
}

test('main keeps its delivery switch and refuses documentation/test-only publication', () => {
  for (const event of ['push', 'workflow_dispatch']) {
    assert.equal(runs('publish', { event }), true);
    assert.equal(runs('publish', { event, scope: { app_release: 'false' } }), false);
    assert.equal(runs('deploy', { event }), true);
    assert.equal(runs('deploy', { event, enabled: 'false' }), false);
  }
  assert.equal(runs('publish', { event: 'pull_request' }), false);
});

test('app delivery tolerates unrelated skipped jobs but blocks selected failures', () => {
  assert.doesNotMatch(jobs.publish.match(/^    needs: (.+)$/m)[1], /\bai\b/);
  assert.equal(runs('publish', { results: { infrastructure: 'skipped', delivery: 'skipped', ai: 'failure' } }), true);
  for (const job of ['quality', 'browser', 'secrets', 'infrastructure', 'delivery', 'container']) {
    for (const result of ['failure', 'cancelled']) assert.equal(runs('publish', { results: { [job]: result } }), false);
  }
  for (const job of ['quality', 'browser', 'secrets', 'container']) {
    assert.equal(runs('publish', { results: { [job]: 'skipped' } }), false);
  }
});

test('Azure deployment accepts skipped optional ancestors after publication, but requires a successful image and active workflow', () => {
  const results = { infrastructure: 'skipped', delivery: 'skipped', publish: 'success' };
  assert.equal(runs('deploy', { results }), true);
  for (const publish of ['skipped', 'failure', 'cancelled']) {
    assert.equal(runs('deploy', { results: { ...results, publish } }), false);
  }
  assert.equal(runs('deploy', { results, cancelled: true }), false);
});

test('AI delivery is independent of web tests and accepts skipped delivery tooling', () => {
  assert.doesNotMatch(jobs['ai-release'].match(/^    needs: (.+)$/m)[1], /quality|browser|container/);
  assert.equal(runs('ai-release', { results: { delivery: 'skipped', browser: 'failure' } }), true);
  assert.equal(runs('ai-release', { scope: { ai: 'false' } }), false);
  for (const job of ['ai', 'secrets', 'delivery']) {
    assert.equal(runs('ai-release', { results: { [job]: 'failure' } }), false);
  }
  const ai = readFileSync(new URL('../../.github/workflows/ai-release.yml', import.meta.url), 'utf8');
  const publication = ai.slice(ai.indexOf('\n  publish:'));
  assert.match(publication, /if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request' && inputs\.publish/);
  assert.match(jobs['ai-release'], /publish: \$\{\{ needs\.changes\.outputs\.ai_release == 'true' \}\}/);
});

test('publishing keeps image verification, immutable references and provenance', () => {
  assert.match(jobs.publish, /sha256sum -c image.tar.gz.sha256/);
  assert.match(jobs.publish, /docker load --input image.tar.gz/);
  assert.match(jobs.publish, /id: push\s+run: node scripts\/publish-image.mjs/);
  assert.match(jobs.publish, /actions\/attest-build-provenance@/);
  assert.match(jobs.publish, /packages: write/);
  assert.match(jobs.changes, /fetch-depth: 0/);
  assert.match(jobs.checks, /if: always\(\)/);
  assert.match(jobs.checks, /WORKFLOW_NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(jobs.checks, /node scripts\/ci\/verify-jobs\.mjs app/);
});
