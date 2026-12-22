import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const stateFile = resolve(root, 'node_modules/.cache/syncwrite/dev.json');
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
async function port() {
  const socket = createServer();
  await new Promise((done) => socket.listen(0, '127.0.0.1', done));
  const value = socket.address().port;
  await new Promise((done) => socket.close(done));
  return value;
}
function run(command, env, args) {
  const child = args
    ? spawn(process.execPath, args, { cwd: resolve(root, 'server'), env, windowsHide: true })
    : spawn(command, { cwd: root, env, shell: true, windowsHide: true });
  let output = '';
  child.stdout.on('data', (data) => {
    output += data;
  });
  child.stderr.on('data', (data) => {
    output += data;
  });
  const exited = once(child, 'exit').then(([code]) => code);
  return { child, exited, output: () => output };
}
async function until(predicate, message, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await pause(100);
  }
  throw new Error(message);
}
async function available(portNumber) {
  try {
    const response = await fetch(`http://127.0.0.1:${portNumber}/api/auth/session`, {
      signal: AbortSignal.timeout(500),
    });
    return response.status === 200;
  } catch {
    return false;
  }
}

test(
  'pnpm dev rejects duplicates, reloads source and env, stops both services and can restart cleanly',
  { timeout: 120_000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'syncwrite-dev-lifecycle-'));
    const serverPort = await port();
    const clientPort = await port();
    const env = {
      ...process.env,
      NODE_ENV: 'testing',
      CRDT_TEST_LEGACY: 'true',
      CRDT_PORT: String(serverPort),
      CRDT_CLIENT_PORT: String(clientPort),
      E2E_CLIENT_PORT: '5141',
      CRDT_DATA_DIR: directory,
      SMTP_USER: '',
      SMTP_PASS: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    };
    let first;
    try {
      first = run('pnpm dev', env);
      await until(
        () => available(clientPort),
        'The actual root dev command never served the session API',
      );
      const duplicate = run('pnpm dev', env);
      assert.equal(await duplicate.exited, 0);
      assert.match(duplicate.output(), /already running/);
      assert.ok(!duplicate.output().includes('EADDRINUSE'));
      const source = resolve(root, 'server/src/index.ts');
      const now = new Date();
      await utimes(source, now, now);
      await until(
        () => (first.output().match(/Backend ready/g) || []).length >= 2,
        'Source changes did not restart the backend',
      );
      if (existsSync(resolve(root, 'server/.env'))) {
        const changed = new Date();
        await utimes(resolve(root, 'server/.env'), changed, changed);
        await until(
          () => (first.output().match(/Backend ready/g) || []).length >= 3,
          'Environment changes did not restart the backend',
        );
      }
      assert.equal(await available(clientPort), true);
      const stop = run('pnpm dev:stop', env);
      assert.equal(await stop.exited, 0);
      assert.equal(await first.exited, 0);
      assert.equal(await available(serverPort), false);
      assert.equal(await available(clientPort), false);
      assert.equal(existsSync(stateFile), false);
      first = run('pnpm dev', env);
      await until(() => available(clientPort), 'The second clean dev start did not become ready');
      const owner = JSON.parse(readFileSync(stateFile, 'utf8'));
      assert.equal(owner.serverPort, serverPort);
      process.kill(owner.pid, 'SIGKILL');
      assert.notEqual(await first.exited, 0);
      await until(
        async () => !(await available(serverPort)) && !(await available(clientPort)),
        'An abruptly stopped parent left a server listening',
      );
      first = run('pnpm dev', env);
      await until(
        () => available(clientPort),
        'A stale lock prevented restart after parent termination',
      );
    } finally {
      const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
      if (state?.serverPort === serverPort) {
        const stop = run('pnpm dev:stop', env);
        await stop.exited;
      }
      await first?.exited;
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe fixture cleanup');
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test(
  'a busy unrelated port is preserved and direct backend startup reports a handled bind failure',
  { timeout: 30_000 },
  async () => {
    const occupied = createServer();
    await new Promise((done) => occupied.listen(0, '127.0.0.1', done));
    const directory = await mkdtemp(join(tmpdir(), 'syncwrite-dev-busy-'));
    const env = {
      ...process.env,
      NODE_ENV: 'testing',
      CRDT_TEST_LEGACY: 'true',
      CRDT_PORT: String(occupied.address().port),
      CRDT_CLIENT_PORT: String(await port()),
      CRDT_DATA_DIR: directory,
    };
    try {
      const dev = run('pnpm dev', env);
      assert.notEqual(await dev.exited, 0);
      assert.match(dev.output(), /already in use/);
      assert.ok(!dev.output().includes("Unhandled 'error' event"));
      const direct = run('', env, ['--import', 'tsx', 'src/index.ts']);
      assert.notEqual(await direct.exited, 0);
      assert.match(direct.output(), /already in use/);
      assert.ok(!direct.output().includes("Unhandled 'error' event"));
      assert.equal(occupied.listening, true);
    } finally {
      await new Promise((done) => occupied.close(done));
      if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
        throw new Error('Unsafe fixture cleanup');
      await rm(directory, { recursive: true, force: true });
    }
  },
);
