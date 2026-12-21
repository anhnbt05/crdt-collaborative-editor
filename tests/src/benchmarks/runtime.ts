import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { normalizedRichDocument } from '../crdt-structure';
import type { WireMetrics } from './types';
import { CURRENT_CONTRACT, contractParameters } from '../../../shared/compatibility';

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../server');

export async function readMetrics(url: string): Promise<WireMetrics> {
  const response = await fetch(`${url.replace('ws:', 'http:')}/api/metrics`);
  if (!response.ok) throw new Error(`Metrics endpoint returned ${response.status}`);
  return response.json() as Promise<WireMetrics>;
}

export async function startBenchmarkServer(
  options: { dataDirectory?: string; entryPath?: string; environment?: NodeJS.ProcessEnv } = {},
): Promise<{ url: string; stop: () => Promise<void> }> {
  const directory = options.dataDirectory ?? mkdtempSync(join(tmpdir(), 'crdt-benchmark-'));
  const args = options.entryPath
    ? [options.entryPath]
    : [join(serverRoot, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'];
  const child = spawn(process.execPath, args, {
    cwd: options.entryPath ? dirname(options.entryPath) : serverRoot,
    env: {
      ...process.env,
      // Fixture processes must not inherit live delivery or Google credentials.
      SMTP_USER: '',
      SMTP_PASS: '',
      MAIL_FROM: '',
      RESEND_API_KEY: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      NODE_ENV: 'testing',
      CRDT_TEST_LEGACY: 'true',
      ...options.environment,
      CRDT_PORT: '0',
      CRDT_ADDRESS: '127.0.0.1',
      CRDT_DATA_DIR: directory,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()));
      child.kill();
      await Promise.race([
        exited,
        new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, 2000)),
      ]);
    }
    if (!options.dataDirectory) rmSync(directory, { recursive: true, force: true });
  };
  let output = '';
  try {
    const url = await new Promise<string>((resolveUrl, rejectUrl) => {
      const timer = setTimeout(
        () => rejectUrl(new Error(`Benchmark server startup timed out: ${output}`)),
        10000,
      );
      const receive = (chunk: Buffer) => {
        output += chunk.toString();
        const match = output.match(/Hocuspocus server running on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolveUrl(match[1]);
        }
      };
      child.stdout.on('data', receive);
      child.stderr.on('data', receive);
      child.once('error', (error) => {
        clearTimeout(timer);
        rejectUrl(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        rejectUrl(new Error(`Benchmark server exited (${code}): ${output}`));
      });
    });
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** Event-driven wait with zero polling quantization error. */
export function waitForDocsConverged(
  docs: Y.Doc[],
  expectedState?: string,
  timeoutMs = 15000,
  label = 'convergence',
): Promise<void> {
  const isConverged = () => {
    const states = docs.map((doc) => normalizedRichDocument(doc));
    if (expectedState !== undefined) return states.every((state) => state === expectedState);
    return states.every((state) => state === states[0]);
  };

  if (isConverged()) return Promise.resolve();

  return new Promise((resolveDone, rejectDone) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectDone(new Error(`Timed out waiting for ${label}`));
    }, timeoutMs);

    const onUpdate = () => {
      if (isConverged()) {
        cleanup();
        resolveDone();
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      docs.forEach((doc) => doc.off('update', onUpdate));
    };

    docs.forEach((doc) => doc.on('update', onUpdate));
    onUpdate();
  });
}

export function waitForDisconnected(
  providers: HocuspocusProvider[],
  timeoutMs = 10000,
): Promise<void> {
  const done = () =>
    providers.every((p) => p.configuration.websocketProvider.status === 'disconnected');
  if (done()) return Promise.resolve();
  return new Promise((resolveDone, rejectDone) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectDone(new Error('Timed out waiting for disconnect'));
    }, timeoutMs);
    const onStatus = () => {
      if (done()) {
        cleanup();
        resolveDone();
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      providers.forEach((p) => p.off('status', onStatus));
    };
    providers.forEach((p) => p.on('status', onStatus));
    onStatus();
  });
}

export function waitForSynced(provider: HocuspocusProvider, timeoutMs = 10000): Promise<void> {
  if (provider.synced) return Promise.resolve();
  return new Promise((resolveSync, rejectSync) => {
    const timeout = setTimeout(() => {
      provider.off('synced', listener);
      rejectSync(new Error('Provider sync timed out'));
    }, timeoutMs);
    const listener = ({ state }: { state: boolean }) => {
      if (!state) return;
      clearTimeout(timeout);
      provider.off('synced', listener);
      resolveSync();
    };
    provider.on('synced', listener);
    if (provider.synced) listener({ state: true });
  });
}

export function providerFor(serverUrl: string, name: string, doc: Y.Doc): HocuspocusProvider {
  return new HocuspocusProvider({
    url: serverUrl,
    name,
    parameters: { ...contractParameters(CURRENT_CONTRACT), restoreGeneration: '0' },
    document: doc,
    broadcast: false,
    quiet: true,
    preserveConnection: false,
  });
}

export async function closeProviders(providers: HocuspocusProvider[]): Promise<void> {
  providers.forEach((provider) => provider.destroy());
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 20));
}
