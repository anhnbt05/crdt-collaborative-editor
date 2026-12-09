import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { percentile, ScaleConfig, ScaleTrialRun } from './scale-workload';
import { sourceEnvironment } from './environment';

interface ScaleSummary {
  clients: number;
  trials: number;
  measured_operations_per_trial: number;
  peer_delivery_samples: number;
  receiver_latency_p50_ms: number;
  receiver_latency_p95_ms: number;
  receiver_latency_p99_ms: number;
  all_peers_latency_p50_ms: number;
  all_peers_latency_p95_ms: number;
  all_peers_latency_p99_ms: number;
  delivered_throughput_median_ops_per_sec: number;
  delivered_throughput_min_ops_per_sec: number;
  delivered_throughput_max_ops_per_sec: number;
  scheduler_p95_lag_max_ms: number;
  delivery_rate_percent: number;
}

function summarize(clients: number, runs: ScaleTrialRun[]): ScaleSummary {
  const receiver = runs.flatMap((run) => run.receiverLatencies);
  const allPeers = runs.flatMap((run) => run.allPeersLatencies);
  const throughput = runs.map((run) => run.metrics.delivered_ops_per_sec);
  return {
    clients,
    trials: runs.length,
    measured_operations_per_trial: runs[0].metrics.measured_operations,
    peer_delivery_samples: receiver.length,
    receiver_latency_p50_ms: percentile(receiver, 0.5),
    receiver_latency_p95_ms: percentile(receiver, 0.95),
    receiver_latency_p99_ms: percentile(receiver, 0.99),
    all_peers_latency_p50_ms: percentile(allPeers, 0.5),
    all_peers_latency_p95_ms: percentile(allPeers, 0.95),
    all_peers_latency_p99_ms: percentile(allPeers, 0.99),
    delivered_throughput_median_ops_per_sec: percentile(throughput, 0.5),
    delivered_throughput_min_ops_per_sec: Math.min(...throughput),
    delivered_throughput_max_ops_per_sec: Math.max(...throughput),
    scheduler_p95_lag_max_ms: Math.max(...runs.map((run) => run.metrics.scheduler_p95_lag_ms)),
    delivery_rate_percent: Math.min(...runs.map((run) => run.metrics.delivery_rate_percent)),
  };
}

export function writeScaleReport(config: ScaleConfig, runs: ScaleTrialRun[]): string {
  const summaries = config.clientCounts.map((clients) =>
    summarize(clients, runs.filter((run) => run.metrics.clients === clients)),
  );
  const report = {
    metadata: {
      source: sourceEnvironment(),
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      config,
      operationDefinition: 'One application edit atomically inserts and formats one token and writes a Y.Map delivery marker. It contains two rich-text mutations.',
      latencyDefinition: 'Monotonic time from before the local transaction to the marker being applied in a remote Y.Doc; p50/p95/p99 pool receiver samples from all trials.',
      throughputDefinition: 'Edits received by every other client before the end of the fixed measurement window, divided by window duration. Warm-up edits are excluded.',
      limitation: 'Simulated WebSocket clients share one Node process and clock. Marker writes add instrumentation traffic; browser rendering and geographically distributed clients are not measured.',
    },
    summaries,
    trials: runs.map((run) => run.metrics),
  };

  const directory = resolve(process.cwd(), 'reports');
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'scale-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const lines = [
    '# Concurrent rich-text editing benchmark',
    '',
    `Generated: ${report.metadata.generatedAt}`,
    `Source: ${report.metadata.source.commit ?? 'unknown'} (dirty=${report.metadata.source.dirty ?? 'unknown'})`,
    `Hardware: ${report.metadata.source.cpuModel}; ${report.metadata.source.logicalCpuCount} logical CPUs; ${report.metadata.source.systemMemoryBytes} bytes RAM`,
    `Transport: ${report.metadata.source.transport}`,
    `Environment: ${report.metadata.node}, ${report.metadata.platform}`,
    `Workload: ${config.trials} trials per client count; one warm-up edit per client; ${config.durationMs} ms measured window at ${config.targetOpsPerSecond} target edits/s.`,
    '',
    '## Summary across trials',
    '',
    '| Clients | Trials | Edits/trial | Peer latency p50/p95/p99 (ms) | All peers p95/p99 (ms) | Delivered ops/s median (min–max) | Max scheduler p95 lag (ms) |',
    '|---:|---:|---:|---:|---:|---:|---:|',
    ...summaries.map((item) =>
      `| ${item.clients} | ${item.trials} | ${item.measured_operations_per_trial} | ${item.receiver_latency_p50_ms.toFixed(1)} / ${item.receiver_latency_p95_ms.toFixed(1)} / ${item.receiver_latency_p99_ms.toFixed(1)} | ${item.all_peers_latency_p95_ms.toFixed(1)} / ${item.all_peers_latency_p99_ms.toFixed(1)} | ${item.delivered_throughput_median_ops_per_sec.toFixed(1)} (${item.delivered_throughput_min_ops_per_sec.toFixed(1)}–${item.delivered_throughput_max_ops_per_sec.toFixed(1)}) | ${item.scheduler_p95_lag_max_ms.toFixed(1)} |`,
    ),
    '',
    '## Individual trials',
    '',
    '| Clients | Trial | Submitted in window | Completed in window | Delivered ops/s | Peer p95 (ms) | All peers p95 (ms) | Drain (ms) | Messages out | Bytes out |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...report.trials.map((item) =>
      `| ${item.clients} | ${item.trial} | ${item.submitted_in_window} | ${item.completed_in_window} | ${item.delivered_ops_per_sec.toFixed(1)} | ${item.receiver_latency_p95_ms.toFixed(1)} | ${item.all_peers_latency_p95_ms.toFixed(1)} | ${item.drain_ms.toFixed(1)} | ${item.messages_out} | ${item.bytes_out} |`,
    ),
    '',
    `Latency: ${report.metadata.latencyDefinition}`,
    `Throughput: ${report.metadata.throughputDefinition}`,
    `Limitations: ${report.metadata.limitation}`,
  ];
  const path = resolve(directory, 'scale-report.md');
  writeFileSync(path, `${lines.join('\n')}\n`, 'utf8');
  return path;
}
