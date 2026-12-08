# Reproducible benchmarks

Run these commands from the repository root on an isolated host you control:

```bash
pnpm install --frozen-lockfile
pnpm test:benchmark
pnpm test:benchmark:scale
```

The harness launches its own loopback Hocuspocus process with a temporary data directory. Do not redirect a load test at the public demo. Generated JSON/Markdown and failure artifacts live in `tests/reports/` (gitignored). Curated actual results can be preserved under `docs/reports/` with source/environment identity and limitations.

## What is measured

- Convergence compares normalized rich-document structure, node attributes, text and formatting runs after sufficient updates. It does not compare only text length or serialized update bytes.
- Source-to-destination latency is monotonic time from mutation to normalized equality of the destination `Y.Doc`, using update events rather than polling. It excludes browser rendering.
- Reconnect latency runs both reconnects concurrently after independent offline edits and waits for actual normalized convergence.
- Traffic uses server transport counters over a defined workload; it is not a per-document public-dashboard metric.
- Throughput distinguishes source mutation speed from destination convergence. Retained memory/load measurements run in an isolated process with explicit GC when supported.
- Quality cases cover concurrent insert/delete, interleaving, formatting, duplicate/reordered delivery and offline recovery. Reports keep expected/actual structures, seeds and reproduction details.
- Scale tests use 10/50/100 simulated clients by default, three trials each, a 5-second measurement window and 100 target application edits/s. One edit inserts/formats a token and updates a delivery marker. Peer samples measure each receiver; all-peer latency and delivered throughput require every receiver to apply an edit. A final drain verifies delivery after the fixed window.

Control the standard suite with `BENCHMARK_TRIALS` (15 by default), `BENCHMARK_WARMUP` (2) and `BENCHMARK_STRESS=1` for the larger operation matrix. Scale controls are `BENCHMARK_SCALE_CLIENTS`, `BENCHMARK_SCALE_TRIALS`, `BENCHMARK_SCALE_DURATION_MS` and `BENCHMARK_SCALE_RATE`. Set environment variables using your shell; PowerShell uses `$env:NAME='value'`, Bash uses `NAME=value command`.

Each new report records the source commit plus dirty state, CPU model/count, total memory, OS/Node version, transport and workload. The standard suite also records Yjs/Hocuspocus versions. Keep the lockfile, raw JSON, run configuration and randomized failure trace alongside any published interpretation. Run on a quiet dedicated machine when comparing performance across versions.

## Local observation on 2026-12-08

Measured on Windows x64, Node v22.14.0, Intel i7-1370P (20 logical CPUs), approximately 31.4 GiB system RAM, Yjs 13.6.33 and Hocuspocus 2.15.3. This was a **modified checkout based on `b787cde605b05a059fab833bc7abe3c93ec60709`**, explicitly recorded as `dirty: true`, not a clean release artifact. Other local verification processes were running during part of this measurement, so host contention may influence timings.

Raw records: [standard JSON](reports/2026-12-08-local/benchmark-report.json), [standard report](reports/2026-12-08-local/benchmark-report.md), [scale JSON](reports/2026-12-08-local/scale-report.json), [scale report](reports/2026-12-08-local/scale-report.md).

| Standard measurement | Result |
| --- | --- |
| Networked normalized convergence | 15/15 measured trials |
| Source-to-destination latency p50 / p95 | 0.692 / 1.037 ms |
| Reconnect-to-convergence p50 / p95 | 3.472 / 4.432 ms |
| Content-quality cases | 15/15 passed |

| Clients | Trials | Peer latency p50 / p95 (ms) | All-peers p95 (ms) | Delivered edits/s median | Final delivery |
| --- | --- | --- | --- | --- | --- |
| 10 | 3 | 2.24 / 4.93 | 5.84 | 100.0 | 100% |
| 50 | 3 | 3.79 / 10.56 | 14.19 | 100.0 | 100% |
| 100 | 3 | 8.47 / 53.31 | 85.21 | 98.8 | 100% |

The 100-client workload shows greater latency and scheduler lag while still completing delivery after draining. Final delivery is separate from work completed within the fixed measurement window; do not call it 100 edits/s at every scale.

## Interpretation limits

These clients share a Node process and monotonic clock on loopback. Marker traffic adds overhead; browser layout, Internet latency, packet loss, Azure VM sizing, TLS proxy overhead and geographically distributed replicas are not measured. Repeated trials do not turn a single host into a distributed deployment experiment.

Convergence is not complete preservation of human intention. Yjs is the CRDT engine; content interleaving and formatting outcomes remain qualitative observations where no universal desired result exists. Do not claim a new CRDT, production capacity, an SLA, or resolution of every editing conflict from these numbers. Re-run the clean release commit on an isolated host before using the results for a release comparison.
