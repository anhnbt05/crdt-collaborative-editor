import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as Y from 'yjs';
import { firstParagraphText, normalizedRichDocument, seedRichDocument } from '../crdt-structure';
import { closeProviders, providerFor, readMetrics, waitForDisconnected, waitForDocsConverged, waitForSynced } from './runtime';
import type { BenchmarkConfig, Measurement, NumericMetrics } from './types';

export async function runMeasurements(serverUrl: string, config: BenchmarkConfig): Promise<Measurement[]> {
  const { trialCount, warmupTrials, opCounts } = config;
  const measurements: Measurement[] = [];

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

  async function benchmarkNetworkedSync(serverUrl: string): Promise<void> {
    const localLatencies: number[] = [];
    const syncLatencies: number[] = [];
    let converged = 0;
    const totalRuns = warmupTrials + trialCount;

    for (let run = 0; run < totalRuns; run += 1) {
      const sourceDoc = new Y.Doc();
      const destinationDoc = new Y.Doc();
      seedRichDocument(sourceDoc, [{ text: 'network baseline' }]);
      const source = providerFor(serverUrl, `benchmark-sync-${Date.now()}-${run}`, sourceDoc);
      const destination = providerFor(serverUrl, source.configuration.name, destinationDoc);
      try {
        await Promise.all([waitForSynced(source), waitForSynced(destination)]);
        await waitForDocsConverged([sourceDoc, destinationDoc]);

        const localStarted = performance.now();
        firstParagraphText(sourceDoc).insert(7, ` trial-${run}`);
        const finalState = normalizedRichDocument(sourceDoc);
        const localElapsed = performance.now() - localStarted;

        await waitForDocsConverged([destinationDoc], finalState, 10000, 'source-to-destination');
        const syncElapsed = performance.now() - localStarted;

        if (run >= warmupTrials) {
          localLatencies.push(localElapsed);
          syncLatencies.push(syncElapsed);
          if (normalizedRichDocument(destinationDoc) === finalState) converged += 1;
        }
      } finally {
        await closeProviders([source, destination]);
        sourceDoc.destroy();
        destinationDoc.destroy();
      }
    }

    addLatencyMeasurement(
      'Local editing latency (Y.XmlFragment)',
      localLatencies,
      `${warmupTrials} warm-up + ${trialCount} measured runs; local mutation + normalized state serialization`,
    );
    addLatencyMeasurement(
      'Networked source-to-destination convergence',
      syncLatencies,
      `Event-driven Hocuspocus WebSocket; ${warmupTrials} warm-up + ${trialCount} measured runs (zero polling)`,
    );
    measurements.push({
      name: 'Networked convergence rate',
      scope: 'Measured trials from source-to-destination latency',
      metrics: { trials: trialCount, converged, rate_percent: (converged / trialCount) * 100 },
    });
  }

  async function benchmarkReconnect(serverUrl: string): Promise<void> {
    const times: number[] = [];
    const traffic: NumericMetrics[] = [];
    const totalRuns = warmupTrials + trialCount;

    for (let run = 0; run < totalRuns; run += 1) {
      const name = `benchmark-reconnect-${Date.now()}-${run}`;
      const origin = new Y.Doc();
      const aDoc = new Y.Doc();
      const bDoc = new Y.Doc();
      seedRichDocument(origin, [{ text: 'reconnect baseline' }]);
      Y.applyUpdate(aDoc, Y.encodeStateAsUpdate(origin));
      Y.applyUpdate(bDoc, Y.encodeStateAsUpdate(origin));
      const a = providerFor(serverUrl, name, aDoc);
      const b = providerFor(serverUrl, name, bDoc);
      try {
        await Promise.all([waitForSynced(a), waitForSynced(b)]);
        a.disconnect();
        b.disconnect();
        await waitForDisconnected([a, b]);

        for (let i = 0; i < 50; i += 1) {
          firstParagraphText(aDoc).insert(firstParagraphText(aDoc).length, `A${i}`);
          firstParagraphText(bDoc).insert(firstParagraphText(bDoc).length, `B${i}`);
        }

        const before = await readMetrics(serverUrl);
        const started = performance.now();
        await Promise.all([a.connect(), b.connect()]);
        await Promise.all([waitForSynced(a), waitForSynced(b), waitForDocsConverged([aDoc, bDoc], undefined, 10000, 'reconnect')]);
        const elapsed = performance.now() - started;
        const after = await readMetrics(serverUrl);

        if (run >= warmupTrials) {
          times.push(elapsed);
          traffic.push({
            messages: after.totalMessages - before.totalMessages,
            bytes_in: after.totalBytesIn - before.totalBytesIn,
            bytes_out: after.totalBytesOut - before.totalBytesOut,
          });
        }
      } finally {
        await closeProviders([a, b]);
        origin.destroy();
        aDoc.destroy();
        bDoc.destroy();
      }
    }

    addLatencyMeasurement(
      'Reconnect-to-normalized-convergence',
      times,
      `Concurrent Promise.all reconnect (50 offline edits per client; ${warmupTrials} warm-up + ${trialCount} measured)`,
    );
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

  async function benchmarkSteadyStateTraffic(serverUrl: string): Promise<void> {
    const name = `benchmark-traffic-${Date.now()}`;
    const sourceDoc = new Y.Doc();
    const destinationDoc = new Y.Doc();
    seedRichDocument(sourceDoc, [{ text: 'steady-state baseline' }]);
    const source = providerFor(serverUrl, name, sourceDoc);
    const destination = providerFor(serverUrl, name, destinationDoc);
    try {
      await Promise.all([waitForSynced(source), waitForSynced(destination)]);
      await waitForDocsConverged([sourceDoc, destinationDoc]);
      const before = await readMetrics(serverUrl);
      const started = performance.now();
      firstParagraphText(sourceDoc).insert(5, ' steady edit');
      await waitForDocsConverged([destinationDoc], normalizedRichDocument(sourceDoc), 10000, 'steady-state');
      const elapsed = performance.now() - started;
      const after = await readMetrics(serverUrl);
      measurements.push({
        name: 'Steady-state editing traffic',
        scope: 'One live rich-text mutation over WebSocket',
        metrics: {
          elapsed_ms: elapsed,
          messages_in: after.messagesIn - before.messagesIn,
          messages_out: after.messagesOut - before.messagesOut,
          bytes_in: after.totalBytesIn - before.totalBytesIn,
          bytes_out: after.totalBytesOut - before.totalBytesOut,
        },
      });
    } finally {
      await closeProviders([source, destination]);
      sourceDoc.destroy();
      destinationDoc.destroy();
    }
  }

  function applyMixedOps(doc: Y.Doc, count: number): void {
    const text = firstParagraphText(doc);
    let state = 133742;
    const nextRand = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    for (let i = 0; i < count; i += 1) {
      const len = text.length;
      const r = nextRand();
      if (r < 0.65 || len < 4) {
        text.insert(Math.floor(nextRand() * (len + 1)), String.fromCharCode(97 + (i % 26)));
      } else if (r < 0.85) {
        const pos = Math.floor(nextRand() * Math.max(1, len - 2));
        const del = Math.min(2, len - pos);
        if (del > 0) text.delete(pos, del);
      } else {
        const pos = Math.floor(nextRand() * Math.max(1, len - 3));
        const span = Math.min(4, len - pos);
        if (span > 0) text.format(pos, span, i % 2 === 0 ? { bold: true } : { italic: true });
      }
    }
  }

  async function benchmarkThroughput(serverUrl: string): Promise<void> {
    for (const mode of ['append', 'mixed'] as const) {
      for (const count of opCounts) {
        const name = `benchmark-throughput-${mode}-${count}-${Date.now()}`;
        const sourceDoc = new Y.Doc();
        const destinationDoc = new Y.Doc();
        seedRichDocument(sourceDoc, [{ text: 'throughput baseline' }]);
        const source = providerFor(serverUrl, name, sourceDoc);
        const destination = providerFor(serverUrl, name, destinationDoc);
        try {
          await Promise.all([waitForSynced(source), waitForSynced(destination)]);
          await waitForDocsConverged([sourceDoc, destinationDoc]);

          const started = performance.now();
          if (mode === 'append') {
            const text = firstParagraphText(sourceDoc);
            for (let i = 0; i < count; i += 1) text.insert(text.length, `o${i % 10}`);
          } else {
            applyMixedOps(sourceDoc, count);
          }
          const sourceElapsed = performance.now() - started;

          const convergenceStarted = performance.now();
          await waitForDocsConverged([destinationDoc], normalizedRichDocument(sourceDoc), 30000, `throughput-${mode}-${count}`);
          const destinationElapsed = performance.now() - convergenceStarted;

          measurements.push({
            name: `Throughput (${mode}, ${count} ops)`,
            scope: 'Live WebSocket provider; source write speed vs event-driven destination convergence',
            metrics: {
              operations: count,
              source_write_ms: sourceElapsed,
              source_write_ops_per_sec: count / (sourceElapsed / 1000),
              destination_convergence_ms: destinationElapsed,
              destination_apply_ops_per_sec: count / (destinationElapsed / 1000),
            },
          });
        } finally {
          await closeProviders([source, destination]);
          sourceDoc.destroy();
          destinationDoc.destroy();
        }
      }
    }
  }

  function benchmarkMemoryAndLoad(): void {
    const configs: Array<{ mode: 'append' | 'mixed' | 'middle'; clientCounts: number[]; initialCharsList: number[] }> = [
      { mode: 'append', clientCounts: [2, 3, 5], initialCharsList: [100, 10000] },
      { mode: 'mixed', clientCounts: [2, 5], initialCharsList: [1000] },
      { mode: 'middle', clientCounts: [2, 5], initialCharsList: [1000] },
    ];

    for (const config of configs) {
      for (const clientCount of config.clientCounts) {
        for (const operations of opCounts) {
          for (const initialChars of config.initialCharsList) {
            const child = spawnSync(
              process.execPath,
              [
                '--expose-gc',
                '--import',
                'tsx',
                resolve(process.cwd(), 'src/benchmarks/memory-worker.ts'),
                String(clientCount),
                String(operations),
                String(initialChars),
                config.mode,
              ],
              { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 1024 * 1024 },
            );
            if (child.status !== 0) throw new Error(`Memory worker failed: ${child.stderr || child.error}`);
            const values = JSON.parse(child.stdout.trim()) as NumericMetrics;
            measurements.push({
              name: `Memory & Load (${config.mode}, ${clientCount} clients, ${operations} ops/client, ${initialChars} chars)`,
              scope: 'Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS',
              metrics: values,
            });
          }
        }
      }
    }
  }

  await benchmarkNetworkedSync(serverUrl);
  await benchmarkReconnect(serverUrl);
  await benchmarkSteadyStateTraffic(serverUrl);
  await benchmarkThroughput(serverUrl);
  benchmarkMemoryAndLoad();
  return measurements;
}
