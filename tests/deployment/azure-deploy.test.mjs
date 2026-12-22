import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { assertAzureDeployment } from '../../scripts/verify-azure-deploy.mjs';

const marker = 'syncwrite-deployed-01234567-0123-0123-0123-0123456789ab';
const response = (message, extra = {}) => ({
  value: [{ code: 'ComponentStatus/StdOut/succeeded', level: 'Info', message, ...extra }],
});

test('Azure success requires the exact guest marker and permits nonfatal retry output', () => {
  assert.doesNotThrow(() =>
    assertAzureDeployment(
      response(`Enable succeeded:\r\n[stdout]\r\n${marker}\r\n[stderr]\r\nTemporary curl retry`),
      marker,
    ),
  );
});

for (const message of ['Enable succeeded', `prefix-${marker}`, marker.slice(0, -5)]) {
  test(`Azure cannot report success with an absent, embedded or clipped marker: ${message}`, () => {
    assert.throws(
      () => assertAzureDeployment(response(message), marker),
      /No success was confirmed/,
    );
  });
}

test('an explicit platform or guest failure wins over a printed success marker', () => {
  assert.throws(() => assertAzureDeployment(response(marker, { level: 'Error' }), marker));
  assert.throws(() =>
    assertAzureDeployment(response(marker, { code: 'ProvisioningState/failed' }), marker),
  );
  assert.throws(
    () =>
      assertAzureDeployment(
        response(`${marker}\nSYNCWRITE_DEPLOY_FAILURE stage=verify-health exit=7`),
        marker,
      ),
    /verify-health \(exit 7\)/,
  );
});

test('configuration failures report only field names and retain the specific inner stage', () => {
  const message = [
    'Deployment configuration missing: DATABASE_URL, BETTER_AUTH_SECRET, email sender',
    'postgresql://operator:synthetic-secret@database.invalid/test',
    'SMTP_PASS=synthetic-mail-password',
    'SYNCWRITE_DEPLOY_FAILURE stage=migrate-database exit=1',
    'SYNCWRITE_DEPLOY_FAILURE stage=activate-image exit=1',
  ].join('\n');
  assert.throws(
    () => assertAzureDeployment(response(message), marker),
    (error) => {
      assert.match(error.message, /migrate-database/);
      assert.match(error.message, /DATABASE_URL, BETTER_AUTH_SECRET, email sender/);
      assert.doesNotMatch(error.message, /synthetic-secret|synthetic-mail-password|postgresql/);
      return true;
    },
  );
});

test('missing Azure response fields fail closed', () => {
  for (const result of [null, {}, { value: [] }, { value: [{ message: 42 }] }]) {
    assert.throws(() => assertAzureDeployment(result, marker), /No success was confirmed/);
  }
  assert.throws(() => assertAzureDeployment(response(''), ''), /No success was confirmed/);
});

test(
  'the deploy runner ships current tooling and refuses to write success for guest failure',
  {
    skip: process.platform === 'win32',
  },
  () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const directory = mkdtempSync(join(tmpdir(), 'syncwrite-azure-test-'));
    const guest = join(directory, 'guest.sh');
    const summary = join(directory, 'summary.txt');
    writeFileSync(
      join(directory, 'az'),
      `#!/usr/bin/env node
const fs = require('node:fs');
const payload = fs.readFileSync(process.argv[process.argv.indexOf('--scripts') + 1].slice(1), 'utf8');
fs.writeFileSync(process.env.TEST_GUEST, payload);
const marker = payload.match(/^marker=(.+)$/m)[1];
const message = process.env.TEST_FAILURE === 'true'
  ? 'Deployment configuration missing: DATABASE_URL\\nSYNCWRITE_DEPLOY_FAILURE stage=migrate-database exit=1'
  : '[stdout]\\n' + marker + '\\n[stderr]';
console.log(JSON.stringify({ value: [{ message, level: 'Info' }] }));
`,
      { mode: 0o755 },
    );
    const env = {
      ...process.env,
      PATH: directory + ':' + process.env.PATH,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_REPOSITORY: 'example/syncwrite',
      GITHUB_SHA: 'a'.repeat(40),
      IMAGE_REFERENCE: 'ghcr.io/example/syncwrite@sha256:' + 'b'.repeat(64),
      AZURE_RESOURCE_GROUP: 'test-group',
      AZURE_VM_NAME: 'test-vm',
      GITHUB_STEP_SUMMARY: summary,
      TEST_GUEST: guest,
    };
    try {
      const run = (overrides = {}) =>
        spawnSync('bash', ['scripts/azure-deploy.sh'], {
          cwd: root,
          env: { ...env, ...overrides },
          encoding: 'utf8',
          timeout: 15_000,
        });
      const success = run();
      assert.equal(success.status, 0, success.stderr);
      assert.match(readFileSync(summary, 'utf8'), /Deployed image/);
      const payload = readFileSync(guest, 'utf8');
      assert.match(payload, /^#!\/bin\/sh\nexec \/bin\/bash <<'SYNCWRITE_GUEST_SCRIPT'/);
      assert.equal(spawnSync('sh', ['-n', guest]).status, 0);
      const archive = join(directory, 'tools.tar.gz');
      writeFileSync(archive, Buffer.from(payload.match(/^tools_archive=(.+)$/m)[1], 'base64'));
      const files = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' })
        .stdout.trim()
        .split('\n');
      assert.ok(files.includes('migrate-container.sh'));
      assert.ok(files.includes('lib/container.sh'));
      assert.ok(!files.includes('server.env'));
      assert.equal(
        spawnSync('tar', ['-xOzf', archive, 'deploy-image.sh'], { encoding: 'utf8' }).stdout,
        readFileSync(new URL('../../infra/linux/deploy-image.sh', import.meta.url), 'utf8'),
      );
      writeFileSync(summary, '');
      const failed = run({ TEST_FAILURE: 'true' });
      assert.notEqual(failed.status, 0);
      assert.match(failed.stderr, /migrate-database.*DATABASE_URL/);
      assert.equal(readFileSync(summary, 'utf8'), '');
      assert.notEqual(run({ GITHUB_REF: 'refs/heads/dev' }).status, 0);
    } finally {
      assert.equal(resolve(dirname(directory)), resolve(tmpdir()));
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
