# Concurrent rich-text editing benchmark

Generated: 2026-12-08T10:36:27.716Z
Source: b787cde605b05a059fab833bc7abe3c93ec60709 (dirty=true)
Hardware: 13th Gen Intel(R) Core(TM) i7-1370P; 20 logical CPUs; 33759584256 bytes RAM
Transport: loopback WebSocket; no network shaping
Environment: v22.14.0, win32-x64
Workload: 3 trials per client count; one warm-up edit per client; 5000 ms measured window at 100 target edits/s.

## Summary across trials

| Clients | Trials | Edits/trial | Peer latency p50/p95/p99 (ms) | All peers p95/p99 (ms) | Delivered ops/s median (min–max) | Max scheduler p95 lag (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 3 | 500 | 2.2 / 4.9 / 8.6 | 5.8 / 10.9 | 100.0 (100.0–100.0) | 12.6 |
| 50 | 3 | 500 | 3.8 / 10.6 / 15.5 | 14.2 / 20.3 | 100.0 (100.0–100.0) | 11.7 |
| 100 | 3 | 500 | 8.5 / 53.3 / 88.4 | 85.2 / 117.4 | 98.8 (98.6–100.0) | 45.3 |

## Individual trials

| Clients | Trial | Submitted in window | Completed in window | Delivered ops/s | Peer p95 (ms) | All peers p95 (ms) | Drain (ms) | Messages out | Bytes out |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1 | 500 | 500 | 100.0 | 6.9 | 8.2 | 0.0 | 5500 | 555780 |
| 10 | 2 | 500 | 500 | 100.0 | 4.0 | 4.6 | 0.0 | 5500 | 555780 |
| 10 | 3 | 500 | 500 | 100.0 | 3.3 | 3.7 | 0.0 | 5500 | 554500 |
| 50 | 1 | 500 | 500 | 100.0 | 13.0 | 17.6 | 0.0 | 25500 | 2696350 |
| 50 | 2 | 500 | 500 | 100.0 | 8.2 | 11.2 | 0.0 | 25500 | 2691850 |
| 50 | 3 | 500 | 500 | 100.0 | 9.8 | 12.8 | 0.0 | 25500 | 2698800 |
| 100 | 1 | 500 | 494 | 98.8 | 56.8 | 88.9 | 53.6 | 50500 | 5416000 |
| 100 | 2 | 500 | 493 | 98.6 | 68.4 | 102.3 | 30.8 | 50500 | 5414400 |
| 100 | 3 | 500 | 500 | 100.0 | 21.7 | 31.9 | 0.0 | 50500 | 5415900 |

Latency: Monotonic time from before the local transaction to the marker being applied in a remote Y.Doc; p50/p95/p99 pool receiver samples from all trials.
Throughput: Edits received by every other client before the end of the fixed measurement window, divided by window duration. Warm-up edits are excluded.
Limitations: Simulated WebSocket clients share one Node process and clock. Marker writes add instrumentation traffic; browser rendering and geographically distributed clients are not measured.
