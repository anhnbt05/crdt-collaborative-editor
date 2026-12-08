# SyncWrite experiment report

Generated: 2026-12-08T10:35:34.897Z
Source: b787cde605b05a059fab833bc7abe3c93ec60709 (dirty=true)
Hardware: 13th Gen Intel(R) Core(TM) i7-1370P; 20 logical CPUs; 33759584256 bytes RAM
Transport: loopback WebSocket; no network shaping
Environment: v22.14.0, win32-x64
Libraries: Yjs 13.6.33, Hocuspocus provider 2.15.3, server 2.15.3
Trials: 15 measured (+2 warm-up), stress=false

## Measurements

| Measurement | Scope | Metrics |
|---|---|---|
| Local editing latency (Y.XmlFragment) | 2 warm-up + 15 measured runs; local mutation + normalized state serialization | trials=15.000<br>p50_ms=0.160<br>p95_ms=0.202<br>min_ms=0.139<br>max_ms=0.202 |
| Networked source-to-destination convergence | Event-driven Hocuspocus WebSocket; 2 warm-up + 15 measured runs (zero polling) | trials=15.000<br>p50_ms=0.692<br>p95_ms=1.037<br>min_ms=0.566<br>max_ms=1.037 |
| Networked convergence rate | Measured trials from source-to-destination latency | trials=15.000<br>converged=15.000<br>rate_percent=100.000 |
| Reconnect-to-normalized-convergence | Concurrent Promise.all reconnect (50 offline edits per client; 2 warm-up + 15 measured) | trials=15.000<br>p50_ms=3.472<br>p95_ms=4.432<br>min_ms=2.947<br>max_ms=4.432 |
| Reconnect catch-up traffic | Bytes and WebSocket messages observed by the instrumented Hocuspocus server | trials=15.000<br>p50_messages=22.000<br>p95_messages=22.000<br>p50_bytes_in=794.000<br>p95_bytes_in=810.000<br>p50_bytes_out=1312.000<br>p95_bytes_out=1324.000 |
| Steady-state editing traffic | One live rich-text mutation over WebSocket | elapsed_ms=0.676<br>messages_in=1.000<br>messages_out=3.000<br>bytes_in=70.000<br>bytes_out=174.000 |
| Throughput (append, 1000 ops) | Live WebSocket provider; source write speed vs event-driven destination convergence | operations=1000.000<br>source_write_ms=52.929<br>source_write_ops_per_sec=18893.306<br>destination_convergence_ms=168.099<br>destination_apply_ops_per_sec=5948.886 |
| Throughput (mixed, 1000 ops) | Live WebSocket provider; source write speed vs event-driven destination convergence | operations=1000.000<br>source_write_ms=54.756<br>source_write_ops_per_sec=18262.805<br>destination_convergence_ms=246.741<br>destination_apply_ops_per_sec=4052.839 |
| Memory & Load (append, 2 clients, 1000 ops/client, 100 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=2.000<br>operations_per_client=1000.000<br>initial_chars=100.000<br>final_document_bytes=6298.000<br>encode_ms=2.236<br>parse_ms=1.960<br>heap_used_retained_bytes=9164848.000<br>rss_retained_bytes=86368256.000 |
| Memory & Load (append, 2 clients, 1000 ops/client, 10000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=2.000<br>operations_per_client=1000.000<br>initial_chars=10000.000<br>final_document_bytes=26098.000<br>encode_ms=1.922<br>parse_ms=1.875<br>heap_used_retained_bytes=9204872.000<br>rss_retained_bytes=86089728.000 |
| Memory & Load (append, 3 clients, 1000 ops/client, 100 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=3.000<br>operations_per_client=1000.000<br>initial_chars=100.000<br>final_document_bytes=9447.000<br>encode_ms=2.616<br>parse_ms=2.886<br>heap_used_retained_bytes=9224440.000<br>rss_retained_bytes=86843392.000 |
| Memory & Load (append, 3 clients, 1000 ops/client, 10000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=3.000<br>operations_per_client=1000.000<br>initial_chars=10000.000<br>final_document_bytes=39147.000<br>encode_ms=1.723<br>parse_ms=2.486<br>heap_used_retained_bytes=9285376.000<br>rss_retained_bytes=86765568.000 |
| Memory & Load (append, 5 clients, 1000 ops/client, 100 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=5.000<br>operations_per_client=1000.000<br>initial_chars=100.000<br>final_document_bytes=15745.000<br>encode_ms=4.370<br>parse_ms=2.843<br>heap_used_retained_bytes=9375608.000<br>rss_retained_bytes=88166400.000 |
| Memory & Load (append, 5 clients, 1000 ops/client, 10000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=5.000<br>operations_per_client=1000.000<br>initial_chars=10000.000<br>final_document_bytes=65242.000<br>encode_ms=2.442<br>parse_ms=2.504<br>heap_used_retained_bytes=9439584.000<br>rss_retained_bytes=86880256.000 |
| Memory & Load (mixed, 2 clients, 1000 ops/client, 1000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=2.000<br>operations_per_client=1000.000<br>initial_chars=1000.000<br>final_document_bytes=48813.000<br>encode_ms=8.978<br>parse_ms=16.457<br>heap_used_retained_bytes=10892736.000<br>rss_retained_bytes=89989120.000 |
| Memory & Load (mixed, 5 clients, 1000 ops/client, 1000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=5.000<br>operations_per_client=1000.000<br>initial_chars=1000.000<br>final_document_bytes=118100.000<br>encode_ms=15.473<br>parse_ms=26.396<br>heap_used_retained_bytes=13441368.000<br>rss_retained_bytes=101470208.000 |
| Memory & Load (middle, 2 clients, 1000 ops/client, 1000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=2.000<br>operations_per_client=1000.000<br>initial_chars=1000.000<br>final_document_bytes=36120.000<br>encode_ms=5.633<br>parse_ms=9.629<br>heap_used_retained_bytes=10145696.000<br>rss_retained_bytes=87429120.000 |
| Memory & Load (middle, 5 clients, 1000 ops/client, 1000 chars) | Isolated Node process (--expose-gc); encode/parse load times, state bytes & retained heap/RSS | client_count=5.000<br>operations_per_client=1000.000<br>initial_chars=1000.000<br>final_document_bytes=90300.000<br>encode_ms=10.394<br>parse_ms=22.597<br>heap_used_retained_bytes=11772736.000<br>rss_retained_bytes=90558464.000 |

## Test-case matrix

| Case | Clients | Expected | Actual | Pass | Reproduction |
|---|---:|---|---|---|---|
| 1. Same-position concurrent chunk inserts | 2 | Both chunks retained; order deterministic | abcRIGHTLEFTdef | true | pnpm test:benchmark |
| 2. Same-position char-by-char concurrent inserts | 2 | All 10 chars retained; watch for interleaving | HelloWorld | true | pnpm test:benchmark |
| 3. Overlapping delete and insert | 2 | XYZ retained; deleted span removed -> AXYZEF | AXYZEF | true | pnpm test:benchmark |
| 4. Overlapping range deletions | 2 | Union of deleted ranges removed -> AH | AH | true | pnpm test:benchmark |
| 5. Overlapping bold and italic spans | 2 | bcd=bold, efg=bold+italic, hi=italic | {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"a","marks":{}},{"text":"bcd","marks":{"bold":true}},{"text":"efg","marks":{"bold":true,"italic":true}},{"text":"hi","marks":{"italic":true}},{"text":"j","marks":{}}]}]} | true | pnpm test:benchmark |
| 6. Formatting boundary insertion (Peritext) | 2 | ab=bold, Xcd=plain (or consistent span boundary) | {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"abX","marks":{"bold":true}},{"text":"cd","marks":{}}]}]} | true | pnpm test:benchmark |
| 7. Conflicting bold true/false toggle | 2 | Deterministic LWW per item/clock across replicas | {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"ab","marks":{"bold":true}},{"text":"cdef","marks":{"bold":false}},{"text":"ghij","marks":{}}]}]} | true | pnpm test:benchmark |
| 8. Out-of-order and duplicate updates | 2 | Idempotent convergence matching source state | AXBCD | true | pnpm test:benchmark |
| 9. Multi-round offline partition & reconnect | 2 | All rounds converge with zero lost edits | -R1A-R1B-R2A-R2B-END | true | pnpm test:benchmark |
| 10. Cursor-hop concurrent inserts (interleaving stress) | 2 | All chars retained identically across replicas | 1BY2AX345 | true | pnpm test:benchmark |
| 11. Concurrent replacement of identical word | 2 | Replicas converge; semantic conflict yields concatenated words | The foxdog sleeps | true | pnpm test:benchmark |
| 12. Full text wipe vs concurrent insert | 2 | New insertion "kept " survives full deletion | kept  | true | pnpm test:benchmark |
| 13. Format range overlapping partial delete | 2 | Surviving prefix stays italic -> ForngTarget | {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"Forng","marks":{"italic":true}},{"text":"Target","marks":{}}]}]} | true | pnpm test:benchmark |
| 14. Block heading level + concurrent bold/insert | 2 | Heading level=1 preserved alongside bold/text edits | {"type":"doc","content":[{"type":"paragraph","attrs":{"level":"1"},"content":[{"text":"Chapter","marks":{"bold":true}},{"text":" Title One","marks":{}}]}]} | true | pnpm test:benchmark |
| 15. Unicode/emoji + selective per-user undo | 2 | Undo removes only C1 edit; emoji and C2 Vietnamese text preserved | Xin chào 🚀 Việt Nam | true | pnpm test:benchmark |

## Qualitative observations

- Chunk insert order: "abcRIGHTLEFTdef" — both blocks kept contiguous without intra-word interleaving.
- Char-by-char concurrent insert produced "HelloWorld" (checked whether Yjs kept runs contiguous or interleaved).
- Delete/insert merge produced "AXYZEF": new insertion "XYZ" preserved despite deleted surrounding range.
- Formatting merge produced normalized runs: {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"a","marks":{}},{"text":"bcd","marks":{"bold":true}},{"text":"efg","marks":{"bold":true,"italic":true}},{"text":"hi","marks":{"italic":true}},{"text":"j","marks":{}}]}]}.
- Boundary insertion at bold edge resulted in: {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"abX","marks":{"bold":true}},{"text":"cd","marks":{}}]}]}.
- Same-attribute bold toggle conflict converged deterministically to: {"type":"doc","content":[{"type":"paragraph","attrs":{},"content":[{"text":"ab","marks":{"bold":true}},{"text":"cdef","marks":{"bold":false}},{"text":"ghij","marks":{}}]}]}.
- Cursor-hop concurrent insert produced "1BY2AX345" — all edits retained with exact replica convergence.
- Concurrent word replacement produced "The foxdog sleeps" — illustrates syntactic convergence vs semantic conflict.

Numerical measurements and qualitative merge observations are intentionally reported separately.
