import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { publishImage } from '../../scripts/publish-image.mjs';

const image = 'ghcr.io/example/syncwrite';
const commit = 'a'.repeat(40);
const imageId = 'sha256:' + 'b'.repeat(64);
const digest = 'sha256:' + 'c'.repeat(64);
const reference = `${image}@${digest}`;

test('publishes the verified AI image to its separate repository', async (t) => {
  const f = fixture(t, { references: [`${image}-ai@${digest}`] });
  assert.deepEqual(await f.publish({ IMAGE_COMPONENT: 'ai' }), { image: `${image}-ai`, digest });
  assert.deepEqual(f.calls[0], ['image', 'inspect', 'syncwrite-ai:ci']);
  assert.deepEqual(f.calls.find(call => call[0] === 'tag'), [
    'tag', 'syncwrite-ai:ci', `${image}-ai:sha-${commit}`,
  ]);
});

function fixture(
  t,
  {
    pushErrors = [],
    pullErrors = [],
    revision = commit,
    roundtripId = imageId,
    references = [reference],
  } = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'syncwrite-publish-'));
  t.after(() => {
    assert.equal(resolve(dirname(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('syncwrite-publish-'));
    rmSync(directory, { recursive: true, force: true });
  });
  const env = {
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: commit,
    GITHUB_REPOSITORY: 'Example/SyncWrite',
    GITHUB_OUTPUT: join(directory, 'output'),
    GITHUB_STEP_SUMMARY: join(directory, 'summary'),
  };
  writeFileSync(env.GITHUB_OUTPUT, '');
  writeFileSync(env.GITHUB_STEP_SUMMARY, '');
  const calls = [],
    sleeps = [],
    logs = [];
  const state = { pushes: 0, pulls: 0 };
  const contents = (file) => readFileSync(env[file], 'utf8');
  const docker = async (args) => {
    calls.push(args);
    if (args[0] === 'image' && args[1] === 'inspect') {
      return {
        stdout: JSON.stringify([
          {
            Id: args[2] === reference ? roundtripId : imageId,
            Os: 'linux',
            Architecture: 'amd64',
            Config: { Labels: { 'org.opencontainers.image.revision': revision } },
            RepoDigests: references,
          },
        ]),
      };
    }
    if (args[0] === 'tag') return { stdout: '' };
    if (!['push', 'pull'].includes(args[0])) throw new Error('Unexpected Docker operation');
    assert.equal(contents('GITHUB_OUTPUT'), '', 'No output may be emitted before verification');
    assert.equal(contents('GITHUB_STEP_SUMMARY'), '');
    const errors = args[0] === 'push' ? pushErrors : pullErrors;
    const attempt = args[0] === 'push' ? state.pushes++ : state.pulls++;
    if (errors[attempt])
      throw Object.assign(new Error('Registry request failed'), {
        code: 1,
        stdout: 'Layer upload progress',
        stderr: errors[attempt],
      });
    return { stdout: `${args[0]} succeeded` };
  };
  return {
    env,
    calls,
    sleeps,
    logs,
    state,
    contents,
    publish: (overrides = {}) =>
      publishImage(
        { ...env, ...overrides },
        {
          docker,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
          log: (message) => logs.push(message),
        },
      ),
  };
}

for (const error of [
  'unknown blob',
  'unknown: blob unknown to registry',
  'blob upload unknown',
  'BLOB_UNKNOWN',
]) {
  test(`retries ${error} and verifies the exact tested image before emitting outputs`, async (t) => {
    const f = fixture(t, { pushErrors: [error] });
    assert.deepEqual(await f.publish(), { image, digest });
    assert.deepEqual(f.sleeps, [5000]);
    assert.equal(f.state.pushes, 2);
    assert.equal(f.state.pulls, 1);
    assert.deepEqual(
      f.calls.filter((call) => call[0] === 'push'),
      [
        ['push', `${image}:sha-${commit}`],
        ['push', `${image}:sha-${commit}`],
      ],
    );
    assert.deepEqual(
      f.calls.find((call) => call[0] === 'pull'),
      ['pull', reference],
    );
    assert.equal(f.contents('GITHUB_OUTPUT'), `image=${image}\ndigest=${digest}\n`);
    assert.match(f.contents('GITHUB_STEP_SUMMARY'), /Published and verified tested image/);
  });
}

test('limits registry retries and never emits a deployment digest when all attempts fail', async (t) => {
  const f = fixture(t, { pushErrors: Array(4).fill('unknown blob') });
  await assert.rejects(f.publish(), /Registry request failed/);
  assert.equal(f.state.pushes, 4);
  assert.equal(f.state.pulls, 0);
  assert.deepEqual(f.sleeps, [5000, 10000, 15000]);
  assert.equal(f.contents('GITHUB_OUTPUT'), '');
  assert.equal(f.contents('GITHUB_STEP_SUMMARY'), '');
});

test('permission failures fail immediately instead of being retried', async (t) => {
  const f = fixture(t, { pushErrors: ['denied: permission_denied: write_package'] });
  await assert.rejects(f.publish());
  assert.equal(f.state.pushes, 1);
  assert.deepEqual(f.sleeps, []);
  assert.equal(f.contents('GITHUB_OUTPUT'), '');
});

test('retries transient blob availability when pulling the immutable published digest', async (t) => {
  const f = fixture(t, { pullErrors: ['unknown blob'] });
  await f.publish();
  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.pulls, 2);
  assert.deepEqual(f.sleeps, [5000]);
});

test('a round-trip image mismatch cannot reach attestation or deployment', async (t) => {
  const f = fixture(t, { roundtripId: 'sha256:' + 'd'.repeat(64) });
  await assert.rejects(f.publish(), /does not match the tested image ID/);
  assert.equal(f.contents('GITHUB_OUTPUT'), '');
  assert.equal(f.contents('GITHUB_STEP_SUMMARY'), '');
});

test('refuses an image from another source commit before tagging or pushing', async (t) => {
  const f = fixture(t, { revision: 'd'.repeat(40) });
  await assert.rejects(f.publish(), /revision does not match/);
  assert.equal(f.calls.length, 1);
});

for (const references of [
  [],
  [`${image}@invalid`],
  [reference, `${image}@sha256:${'d'.repeat(64)}`],
  [`ghcr.io/foreign/project@${digest}`],
]) {
  test('refuses missing, malformed, ambiguous or foreign registry digests', async (t) => {
    const f = fixture(t, { references });
    await assert.rejects(f.publish(), /unambiguous registry digest/);
    assert.equal(f.state.pulls, 0);
    assert.equal(f.contents('GITHUB_OUTPUT'), '');
  });
}

test('refuses publishing from dev before any Docker operation', async (t) => {
  const f = fixture(t);
  await assert.rejects(f.publish({ GITHUB_REF: 'refs/heads/dev' }), /Only main/);
  assert.equal(f.calls.length, 0);
});
