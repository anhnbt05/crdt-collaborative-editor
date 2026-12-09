# Concurrent rich-text editing benchmark

Generated: 2026-12-08T10:43:54.941Z
Source: 9b26fb620f621967c1c535b2cfeb81abfcaf2e0a (dirty=false)
Hardware: 13th Gen Intel(R) Core(TM) i7-1370P; 20 logical CPUs; 33759584256 bytes RAM
Transport: loopback WebSocket; no network shaping
Environment: v22.14.0, win32-x64
Workload: 3 trials per client count; one warm-up edit per client; 5000 ms measured window at 100 target edits/s.

## Summary across trials

| Clients | Trials | Edits/trial | Peer latency p50/p95/p99 (ms) | All peers p95/p99 (ms) | Delivered ops/s median (min–max) | Max scheduler p95 lag (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 3 | 500 | 1.8 / 3.3 / 4.2 | 3.5 / 4.6 | 100.0 (99.8–100.0) | 12.6 |
| 50 | 3 | 500 | 3.5 / 8.3 / 11.2 | 10.8 / 13.6 | 99.8 (99.8–100.0) | 12.4 |
| 100 | 3 | 500 | 5.9 / 18.2 / 25.6 | 26.4 / 32.6 | 99.8 (99.8–100.0) | 13.1 |

## Individual trials

| Clients | Trial | Submitted in window | Completed in window | Delivered ops/s | Peer p95 (ms) | All peers p95 (ms) | Drain (ms) | Messages out | Bytes out |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 500 | 500 | 100.0 | 3.4 | 3.7 | 0.0 | 5500 | 555750 |
| 10 | 2 | 500 | 500 | 100.0 | 3.3 | 3.5 | 0.0 | 5500 | 554130 |
| 10 | 3 | 499 | 499 | 99.8 | 3.1 | 3.4 | 4.2 | 5500 | 554910 |
| 50 | 1 | 500 | 500 | 100.0 | 8.2 | 11.3 | 0.0 | 25500 | 2696900 |
| 50 | 2 | 500 | 499 | 99.8 | 8.8 | 11.2 | 0.6 | 25500 | 2697650 |
| 50 | 3 | 500 | 499 | 99.8 | 7.9 | 9.8 | 2.2 | 25500 | 2696950 |
| 100 | 1 | 500 | 499 | 99.8 | 18.3 | 25.7 | 0.7 | 50500 | 5416300 |
| 100 | 2 | 500 | 499 | 99.8 | 18.7 | 28.2 | 1.0 | 50500 | 5415500 |
| 100 | 3 | 500 | 500 | 100.0 | 17.7 | 24.8 | 0.0 | 50500 | 5414900 |

Latency: Monotonic time from before the local transaction to the marker being applied in a remote Y.Doc; p50/p95/p99 pool receiver samples from all trials.
Throughput: Edits received by every other client before the end of the fixed measurement window, divided by window duration. Warm-up edits are excluded.
Limitations: Simulated WebSocket clients share one Node process and clock. Marker writes add instrumentation traffic; browser rendering and geographically distributed clients are not measured.
