/**
 * Benchmark Script — Đo lường hiệu năng CRDT
 *
 * Metrics:
 * 1. Tỷ lệ hội tụ thành công (convergence rate)
 * 2. Độ trễ đồng bộ (sync latency)
 * 3. Thời gian reconnect (reconnect time)
 * 4. Lượng dữ liệu truyền tải (network traffic)
 * 5. Throughput (operations/sec)
 * 6. Memory usage
 */
import * as Y from 'yjs';

interface BenchmarkResult {
  name: string;
  metrics: Record<string, number | string>;
}

const results: BenchmarkResult[] = [];

function syncDocs(doc1: Y.Doc, doc2: Y.Doc): { bytesTransferred: number } {
  const sv1 = Y.encodeStateVector(doc1);
  const sv2 = Y.encodeStateVector(doc2);
  const diff1to2 = Y.encodeStateAsUpdate(doc1, sv2);
  const diff2to1 = Y.encodeStateAsUpdate(doc2, sv1);
  Y.applyUpdate(doc2, diff1to2);
  Y.applyUpdate(doc1, diff2to1);
  return {
    bytesTransferred: diff1to2.byteLength + diff2to1.byteLength + sv1.byteLength + sv2.byteLength,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

// ─── Benchmark 1: Convergence Rate ───
function benchmarkConvergenceRate() {
  const trials = 1000;
  let converged = 0;

  for (let i = 0; i < trials; i++) {
    const origin = new Y.Doc();
    origin.getText('c').insert(0, 'Hello');

    const c1 = new Y.Doc();
    const c2 = new Y.Doc();
    Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

    // Random concurrent edits
    const pos1 = Math.floor(Math.random() * 5);
    const pos2 = Math.floor(Math.random() * 5);
    c1.getText('c').insert(pos1, `A${i}`);
    c2.getText('c').insert(pos2, `B${i}`);

    if (Math.random() > 0.5) {
      const dLen = Math.min(2, c1.getText('c').toString().length);
      if (dLen > 0) c1.getText('c').delete(0, dLen);
    }

    syncDocs(c1, c2);

    if (c1.getText('c').toString() === c2.getText('c').toString()) {
      converged++;
    }
  }

  const rate = (converged / trials) * 100;
  results.push({
    name: 'Convergence Rate',
    metrics: {
      trials,
      converged,
      rate: `${rate.toFixed(2)}%`,
    },
  });
}

// ─── Benchmark 2: Sync Latency ───
function benchmarkSyncLatency() {
  const iterations = 500;
  const latencies: number[] = [];

  for (let i = 0; i < iterations; i++) {
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();
    doc1.getText('c').insert(0, 'A'.repeat(100));
    Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc1));

    // Add more edits
    doc1.getText('c').insert(50, 'INSERTED_TEXT');

    const start = performance.now();
    syncDocs(doc1, doc2);
    const elapsed = performance.now() - start;
    latencies.push(elapsed);
  }

  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p50 = latencies[Math.floor(latencies.length * 0.5)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const p99 = latencies[Math.floor(latencies.length * 0.99)];

  results.push({
    name: 'Sync Latency',
    metrics: {
      iterations,
      avg_ms: avg.toFixed(4),
      p50_ms: p50.toFixed(4),
      p95_ms: p95.toFixed(4),
      p99_ms: p99.toFixed(4),
    },
  });
}

// ─── Benchmark 3: Reconnect Time ───
function benchmarkReconnectTime() {
  const iterations = 200;
  const times: number[] = [];

  for (let i = 0; i < iterations; i++) {
    // Simulate: create two docs, make many offline edits, then reconnect
    const origin = new Y.Doc();
    origin.getText('c').insert(0, 'Base document content for testing. '.repeat(10));

    const c1 = new Y.Doc();
    const c2 = new Y.Doc();
    Y.applyUpdate(c1, Y.encodeStateAsUpdate(origin));
    Y.applyUpdate(c2, Y.encodeStateAsUpdate(origin));

    // Simulate offline edits (50 per client)
    for (let j = 0; j < 50; j++) {
      const len1 = c1.getText('c').toString().length;
      const len2 = c2.getText('c').toString().length;
      c1.getText('c').insert(Math.floor(Math.random() * len1), `X${j}`);
      c2.getText('c').insert(Math.floor(Math.random() * len2), `Y${j}`);
    }

    const start = performance.now();
    syncDocs(c1, c2);
    const elapsed = performance.now() - start;
    times.push(elapsed);
  }

  times.sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;

  results.push({
    name: 'Reconnect Time (50 offline edits each)',
    metrics: {
      iterations,
      avg_ms: avg.toFixed(4),
      p50_ms: times[Math.floor(times.length * 0.5)].toFixed(4),
      p95_ms: times[Math.floor(times.length * 0.95)].toFixed(4),
      max_ms: times[times.length - 1].toFixed(4),
    },
  });
}

// ─── Benchmark 4: Network Traffic ───
function benchmarkNetworkTraffic() {
  const docSizes = [10, 100, 500, 1000, 5000];
  const trafficResults: Record<string, string> = {};

  for (const size of docSizes) {
    const doc1 = new Y.Doc();
    doc1.getText('c').insert(0, 'A'.repeat(size));

    const doc2 = new Y.Doc();
    Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc1));

    // Add small edit
    doc1.getText('c').insert(Math.floor(size / 2), 'EDIT');

    const { bytesTransferred } = syncDocs(doc1, doc2);
    trafficResults[`doc_${size}_chars`] = formatBytes(bytesTransferred);
  }

  results.push({
    name: 'Network Traffic (sync after small edit)',
    metrics: trafficResults,
  });

  // Full state size measurement
  const fullStateResults: Record<string, string> = {};
  for (const size of docSizes) {
    const doc = new Y.Doc();
    doc.getText('c').insert(0, 'A'.repeat(size));
    const state = Y.encodeStateAsUpdate(doc);
    fullStateResults[`doc_${size}_chars`] = formatBytes(state.byteLength);
  }

  results.push({
    name: 'Full State Size',
    metrics: fullStateResults,
  });
}

// ─── Benchmark 5: Throughput ───
function benchmarkThroughput() {
  const doc = new Y.Doc();
  const text = doc.getText('c');

  const opCounts = [1000, 5000, 10000];

  for (const count of opCounts) {
    const freshDoc = new Y.Doc();
    const freshText = freshDoc.getText('c');

    const start = performance.now();
    for (let i = 0; i < count; i++) {
      const len = freshText.toString().length;
      const pos = len > 0 ? Math.floor(Math.random() * len) : 0;
      if (Math.random() > 0.3 || len === 0) {
        freshText.insert(pos, `op${i}`);
      } else {
        const dLen = Math.min(2, len - pos);
        if (dLen > 0) freshText.delete(pos, dLen);
      }
    }
    const elapsed = performance.now() - start;
    const opsPerSec = Math.round(count / (elapsed / 1000));

    results.push({
      name: `Throughput (${count} ops)`,
      metrics: {
        total_ops: count,
        time_ms: elapsed.toFixed(2),
        ops_per_sec: opsPerSec,
        final_doc_size: freshText.toString().length,
      },
    });
  }
}

// ─── Benchmark 6: Memory Usage ───
function benchmarkMemory() {
  const before = process.memoryUsage();

  const docs: Y.Doc[] = [];
  for (let i = 0; i < 100; i++) {
    const doc = new Y.Doc();
    doc.getText('c').insert(0, 'A'.repeat(1000));
    // Add 100 edits each
    for (let j = 0; j < 100; j++) {
      const len = doc.getText('c').toString().length;
      doc.getText('c').insert(Math.floor(Math.random() * len), `E${j}`);
    }
    docs.push(doc);
  }

  const after = process.memoryUsage();

  results.push({
    name: 'Memory Usage (100 docs × 100 edits)',
    metrics: {
      heap_used_before: formatBytes(before.heapUsed),
      heap_used_after: formatBytes(after.heapUsed),
      heap_delta: formatBytes(after.heapUsed - before.heapUsed),
      rss_delta: formatBytes(after.rss - before.rss),
      external_delta: formatBytes(after.external - before.external),
    },
  });

  // Cleanup
  docs.forEach((d) => d.destroy());
}

// ─── Run All Benchmarks ───
console.log('═══════════════════════════════════════════════════');
console.log('  CRDT Benchmark Suite — Yjs Performance Metrics  ');
console.log('═══════════════════════════════════════════════════');
console.log();

benchmarkConvergenceRate();
benchmarkSyncLatency();
benchmarkReconnectTime();
benchmarkNetworkTraffic();
benchmarkThroughput();
benchmarkMemory();

console.log();
for (const r of results) {
  console.log(`┌─ ${r.name}`);
  for (const [key, value] of Object.entries(r.metrics)) {
    console.log(`│  ${key}: ${value}`);
  }
  console.log('└────────────────────────────────────');
}

console.log();
console.log('═══════════════════════════════════════════════════');
console.log('  All benchmarks completed successfully!');
console.log('═══════════════════════════════════════════════════');

