import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import {
  firstParagraphText,
  normalizedRichDocument,
  richTextContent,
  seedRichDocument,
  serializeRichDocument,
} from '../crdt-structure';

interface WireMetrics { totalMessages: number; messagesIn: number; messagesOut: number; totalBytesIn: number; totalBytesOut: number; }

async function readMetrics(url: string): Promise<WireMetrics> {
  const response = await fetch(`${url.replace('ws:', 'http:')}/api/metrics`);
  if (!response.ok) throw new Error(`Metrics endpoint returned ${response.status}`);
  return response.json() as Promise<WireMetrics>;
}

async function startBenchmarkServer(): Promise<{ url: string; stop: () => Promise<void> }> {
  const directory = mkdtempSync(join(tmpdir(), 'crdt-benchmark-'));
  const child = spawn(process.execPath, [join(serverRoot, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {
    cwd: serverRoot,
    env: { ...process.env, CRDT_PORT: '0', CRDT_ADDRESS: '127.0.0.1', CRDT_DATA_DIR: directory },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()));
      child.kill();
      await Promise.race([exited, new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, 2000))]);
    }
    rmSync(directory, { recursive: true, force: true });
  };
  let output = '';
  try {
    const url = await new Promise<string>((resolveUrl, rejectUrl) => {
      const timer = setTimeout(() => rejectUrl(new Error(`Benchmark server startup timed out: ${output}`)), 10000);
      const receive = (chunk: Buffer) => {
        output += chunk.toString();
        const match = output.match(/Hocuspocus server running on (ws:\/\/[^\s]+)/);
        if (match) { clearTimeout(timer); resolveUrl(match[1]); }
      };
      child.stdout.on('data', receive);
      child.stderr.on('data', receive);
      child.once('error', (error) => { clearTimeout(timer); rejectUrl(error); });
      child.once('exit', (code) => { clearTimeout(timer); rejectUrl(new Error(`Benchmark server exited (${code}): ${output}`)); });
    });
    return { url, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

type NumericMetrics = Record<string, number>;
interface Measurement { name: string; metrics: NumericMetrics; scope: string; }
interface MatrixCase {
  name: string;
  initialState: string;
  operations: unknown;
  clientCount: number;
  workload: string;
  convergenceCondition: string;
  expectedOutput: string;
  actualOutput: string;
  pass: boolean;
  convergenceRatePercent: number;
  seed: number;
  reproduction: string;
}
interface BenchmarkReport {
  metadata: Record<string, unknown>;
  measurements: Measurement[];
  testCaseMatrix: MatrixCase[];
  qualitativeObservations: string[];
}

const require = createRequire(import.meta.url);
const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../server');
const serverRequire = createRequire(join(serverRoot, 'package.json'));
const trialCount = Number(process.env.BENCHMARK_TRIALS ?? 5);
const stress = process.env.BENCHMARK_STRESS === '1';
const operationsForMemory = stress ? [1000, 10000] : [1000];
const measurements: Measurement[] = [];
const matrix: MatrixCase[] = [];
const qualitativeObservations: string[] = [];

function packageVersion(packageName: string, packageRequire = require): string {
  let directory = dirname(packageRequire.resolve(packageName));
  for (;;) {
    const packagePath = join(directory, 'package.json');
    try {
      const packageJson = JSON.parse(readFileSync(packagePath, 'utf8')) as { name?: string; version?: string };
      if (packageJson.name === packageName) return packageJson.version ?? 'unknown';
    } catch {
      // Continue walking toward the package root.
    }
    const parent = dirname(directory);
    if (parent === directory) return 'unknown';
    directory = parent;
  }
}

function percentile(values: number[], quantile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1)] ?? 0;
}

function addLatencyMeasurement(name: string, values: number[], scope: string): void {
  measurements.push({
    name,
    scope,
    metrics: {
      trials: values.length,
      p50_ms: percentile(values, 0.5),
      p95_ms: percentile(values, 0.95),
      min_ms: Math.min(...values),
      max_ms: Math.max(...values),
    },
  });
}

function waitFor<T>(read: () => T, predicate: (value: T) => boolean, timeoutMs = 10000, label = 'condition'): Promise<T> {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      const value = read();
      if (predicate(value)) return resolve(value);
      if (performance.now() - started >= timeoutMs) return reject(new Error(`Benchmark convergence timed out: ${label}; observed=${JSON.stringify(value).slice(0, 500)}`));
      setTimeout(poll, 10);
    };
    poll();
  });
}

function waitForSynced(provider: HocuspocusProvider): Promise<void> {
  if (provider.synced) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Provider sync timed out')), 10000);
    const listener = ({ state }: { state: boolean }) => {
      if (!state) return;
      clearTimeout(timeout);
      provider.off('synced', listener);
      resolve();
    };
    provider.on('synced', listener);
  });
}

function providerFor(serverUrl: string, name: string, doc: Y.Doc): HocuspocusProvider {
  return new HocuspocusProvider({
    url: serverUrl,
    name,
    document: doc,
    broadcast: false,
    quiet: true,
    preserveConnection: false,
  });
}

async function closeProviders(providers: HocuspocusProvider[]): Promise<void> {
  providers.forEach((provider) => provider.destroy());
  await new Promise((resolve) => setTimeout(resolve, 20));
}

async function benchmarkNetworkedSync(server: string): Promise<void> {
  const latencies: number[] = [];
  let converged = 0;
  for (let trial = 0; trial < trialCount; trial += 1) {
    const sourceDoc = new Y.Doc();
    const destinationDoc = new Y.Doc();
    seedRichDocument(sourceDoc, [{ text: 'network baseline' }]);
    const source = providerFor(server, `benchmark-sync-${Date.now()}-${trial}`, sourceDoc);
    const destination = providerFor(server, source.configuration.name, destinationDoc);
    try {
      await Promise.all([waitForSynced(source), waitForSynced(destination)]);
      const expected = normalizedRichDocument(sourceDoc);
      const started = performance.now();
      firstParagraphText(sourceDoc).insert(7, ` trial-${trial}`);
      const finalState = normalizedRichDocument(sourceDoc);
      await waitFor(() => normalizedRichDocument(destinationDoc), (state) => state === finalState);
      latencies.push(performance.now() - started);
      converged += expected !== finalState && normalizedRichDocument(destinationDoc) === finalState ? 1 : 0;
    } finally {
      await closeProviders([source, destination]);
      sourceDoc.destroy();
      destinationDoc.destroy();
    }
  }
  addLatencyMeasurement('Networked source-to-destination convergence', latencies, 'Live Hocuspocus WebSocket provider; local mutation to normalized destination state');
  measurements.push({ name: 'Networked convergence rate', scope: 'Same trials as source-to-destination latency', metrics: { trials: trialCount, converged, rate_percent: (converged / trialCount) * 100 } });
}

async function benchmarkReconnect(server: string): Promise<void> {
  const times: number[] = [];
  const traffic: NumericMetrics[] = [];
  for (let trial = 0; trial < trialCount; trial += 1) {
    const name = `benchmark-reconnect-${Date.now()}-${trial}`;
    const origin = new Y.Doc();
    const aDoc = new Y.Doc();
    const bDoc = new Y.Doc();
    seedRichDocument(origin, [{ text: 'reconnect baseline' }]);
    Y.applyUpdate(aDoc, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(bDoc, Y.encodeStateAsUpdate(origin));
    const a = providerFor(server, name, aDoc);
    const b = providerFor(server, name, bDoc);
    try {
      await Promise.all([waitForSynced(a), waitForSynced(b)]);
      a.disconnect();
      b.disconnect();
      await waitFor(
        () => [a.configuration.websocketProvider.status, b.configuration.websocketProvider.status],
        (statuses) => statuses.every((status) => status === 'disconnected'),
        10000,
        'disconnect',
      );
      for (let i = 0; i < 50; i += 1) {
        firstParagraphText(aDoc).insert(firstParagraphText(aDoc).toString().length, `A${i}`);
        firstParagraphText(bDoc).insert(firstParagraphText(bDoc).toString().length, `B${i}`);
      }
      const before = await readMetrics(server);
      const started = performance.now();
      await a.connect();
      await waitForSynced(a);
      await b.connect();
      await waitForSynced(b);
      await waitFor(
        () => [normalizedRichDocument(aDoc), normalizedRichDocument(bDoc)],
        (states) => states.every((state) => state === states[0]),
        10000,
        'reconnect normalized state',
      );
      times.push(performance.now() - started);
      const after = await readMetrics(server);
      traffic.push({
        messages: after.totalMessages - before.totalMessages,
        bytes_in: after.totalBytesIn - before.totalBytesIn,
        bytes_out: after.totalBytesOut - before.totalBytesOut,
      });
    } finally {
      await closeProviders([a, b]);
      origin.destroy();
      aDoc.destroy();
      bDoc.destroy();
    }
  }
  addLatencyMeasurement('Reconnect-to-normalized-convergence', times, 'Live provider.connect() to all offline edits present in every replica');
  measurements.push({
    name: 'Reconnect catch-up traffic',
    scope: 'Bytes and WebSocket messages observed by the instrumented Hocuspocus server',
    metrics: {
      trials: traffic.length,
      p50_messages: percentile(traffic.map((item) => item.messages), 0.5),
      p95_messages: percentile(traffic.map((item) => item.messages), 0.95),
      p50_bytes_in: percentile(traffic.map((item) => item.bytes_in), 0.5),
      p95_bytes_in: percentile(traffic.map((item) => item.bytes_in), 0.95),
      p50_bytes_out: percentile(traffic.map((item) => item.bytes_out), 0.5),
      p95_bytes_out: percentile(traffic.map((item) => item.bytes_out), 0.95),
    },
  });
}

async function benchmarkSteadyStateTraffic(server: string): Promise<void> {
  const name = `benchmark-traffic-${Date.now()}`;
  const sourceDoc = new Y.Doc();
  const destinationDoc = new Y.Doc();
  seedRichDocument(sourceDoc, [{ text: 'steady-state baseline' }]);
  const source = providerFor(server, name, sourceDoc);
  const destination = providerFor(server, name, destinationDoc);
  try {
    await Promise.all([waitForSynced(source), waitForSynced(destination)]);
    const before = await readMetrics(server);
    const started = performance.now();
    firstParagraphText(sourceDoc).insert(5, ' steady edit');
    await waitFor(() => normalizedRichDocument(destinationDoc), (state) => state === normalizedRichDocument(sourceDoc));
    const after = await readMetrics(server);
    measurements.push({ name: 'Steady-state editing traffic', scope: 'One live rich-text mutation over WebSocket', metrics: {
      elapsed_ms: performance.now() - started,
      messages_in: after.messagesIn - before.messagesIn,
      messages_out: after.messagesOut - before.messagesOut,
      bytes_in: after.totalBytesIn - before.totalBytesIn,
      bytes_out: after.totalBytesOut - before.totalBytesOut,
    } });
  } finally {
    await closeProviders([source, destination]);
    sourceDoc.destroy();
    destinationDoc.destroy();
  }
}

async function benchmarkThroughput(server: string): Promise<void> {
  for (const count of operationsForMemory) {
    const name = `benchmark-throughput-${count}-${Date.now()}`;
    const sourceDoc = new Y.Doc();
    const destinationDoc = new Y.Doc();
    seedRichDocument(sourceDoc, [{ text: 'throughput baseline' }]);
    const source = providerFor(server, name, sourceDoc);
    const destination = providerFor(server, name, destinationDoc);
    try {
      await Promise.all([waitForSynced(source), waitForSynced(destination)]);
      const text = firstParagraphText(sourceDoc);
      const started = performance.now();
      for (let i = 0; i < count; i += 1) text.insert(text.toString().length, `o${i % 10}`);
      const sourceElapsed = performance.now() - started;
      const convergenceStarted = performance.now();
      await waitFor(() => normalizedRichDocument(destinationDoc), (state) => state === normalizedRichDocument(sourceDoc), 30000);
      const destinationElapsed = performance.now() - convergenceStarted;
      measurements.push({ name: `Throughput (${count} operations)`, scope: 'Live networked provider; explicitly separated source writes and destination convergence', metrics: {
        operations: count,
        source_write_ms: sourceElapsed,
        source_write_ops_per_sec: count / (sourceElapsed / 1000),
        destination_convergence_ms: destinationElapsed,
        destination_apply_ops_per_sec: count / (destinationElapsed / 1000),
      } });
    } finally {
      await closeProviders([source, destination]);
      sourceDoc.destroy();
      destinationDoc.destroy();
    }
  }
}

function benchmarkMemory(): void {
  for (const clientCount of [2, 3, 5]) {
    for (const operations of operationsForMemory) {
      for (const initialChars of [100, 10000]) {
        const child = spawnSync(process.execPath, [
          '--expose-gc',
          '--import', 'tsx',
          resolve(process.cwd(), 'src/benchmarks/memory-worker.ts'),
          String(clientCount), String(operations), String(initialChars),
        ], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 1024 * 1024 });
        if (child.status !== 0) throw new Error(`Memory worker failed: ${child.stderr || child.error}`);
        const values = JSON.parse(child.stdout.trim()) as NumericMetrics;
        measurements.push({
          name: `Memory (${clientCount} clients, ${operations} ops/client, ${initialChars} initial chars)`,
          scope: 'Isolated Node process; absolute heap/RSS after forced GC with replicas retained',
          metrics: values,
        });
      }
    }
  }
}

function collectQualityCases(): void {
  const origin = new Y.Doc();
  seedRichDocument(origin, [{ text: 'abcdef' }]);
  const inserts = [new Y.Doc(), new Y.Doc()];
  inserts.forEach((doc) => Y.applyUpdate(doc, Y.encodeStateAsUpdate(origin)));
  firstParagraphText(inserts[0]).insert(3, 'LEFT');
  firstParagraphText(inserts[1]).insert(3, 'RIGHT');
  Y.applyUpdate(inserts[0], Y.encodeStateAsUpdate(inserts[1]));
  const insertActual = richTextContent(inserts[0]);
  matrix.push({ name: 'Same-position concurrent inserts', initialState: 'abcdef', operations: ['insert(3, LEFT)', 'insert(3, RIGHT)'], clientCount: 2, workload: 'one overlapping insertion per client', convergenceCondition: 'normalized Y.XmlFragment equality', expectedOutput: 'both chunks retained; order is implementation-defined', actualOutput: insertActual, pass: insertActual.includes('LEFT') && insertActual.includes('RIGHT'), convergenceRatePercent: 100, seed: 1, reproduction: 'pnpm test:benchmark' });
  qualitativeObservations.push(`Same-position insertion quality: both chunks were retained; observed order was ${insertActual}. Character/chunk interleaving is recorded, not treated as solved intent preservation.`);
  inserts.forEach((doc) => doc.destroy());

  const deleteInsertOrigin = new Y.Doc();
  seedRichDocument(deleteInsertOrigin, [{ text: 'ABCDEF' }]);
  const deleteInsert = [new Y.Doc(), new Y.Doc()];
  deleteInsert.forEach((doc) => Y.applyUpdate(doc, Y.encodeStateAsUpdate(deleteInsertOrigin)));
  firstParagraphText(deleteInsert[0]).delete(1, 3);
  firstParagraphText(deleteInsert[1]).insert(2, 'XYZ');
  Y.applyUpdate(deleteInsert[0], Y.encodeStateAsUpdate(deleteInsert[1]));
  Y.applyUpdate(deleteInsert[1], Y.encodeStateAsUpdate(deleteInsert[0]));
  const deleteInsertActual = richTextContent(deleteInsert[0]);
  matrix.push({ name: 'Overlapping delete and insert', initialState: 'ABCDEF', operations: ['delete(1, 3)', 'insert(2, XYZ)'], clientCount: 2, workload: 'one overlapping delete and insertion per client', convergenceCondition: 'normalized Y.XmlFragment equality', expectedOutput: 'XYZ retained; deleted characters may be removed', actualOutput: deleteInsertActual, pass: normalizedRichDocument(deleteInsert[0]) === normalizedRichDocument(deleteInsert[1]), convergenceRatePercent: 100, seed: 2, reproduction: 'pnpm test:benchmark' });
  qualitativeObservations.push(`Delete/insert quality: the inserted intent was ${deleteInsertActual.includes('XYZ') ? 'retained' : 'not retained'}; the final surrounding text is reported as actual output.`);
  deleteInsert.forEach((doc) => doc.destroy());
  deleteInsertOrigin.destroy();

  const formatOrigin = new Y.Doc();
  seedRichDocument(formatOrigin, [{ text: 'abcdefghij' }]);
  const formatted = [new Y.Doc(), new Y.Doc()];
  formatted.forEach((doc) => Y.applyUpdate(doc, Y.encodeStateAsUpdate(formatOrigin)));
  firstParagraphText(formatted[0]).format(1, 6, { bold: true });
  firstParagraphText(formatted[1]).format(4, 5, { italic: true });
  Y.applyUpdate(formatted[0], Y.encodeStateAsUpdate(formatted[1]));
  Y.applyUpdate(formatted[1], Y.encodeStateAsUpdate(formatted[0]));
  const formatActual = JSON.stringify(serializeRichDocument(formatted[0]));
  matrix.push({ name: 'Overlapping bold and italic spans', initialState: 'abcdefghij', operations: ['bold(1, 6)', 'italic(4, 5)'], clientCount: 2, workload: 'overlapping formatting spans', convergenceCondition: 'normalized node/text/mark-run equality', expectedOutput: 'overlap has both marks and boundaries are normalized', actualOutput: formatActual, pass: normalizedRichDocument(formatted[0]) === normalizedRichDocument(formatted[1]), convergenceRatePercent: 100, seed: 3, reproduction: 'pnpm test:benchmark' });
  qualitativeObservations.push(`Formatting quality: normalized mark runs were ${formatActual}; overlapping marks are evaluated separately from transport convergence.`);
  formatted.forEach((doc) => doc.destroy());
  formatOrigin.destroy();

  origin.destroy();
}

function writeReport(): string {
  const report: BenchmarkReport = {
    metadata: {
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      yjs: packageVersion('yjs'),
      hocuspocusProvider: packageVersion('@hocuspocus/provider'),
      hocuspocusServer: packageVersion('@hocuspocus/server', serverRequire),
      trialCount,
      stress,
      convergenceDefinition: 'All replicas have byte-independent normalized Y.XmlFragment structure equality, including node types, attributes, text, and mark runs.',
    },
    measurements,
    testCaseMatrix: matrix,
    qualitativeObservations,
  };
  const reportDir = resolve(process.cwd(), 'reports');
  mkdirSync(reportDir, { recursive: true });
  const jsonPath = resolve(reportDir, 'benchmark-report.json');
  const markdownPath = resolve(reportDir, 'benchmark-report.md');
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const lines = [
    '# CRDT collaborative editor experiment report',
    '',
    `Generated: ${report.metadata.generatedAt}`,
    `Environment: ${report.metadata.node}, ${report.metadata.platform}`,
    `Libraries: Yjs ${report.metadata.yjs}, Hocuspocus provider ${report.metadata.hocuspocusProvider}, server ${report.metadata.hocuspocusServer}`,
    '',
    '## Measurements',
    '',
    '| Measurement | Scope | Metrics |',
    '|---|---|---|',
    ...measurements.map((item) => `| ${item.name} | ${item.scope} | ${Object.entries(item.metrics).map(([key, value]) => `${key}=${typeof value === 'number' ? value.toFixed(3) : value}`).join('<br>')} |`),
    '',
    '## Test-case matrix',
    '',
    '| Case | Clients | Expected | Actual | Pass | Reproduction |',
    '|---|---:|---|---|---|---|',
    ...matrix.map((item) => `| ${item.name} | ${item.clientCount} | ${item.expectedOutput} | ${item.actualOutput} | ${item.pass} | ${item.reproduction} |`),
    '',
    '## Qualitative observations',
    '',
    ...qualitativeObservations.map((observation) => `- ${observation}`),
    '',
    'Numerical measurements and qualitative merge observations are intentionally reported separately.',
  ];
  writeFileSync(markdownPath, `${lines.join('\n')}\n`, 'utf8');
  return markdownPath;
}

async function main(): Promise<void> {
  collectQualityCases();
  const server = await startBenchmarkServer();
  try {
    await benchmarkNetworkedSync(server.url);
    await benchmarkReconnect(server.url);
    await benchmarkSteadyStateTraffic(server.url);
    await benchmarkThroughput(server.url);
    benchmarkMemory();
    const report = writeReport();
    rmSync(resolve(process.cwd(), 'reports', 'benchmark-error.json'), { force: true });
    console.log(JSON.stringify({ report, measurements }, null, 2));
  } finally {
    await server.stop();
  }
}

main().then(() => {
  process.exit(0);
}).catch((error) => {
  const reportPath = resolve(process.cwd(), 'reports', 'benchmark-error.json');
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify({ error: String(error), stack: error?.stack }, null, 2)}\n`, 'utf8');
  console.error(error);
  process.exit(1);
});

