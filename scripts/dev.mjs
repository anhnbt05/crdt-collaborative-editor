import { spawn } from 'node:child_process';
import { createServer, createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  watch,
} from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverDirectory = resolve(root, 'server');
const stateFile = resolve(root, 'node_modules/.cache/syncwrite/dev.json');
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};
const readState = () => {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
};

async function stopExisting() {
  const state = readState();
  if (!state || !alive(state.pid)) {
    console.log('[dev] No active development session.');
    return;
  }
  await new Promise((done, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: state.controlPort });
    socket.setTimeout(10_000, () => socket.destroy(new Error('Development shutdown timed out.')));
    socket.on('connect', () =>
      socket.write(JSON.stringify({ action: 'stop', token: state.token }) + '\n'),
    );
    socket.on('data', () => {});
    socket.once('end', done);
    socket.once('error', reject);
  });
  for (let attempt = 0; attempt < 100 && readState()?.token === state.token; attempt++)
    await delay(100);
  if (readState()?.token === state.token)
    throw new Error('Development session has not finished stopping.');
  console.log('[dev] Backend and frontend stopped.');
}

async function assertPortFree(port) {
  await new Promise((done, reject) => {
    const probe = createServer();
    probe.once('error', () =>
      reject(
        new Error(
          `Port ${port} is already in use. Stop that service first; no existing process was changed.`,
        ),
      ),
    );
    probe.listen(port, '127.0.0.1', () => probe.close(done));
  });
}

async function start() {
  mkdirSync(dirname(stateFile), { recursive: true });
  const previous = readState();
  if (previous && alive(previous.pid)) {
    console.log(
      `[dev] This workspace is already running (backend ${previous.serverPort}). Use pnpm dev:stop to stop it.`,
    );
    return;
  }
  if (previous) unlinkSync(stateFile);
  const localFile = resolve(serverDirectory, '.env');
  const local = existsSync(localFile) ? parseEnv(readFileSync(localFile, 'utf8')) : {};
  let lock;
  try {
    lock = openSync(stateFile, 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST') {
      console.log('[dev] Another development start is in progress.');
      return;
    }
    throw error;
  }
  const serverPort = Number(process.env.CRDT_PORT || local.CRDT_PORT || 1234);
  const clientPort = Number(process.env.CRDT_CLIENT_PORT || 5173);
  const serverOnly = process.argv.includes('--server-only');
  const state = { pid: process.pid, token: randomUUID(), serverPort, clientPort, controlPort: 0 };
  writeFileSync(lock, JSON.stringify(state));
  closeSync(lock);
  let backend;
  let frontend;
  let stopping;
  let restarting = false;
  let timer;
  const watchers = [];
  const expected = new WeakSet();
  const control = createServer((socket) => {
    let input = '';
    socket.setTimeout(3000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      input += chunk;
      if (input.length > 1024) return socket.destroy();
      if (!input.includes('\n')) return;
      try {
        const request = JSON.parse(input.trim());
        if (request.action !== 'stop' || request.token !== state.token) return socket.destroy();
        socket.end('stopping\n');
        void shutdown(0);
      } catch {
        socket.destroy();
      }
    });
  });
  const stopChild = async (child, cooperative = false) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    expected.add(child);
    const exited = new Promise((done) => child.once('exit', done));
    if (cooperative && child.connected) child.send({ type: 'syncwrite:dev-stop' }, () => {});
    else child.kill('SIGTERM');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 8000);
    try {
      await exited;
    } finally {
      clearTimeout(timeout);
    }
  };
  async function shutdown(code) {
    if (stopping) return stopping;
    stopping = (async () => {
      clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
      await Promise.allSettled([stopChild(backend, true), stopChild(frontend, true)]);
      if (control.listening) await new Promise((done) => control.close(done));
      if (readState()?.token === state.token) unlinkSync(stateFile);
      process.exitCode = code;
    })();
    return stopping;
  }
  const launch = (label, args, cwd, extraEnv = {}, ipc = false) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', ...(ipc ? ['ipc'] : [])],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (text) =>
        process.stdout.write(
          text
            .split('\n')
            .map((line, index, lines) =>
              index === lines.length - 1 && !line ? '' : `[${label}] ${line}`,
            )
            .join('\n'),
        ),
      );
    }
    child.once('error', () => {
      console.error(`[dev] Could not start ${label}.`);
      void shutdown(1);
    });
    child.once('exit', (code) => {
      if (!stopping && !expected.has(child)) {
        console.error(
          `[dev] ${label} stopped (${code ?? 'signal'}). Stopping the development session.`,
        );
        void shutdown(code || 1);
      }
    });
    return child;
  };
  const waitForBackend = async (child) => {
    const deadline = Date.now() + 30_000;
    while (!stopping && Date.now() < deadline && child.exitCode === null) {
      try {
        const response = await fetch(`http://127.0.0.1:${serverPort}/healthz`, {
          signal: AbortSignal.timeout(1000),
        });
        if (response.ok) return;
      } catch {
        /* Startup may not have bound its port yet. */
      }
      await delay(100);
    }
    throw new Error('Backend did not become ready. Inspect the server output above.');
  };
  try {
    if (
      ![serverPort, clientPort].every((port) => Number.isInteger(port) && port > 0 && port <= 65535)
    )
      throw new Error('Development ports must be between 1 and 65535.');
    await assertPortFree(serverPort);
    if (!serverOnly) await assertPortFree(clientPort);
    await new Promise((done, reject) => {
      control.once('error', reject);
      control.listen(0, '127.0.0.1', done);
    });
    state.controlPort = control.address().port;
    writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
    const bootBackend = async () => {
      backend = launch(
        'server',
        ['--import', 'tsx', 'src/index.ts'],
        serverDirectory,
        { CRDT_DEV_MANAGED: 'true', CRDT_ADDRESS: '127.0.0.1', CRDT_PORT: String(serverPort) },
        true,
      );
      await waitForBackend(backend);
      console.log(`[dev] Backend ready on http://127.0.0.1:${serverPort}`);
    };
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (stopping || restarting) return;
        restarting = true;
        try {
          await stopChild(backend, true);
          if (!stopping) await bootBackend();
        } catch (error) {
          console.error(`[dev] ${error.message}`);
          await shutdown(1);
        } finally {
          restarting = false;
        }
      }, 200);
    };
    watchers.push(watch(resolve(serverDirectory, 'src'), { recursive: true }, restart));
    watchers.push(watch(resolve(root, 'shared'), { recursive: true }, restart));
    watchers.push(
      watch(serverDirectory, (_, filename) => {
        if (String(filename) === '.env') restart();
      }),
    );
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void shutdown(0));
    await bootBackend();
    if (!stopping && !serverOnly)
      frontend = launch(
        'client',
        ['../scripts/dev-client.mjs'],
        resolve(root, 'client'),
        {
          CRDT_CLIENT_PORT: String(clientPort),
          CRDT_PORT: String(serverPort),
          E2E_CLIENT_PORT: process.env.E2E_CLIENT_PORT || '',
        },
        true,
      );
  } catch (error) {
    console.error(`[dev] ${error.message}`);
    await shutdown(1);
  }
}

try {
  if (process.argv.includes('--stop')) await stopExisting();
  else await start();
} catch {
  console.error(
    '[dev] Could not manage the development session. Inspect its terminal or stop the workspace session before retrying.',
  );
  process.exitCode = 1;
}
