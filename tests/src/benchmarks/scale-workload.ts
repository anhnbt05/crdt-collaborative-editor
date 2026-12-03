import * as Y from 'yjs';
import { firstParagraphText, normalizedRichDocument, seedRichDocument } from '../crdt-structure';
import { closeProviders, providerFor, readMetrics, waitForSynced } from './runtime';

const MARKER_MAP = 'benchmarkOperations';
const DELIVERY_TIMEOUT_MS = 60000;

export interface ScaleConfig {
  clientCounts: number[];
  trials: number;
  durationMs: number;
  targetOpsPerSecond: number;
}

export interface ScaleTrialMetrics {
  clients: number;
  trial: number;
  warmup_operations: number;
  measured_operations: number;
  connection_p50_ms: number;
  connection_p95_ms: number;
  all_connected_ms: number;
  window_ms: number;
  target_ops_per_sec: number;
  submitted_in_window: number;
  completed_in_window: number;
  submitted_ops_per_sec: number;
  delivered_ops_per_sec: number;
  scheduler_p95_lag_ms: number;
  receiver_latency_p50_ms: number;
  receiver_latency_p95_ms: number;
  receiver_latency_p99_ms: number;
  all_peers_latency_p50_ms: number;
  all_peers_latency_p95_ms: number;
  all_peers_latency_p99_ms: number;
  drain_ms: number;
  delivery_rate_percent: number;
  messages_in: number;
  messages_out: number;
  bytes_in: number;
  bytes_out: number;
}

export interface ScaleTrialRun {
  metrics: ScaleTrialMetrics;
  receiverLatencies: number[];
  allPeersLatencies: number[];
}

export function percentile(values: number[], fraction: number): number {
  if (values.length === 0) throw new Error('Cannot calculate a percentile without samples');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

interface Operation {
  source: number;
  startedAt: number;
  receivedBy: Set<number>;
  completedAt?: number;
}

export class DeliveryRecorder {
  private readonly operations = new Map<string, Operation>();
  private readonly detach: Array<() => void> = [];
  private onCompletion?: () => void;
  readonly receiverLatencies: number[] = [];
  readonly allPeersLatencies: number[] = [];

  constructor(docs: Y.Doc[]) {
    docs.forEach((doc, receiver) => {
      const markers = doc.getMap<number>(MARKER_MAP);
      const onChange = (event: Y.YMapEvent<number>) => {
        const receivedAt = performance.now();
        for (const id of event.keysChanged) {
          const operation = this.operations.get(id);
          if (!operation || operation.source === receiver || operation.receivedBy.has(receiver)) continue;
          operation.receivedBy.add(receiver);
          this.receiverLatencies.push(receivedAt - operation.startedAt);
          if (operation.receivedBy.size === docs.length - 1) {
            operation.completedAt = receivedAt;
            this.allPeersLatencies.push(receivedAt - operation.startedAt);
            this.onCompletion?.();
          }
        }
      };
      markers.observe(onChange);
      this.detach.push(() => markers.unobserve(onChange));
    });
  }

  start(id: string, source: number, startedAt: number): void {
    this.operations.set(id, { source, startedAt, receivedBy: new Set() });
  }

  startedInWindow(windowEnd: number): number {
    return [...this.operations.values()].filter((operation) => operation.startedAt <= windowEnd).length;
  }

  completedInWindow(windowEnd: number): number {
    return [...this.operations.values()].filter((operation) =>
      operation.completedAt !== undefined && operation.completedAt <= windowEnd,
    ).length;
  }

  drainAfter(windowEnd: number): number {
    return Math.max(0, ...[...this.operations.values()].map((operation) => (operation.completedAt ?? windowEnd) - windowEnd));
  }

  async waitForAll(timeoutMs = DELIVERY_TIMEOUT_MS): Promise<void> {
    const complete = () => this.allPeersLatencies.length === this.operations.size;
    if (complete()) return;
    await new Promise<void>((resolveDone, rejectDone) => {
      const timer = setTimeout(() => {
        this.onCompletion = undefined;
        rejectDone(new Error(`Timed out after ${timeoutMs} ms: ${this.allPeersLatencies.length}/${this.operations.size} edits reached all peers`));
      }, timeoutMs);
      this.onCompletion = () => {
        if (!complete()) return;
        clearTimeout(timer);
        this.onCompletion = undefined;
        resolveDone();
      };
      this.onCompletion();
    });
  }

  close(): void {
    this.onCompletion = undefined;
    this.detach.forEach((detach) => detach());
  }
}

function applyRichTextEdit(doc: Y.Doc, id: string, source: number, sequence: number): void {
  const text = firstParagraphText(doc);
  const token = `[${id}]`;
  const mark = sequence % 3 === 0 ? { bold: true }
    : sequence % 3 === 1 ? { italic: true }
      : { fontSize: { size: 18 } };
  doc.transact(() => {
    const position = text.length;
    text.insert(position, token);
    text.format(position, token.length, mark);
    doc.getMap<number>(MARKER_MAP).set(id, source);
  });
}

function waitForMarkerCount(docs: Y.Doc[], expected: number): Promise<void> {
  if (docs.every((doc) => doc.getMap(MARKER_MAP).size === expected)) return Promise.resolve();
  return new Promise((resolveDone, rejectDone) => {
    const maps = docs.map((doc) => doc.getMap(MARKER_MAP));
    const cleanup = () => {
      clearTimeout(timer);
      maps.forEach((map) => map.unobserve(onChange));
    };
    const onChange = () => {
      if (maps.every((map) => map.size === expected)) {
        cleanup();
        resolveDone();
      }
    };
    const timer = setTimeout(() => {
      cleanup();
      rejectDone(new Error(`Warm-up did not reach all ${docs.length} clients`));
    }, DELIVERY_TIMEOUT_MS);
    maps.forEach((map) => map.observe(onChange));
    onChange();
  });
}

function assertConverged(docs: Y.Doc[]): void {
  const expected = normalizedRichDocument(docs[0]);
  if (!docs.every((doc) => normalizedRichDocument(doc) === expected)) {
    throw new Error('Rich-text replicas differ after all edit markers were delivered');
  }
}

export async function runScaleTrial(serverUrl: string, clients: number, trial: number, config: ScaleConfig): Promise<ScaleTrialRun> {
  const seed = new Y.Doc();
  seedRichDocument(seed, [{ text: 'Shared rich-text document: ' }]);
  const baseline = Y.encodeStateAsUpdate(seed);
  seed.destroy();
  const docs = Array.from({ length: clients }, () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, baseline);
    return doc;
  });
  const documentName = `scale-${clients}-${trial}-${Date.now()}`;
  const connectStarted = performance.now();
  const providers: Array<ReturnType<typeof providerFor>> = [];
  let recorder: DeliveryRecorder | undefined;
  try {
    docs.forEach((doc) => providers.push(providerFor(serverUrl, documentName, doc)));
    const connectionTimes = await Promise.all(providers.map(async (provider) => {
      await waitForSynced(provider, 30000);
      return performance.now() - connectStarted;
    }));
    const allConnectedMs = performance.now() - connectStarted;

    docs.forEach((doc, source) => applyRichTextEdit(doc, `warmup-${source}`, source, source));
    await waitForMarkerCount(docs, clients);
    assertConverged(docs);

    recorder = new DeliveryRecorder(docs);
    const before = await readMetrics(serverUrl);
    const count = Math.floor(config.targetOpsPerSecond * config.durationMs / 1000);
    const intervalMs = 1000 / config.targetOpsPerSecond;
    const windowStarted = performance.now();
    const windowEnd = windowStarted + config.durationMs;
    const scheduleLags: number[] = [];

    for (let index = 0; index < count; index += 1) {
      const intendedAt = windowStarted + index * intervalMs;
      const delay = intendedAt - performance.now();
      if (delay > 0) await new Promise<void>((done) => setTimeout(done, delay));
      const startedAt = performance.now();
      scheduleLags.push(Math.max(0, startedAt - intendedAt));
      const source = index % clients;
      const id = `measured-${trial}-${index}`;
      recorder.start(id, source, startedAt);
      applyRichTextEdit(docs[source], id, source, index);
    }

    await recorder.waitForAll();
    assertConverged(docs);
    const after = await readMetrics(serverUrl);
    const submitted = recorder.startedInWindow(windowEnd);
    const completed = recorder.completedInWindow(windowEnd);
    const windowSeconds = config.durationMs / 1000;
    const receiverLatencies = recorder.receiverLatencies;
    const allPeersLatencies = recorder.allPeersLatencies;
    if (receiverLatencies.length !== count * (clients - 1)) {
      throw new Error('Missing per-peer delivery samples');
    }
    return {
      metrics: {
        clients,
        trial,
        warmup_operations: clients,
        measured_operations: count,
        connection_p50_ms: percentile(connectionTimes, 0.5),
        connection_p95_ms: percentile(connectionTimes, 0.95),
        all_connected_ms: allConnectedMs,
        window_ms: config.durationMs,
        target_ops_per_sec: config.targetOpsPerSecond,
        submitted_in_window: submitted,
        completed_in_window: completed,
        submitted_ops_per_sec: submitted / windowSeconds,
        delivered_ops_per_sec: completed / windowSeconds,
        scheduler_p95_lag_ms: percentile(scheduleLags, 0.95),
        receiver_latency_p50_ms: percentile(receiverLatencies, 0.5),
        receiver_latency_p95_ms: percentile(receiverLatencies, 0.95),
        receiver_latency_p99_ms: percentile(receiverLatencies, 0.99),
        all_peers_latency_p50_ms: percentile(allPeersLatencies, 0.5),
        all_peers_latency_p95_ms: percentile(allPeersLatencies, 0.95),
        all_peers_latency_p99_ms: percentile(allPeersLatencies, 0.99),
        drain_ms: recorder.drainAfter(windowEnd),
        delivery_rate_percent: allPeersLatencies.length / count * 100,
        messages_in: after.messagesIn - before.messagesIn,
        messages_out: after.messagesOut - before.messagesOut,
        bytes_in: after.totalBytesIn - before.totalBytesIn,
        bytes_out: after.totalBytesOut - before.totalBytesOut,
      },
      receiverLatencies,
      allPeersLatencies,
    };
  } finally {
    recorder?.close();
    await closeProviders(providers);
    docs.forEach((doc) => doc.destroy());
  }
}
