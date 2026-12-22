import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the actual image preflight program without requiring a running Docker daemon.
const source = readFileSync(
  new URL('../../infra/linux/migrate-container.sh', import.meta.url),
  'utf8',
);
const program = source.match(/--input-type=module -e '\r?\n([\s\S]*?)\r?\n'/)?.[1];
assert.ok(program, 'The deployment image must validate its server environment before migration');
const origin = 'https://deployment.example.invalid';
const valid = {
  DATABASE_URL: 'postgresql://synthetic:synthetic@db.example.invalid/test',
  DATABASE_DIRECT_URL: 'postgresql://synthetic:synthetic@db.example.invalid/test',
  BETTER_AUTH_SECRET: 'synthetic-deployment-secret-at-least-32-characters',
  GOOGLE_CLIENT_ID: 'synthetic-google-client',
  GOOGLE_CLIENT_SECRET: 'synthetic-google-secret',
  BETTER_AUTH_URL: origin,
  EXPECTED_AUTH_ORIGIN: origin,
  CRDT_ALLOWED_ORIGINS: origin,
  SMTP_USER: 'sender@example.invalid',
  SMTP_PASS: 'synthetic-app-password',
};
function validate(overrides = {}) {
  let status = 0;
  const messages = [];
  const exited = Symbol('preflight-exited');
  try {
    runInNewContext(program, {
      process: {
        env: { ...valid, ...overrides },
        exit(code) {
          status = code;
          throw exited;
        },
      },
      console: {
        error(message) {
          messages.push(message);
        },
      },
    });
  } catch (error) {
    if (error !== exited) throw error;
  }
  return { status, message: messages.join('\n') };
}

test('production auth preflight accepts a complete environment for the deployed origin', () => {
  assert.deepEqual(validate(), { status: 0, message: '' });
});
test('production auth preflight rejects local origins and a missing production allowed origin', () => {
  const result = validate({
    BETTER_AUTH_URL: 'http://127.0.0.1:5173',
    CRDT_ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
  });
  assert.equal(result.status, 1);
  assert.match(result.message, /BETTER_AUTH_URL/);
  assert.match(result.message, /CRDT_ALLOWED_ORIGINS/);
});
test('production auth preflight rejects a nonempty but short auth secret', () => {
  const result = validate({ BETTER_AUTH_SECRET: 'too-short' });
  assert.equal(result.status, 1);
  assert.match(result.message, /at least 32/);
  assert.ok(!result.message.includes('too-short'));
});
test('production auth preflight reports missing provider keys without disclosing configured secrets', () => {
  const result = validate({ GOOGLE_CLIENT_ID: '', DATABASE_DIRECT_URL: '', SMTP_PASS: '' });
  assert.equal(result.status, 1);
  assert.match(result.message, /GOOGLE_CLIENT_ID/);
  assert.match(result.message, /DATABASE_DIRECT_URL/);
  assert.match(result.message, /email sender/);
  for (const key of ['BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_SECRET', 'DATABASE_URL'])
    assert.ok(!result.message.includes(valid[key]));
});
