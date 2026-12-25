import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deployAi } from '../../scripts/deploy-ai-render.mjs';

const digest = `sha256:${'b'.repeat(64)}`;
const reference = `ghcr.io/example/syncwrite-ai@${digest}`;
const env = {
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_SHA: 'a'.repeat(40),
  GITHUB_REPOSITORY: 'Example/SyncWrite',
  GITHUB_STEP_SUMMARY: 'unused-test-summary',
  IMAGE_REFERENCE: reference,
  RENDER_AI_SERVICE_ID: 'srv-test',
  RENDER_AI_API_KEY: 'synthetic-private-key',
};
const service = { id: 'srv-test', type: 'web_service', serviceDetails: { plan: 'free' } };
const deployment = status => ({ id: 'dep-test', status, image: { ref: reference } });
const json = value => new Response(JSON.stringify(value), {
  headers: { 'Content-Type': 'application/json' },
});

function fixture(responses) {
  const calls = [], summaries = [], sleeps = [];
  let clock = 0;
  const dependencies = {
    request: async (url, options) => {
      calls.push({ url, ...options });
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      if (!responses.length) throw new Error('Unexpected provider request');
      const result = responses.shift();
      if (result instanceof Error) throw result;
      return result instanceof Response ? result : json(result);
    },
    sleep: async ms => { sleeps.push(ms); clock += ms; },
    now: () => clock,
    writeSummary: async (...args) => { summaries.push(args); },
  };
  return {
    calls, summaries, sleeps, dependencies,
    posts: () => calls.filter(call => call.method === 'POST'),
    run: overrides => deployAi({ ...env, ...overrides }, dependencies),
  };
}

test('deploys the tested digest once and waits for that deployment to become live', async () => {
  const f = fixture([service, deployment('queued'), deployment('update_in_progress'), deployment('live')]);
  assert.deepEqual(await f.run(), {
    deployId: 'dep-test', serviceId: 'srv-test', reference,
  });
  assert.deepEqual(f.calls.map(call => [call.method, call.url]), [
    ['GET', 'https://api.render.com/v1/services/srv-test'],
    ['POST', 'https://api.render.com/v1/services/srv-test/deploys'],
    ['GET', 'https://api.render.com/v1/services/srv-test/deploys/dep-test'],
    ['GET', 'https://api.render.com/v1/services/srv-test/deploys/dep-test'],
  ]);
  assert.deepEqual(JSON.parse(f.posts()[0].body), { imageUrl: reference, clearCache: 'do_not_clear' });
  assert.equal(f.calls[0].headers.Authorization, `Bearer ${env.RENDER_AI_API_KEY}`);
  assert.equal(f.summaries.length, 1);
  assert.match(f.summaries[0][1], /is live/);
  assert.ok(f.summaries[0][1].includes(reference));
  assert.ok(!JSON.stringify(f.summaries).includes(env.RENDER_AI_API_KEY));
});

for (const [name, overrides] of [
  ['dev branch', { GITHUB_REF: 'refs/heads/dev' }],
  ['PR event', { GITHUB_EVENT_NAME: 'pull_request' }],
  ['foreign image', { IMAGE_REFERENCE: `ghcr.io/other/service-ai@${digest}` }],
  ['mutable tag', { IMAGE_REFERENCE: 'ghcr.io/example/syncwrite-ai:latest' }],
  ['malformed service ID', { RENDER_AI_SERVICE_ID: 'srv-test/elsewhere' }],
  ['missing secret', { RENDER_AI_API_KEY: '' }],
  ['invalid source SHA', { GITHUB_SHA: 'short' }],
]) {
  test(`refuses ${name} before making a provider request`, async () => {
    const f = fixture([]);
    await assert.rejects(f.run(overrides));
    assert.equal(f.calls.length, 0);
  });
}

for (const replacement of [
  null,
  { ...service, serviceDetails: { plan: 'starter' } },
  { ...service, serviceDetails: {} },
  { ...service, type: 'background_worker' },
  { ...service, id: 'srv-different' },
]) {
  test('requires the configured Free web service without changing its plan', async () => {
    const f = fixture([replacement]);
    await assert.rejects(f.run(), /existing Free web service/);
    assert.equal(f.posts().length, 0);
    assert.equal(f.summaries.length, 0);
  });
}

for (const status of ['build_failed', 'pre_deploy_failed', 'update_failed', 'canceled', 'deactivated']) {
  test(`fails on ${status} without reporting success or submitting another deploy`, async () => {
    const f = fixture([service, deployment('queued'), deployment(status)]);
    await assert.rejects(f.run(), new RegExp(status));
    assert.equal(f.posts().length, 1);
    assert.equal(f.summaries.length, 0);
  });
}

test('does not accept a live deployment of a different image digest', async () => {
  const f = fixture([service, { ...deployment('live'), image: { ref: 'other' } }]);
  await assert.rejects(f.run(), /expected image digest/);
  assert.equal(f.summaries.length, 0);
});

test('bounds polling and never retries the deploy POST after timeout', async () => {
  const f = fixture([service, deployment('queued')]);
  let clock = 0;
  f.dependencies.now = () => clock;
  f.dependencies.sleep = async () => { clock = 8 * 60_000; };
  await assert.rejects(f.run(), /timed out/);
  assert.equal(f.posts().length, 1);
  assert.equal(f.summaries.length, 0);
});

for (const error of [
  new Error('private upstream body and synthetic-private-key'),
  new Response('private upstream body and synthetic-private-key', { status: 503 }),
]) {
  test('an ambiguous or rejected deploy request is never retried or logged raw', async () => {
    const f = fixture([service, error]);
    await assert.rejects(f.run(), cause => {
      assert.doesNotMatch(cause.message, /synthetic-private-key|private upstream/);
      return true;
    });
    assert.equal(f.posts().length, 1);
    assert.equal(f.summaries.length, 0);
  });
}

test('retries transient reads and respects a short Retry-After without repeating POST', async () => {
  const f = fixture([
    new Response('private body', { status: 429, headers: { 'Retry-After': '2' } }),
    service,
    deployment('queued'),
    new Response('private body', { status: 503 }),
    deployment('live'),
  ]);
  await f.run();
  assert.deepEqual(f.sleeps, [2000, 10_000, 1000]);
  assert.equal(f.posts().length, 1);
});

test('an invalid credential fails immediately without logging the response body', async () => {
  const f = fixture([new Response('private token', { status: 401 })]);
  await assert.rejects(f.run(), /HTTP 401/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.summaries.length, 0);
});

test('a missing deployment ID cannot be used to construct another request', async () => {
  const f = fixture([service, { status: 'queued' }]);
  await assert.rejects(f.run(), /valid deployment ID/);
  assert.equal(f.calls.length, 2);
});

test('sets only the dedicated embedding token before deploying and keeps it out of summaries', async () => {
  const token = 'synthetic-service-token-for-tests-only';
  const f = fixture([service, { key: 'SEARCH_EMBEDDING_SERVICE_TOKEN', value: token }, deployment('live')]);
  await f.run({ SEARCH_EMBEDDING_SERVICE_TOKEN: token });
  assert.equal(f.calls[1].method, 'PUT');
  assert.equal(f.calls[1].url, 'https://api.render.com/v1/services/srv-test/env-vars/SEARCH_EMBEDDING_SERVICE_TOKEN');
  assert.deepEqual(JSON.parse(f.calls[1].body), { value: token });
  assert.equal(f.calls[2].method, 'POST');
  assert.ok(!JSON.stringify(f.summaries).includes(token));
});

test('does not deploy or retry when the credential update fails', async () => {
  const f = fixture([service, new Response('private token', { status: 503 })]);
  await assert.rejects(f.run({ SEARCH_EMBEDDING_SERVICE_TOKEN: 'synthetic-service-token-for-tests-only' }), /HTTP 503/);
  assert.equal(f.calls.length, 2);
  assert.equal(f.posts().length, 0);
});
