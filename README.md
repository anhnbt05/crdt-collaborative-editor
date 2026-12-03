<div align="center">

# CRDT Collaborative Editor

**A local-first, real-time collaborative rich-text editor built with Yjs, Tiptap, IndexedDB, and Hocuspocus.**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Yjs](https://img.shields.io/badge/CRDT-Yjs_13.6-6F42C1?style=flat-square)](https://docs.yjs.dev/)
[![Hocuspocus](https://img.shields.io/badge/Sync-Hocuspocus_2.13-0F172A?style=flat-square)](https://tiptap.dev/docs/hocuspocus)
[![pnpm](https://img.shields.io/badge/pnpm-10.x-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)

[Architecture](#architecture) · [Features](#features) · [Quick Start](#quick-start) · [Project Structure](#project-structure) · [Testing & Benchmarks](#testing--benchmarks)

</div>

---

## Overview

`crdt-collaborative-editor` is a local-first collaborative rich-text prototype designed to evaluate **Strong Eventual Consistency (SEC)**, offline editing resilience, and synchronization overhead in distributed editing systems.

Every client keeps a full local replica inside the browser (`Y.Doc` + `y-indexeddb`), allowing edits to proceed with zero latency even while disconnected. When connectivity returns, differential state-vector synchronization via WebSockets (`@hocuspocus/provider` ↔ `@hocuspocus/server`) merges concurrent edits automatically without central locking.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Client (React + Vite)"]
    UI["Tiptap / ProseMirror UI"]
    YDoc["Y.Doc (Y.XmlFragment)"]
    IDB["y-indexeddb (Local Storage)"]
    Provider["HocuspocusProvider (WS + Awareness)"]
    UI <--> YDoc
    YDoc <--> IDB
    YDoc <--> Provider
  end

  subgraph Server["Backend (Hocuspocus Server :1234)"]
    WS["WebSocket Sync & Awareness"]
    Mem["File-backed Yjs state"]
    Hist["Snapshot History (/api/history)"]
    WS <--> Mem
    Mem --> Hist
  end

  Provider <-->|"WebSocket Delta Sync"| WS
```

### Sync Lifecycle

1. **Local Read/Write First** — On load, `IndexeddbPersistence` hydrates `Y.Doc` immediately from browser storage so offline state survives page reloads.
2. **Real-Time Delta Sync** — Active sessions exchange compact binary updates and Awareness states (remote cursors, user names, colors) over WebSocket. The client uses its current host on port `1234` by default; set `VITE_COLLABORATION_URL` when the server has a different address. The server binds to `127.0.0.1` by default; set `CRDT_ADDRESS` when it must accept external connections.
3. **Offline & Reconnect** — Disconnecting detaches the WebSocket provider while local edits continue committing to IndexedDB; reconnecting exchanges state vectors to fetch and merge only missing updates.

---

## Features

| Capability | Implementation |
| :--- | :--- |
| **Rich-Text Editing** | Insert, delete, **Bold**, *Italic*, Headings (`H1`, `H2`), Bullet & Ordered Lists, and shared left/center/right/justify paragraph alignment via Tiptap v2 + ProseMirror |
| **Document Outline** | Live Table of Contents sidebar auto-extracted from `H1`/`H2` headings with click-to-jump navigation |
| **Conflict-Free Merging** | Decentralized `Y.Doc` (`Y.XmlFragment`) guaranteeing replica convergence across concurrent, out-of-order, and duplicate updates |
| **Local-First Persistence** | Browser `y-indexeddb` plus server file-backed Yjs state keyed by document name |
| **Live Presence & Cursors** | Real-time remote carets, author labels, inline user renaming, and collaborator avatar stack via Yjs Awareness |
| **Collaborative Undo / Redo** | Per-user undo/redo stack (`y-prosemirror` `yUndoPlugin`) with `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` |
| **Offline Simulation** | One-click disconnect/reconnect controls in the status bar with live sync & browser network indicators |
| **Curated Themes** | 6 self-contained themes (`Light`, `Retro`, `Pastel`, `Dracula`, `Dim`, `Sunset`) persisted in `localStorage` |
| **Custom Typography** | Document-wide font synchronized through Yjs, plus shared rich-text font size controls (12–24 px) |
| **Snapshot History** | Durable versions for text and document-font changes, with contributor names, ten-minute groups, rich-text preview, and restore |
| **Data Ownership** | Local Markdown download, including while disconnected |

Markdown has no standard block-alignment syntax, so alignment is retained in the collaborative document and version history but omitted from Markdown downloads.

---

## Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 5, `lucide-react` | Application shell, theme system, toolbar, and status bar |
| **Editor Engine** | Tiptap v2 (`@tiptap/react`, `StarterKit`, `TextAlign`) | Rich-text editing schema and ProseMirror bindings |
| **CRDT Core** | `yjs`, `y-prosemirror` | Distributed state model and per-user undo manager |
| **Local Storage** | `y-indexeddb` | Offline snapshot and incremental update persistence |
| **Sync Backend** | `@hocuspocus/server`, `@hocuspocus/provider` | WebSocket relay, document lifecycle hooks, and awareness |
| **Verification** | Vitest, `fast-check`, Playwright | Deterministic unit tests, property-based fuzzing, and multi-tab E2E |

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20`
- **pnpm** `>= 10` (`corepack enable` if not installed globally)

### 1. Install Dependencies

```bash
pnpm install
```

### 2. Run Client & Server Together

```bash
pnpm dev
```

This starts both services in parallel:

- **Client**: `http://127.0.0.1:5173`
- **Hocuspocus Server**: `ws://localhost:1234` (with `/api/*` proxied automatically from Vite in dev)

### 3. Test Multi-User Collaboration

Open two browser tabs pointing to the same document (`doc`) with different identities (`user`):

```text
http://127.0.0.1:5173/?user=Alice&doc=demo
http://127.0.0.1:5173/?user=Bob&doc=demo
```

Or click **Chia sẻ** in the top bar to copy a shareable room link.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Start both `server` and `client` in parallel |
| `pnpm dev:server` | Start Hocuspocus server only (`tsx watch`) |
| `pnpm dev:client` | Start Vite dev server only |
| `pnpm build` | Type-check and build the client production bundle |
| `pnpm test:unit` | Run Vitest unit & `fast-check` property-based tests |
| `pnpm test:e2e` | Run Playwright Chromium E2E test suite |
| `pnpm test:benchmark` | Run live WebSocket benchmarks and write JSON/Markdown reports |
| `pnpm test:benchmark:scale` | Compare 10, 50, and 100 concurrent rich-text clients |

---

## Project Structure

```text
crdt-collaborative-editor/
├── client/                         # React + Tiptap web client
│   ├── src/
│   │   ├── components/             # Editor, Toolbar, StatusBar, HistoryPanel, OutlinePanel, FontPicker
│   │   ├── hooks/                  # useCollaboration, useDocumentFont, useConnectionStatus, useEditorStats
│   │   ├── extensions/fontSize.ts  # Shared rich-text font size mark
│   │   ├── document/fonts.ts       # Shared document font catalog
│   │   ├── styles/                 # CSS design tokens (tokens.css) & editor layout styles
│   │   ├── utils/markdown.ts       # Local Markdown export
│   │   └── theme/                  # Personal theme registry & ThemeProvider context
│   └── vite.config.ts              # Vite config + /api proxy to Hocuspocus
├── server/                         # Hocuspocus WebSocket & snapshot server
│   └── src/
│       ├── index.ts                # Server entry point and metrics timer
│       ├── createServer.ts         # Hocuspocus hooks, routes, and transport metrics
│       ├── persistence.ts          # Atomic file-backed Yjs state storage
│       ├── restore.ts              # CRDT transaction for content and font restoration
│       ├── documentSettings.ts     # Document-wide settings stored in Yjs
│       ├── historyContent.ts       # Content hashing, author names, safe preview HTML
│       ├── versionHistory.ts       # Change tracking and version workflow
│       └── history.ts              # File-backed version history (max 200 per document)
├── tests/                          # Automated verification & benchmarks
│   ├── src/
│   │   ├── crdt-convergence.test.ts
│   │   ├── crdt-structure.ts
│   │   ├── indexeddb-persistence.test.ts
│   │   ├── server-persistence.test.ts
│   │   ├── property-based.test.ts
│   │   ├── history.test.ts
│   │   ├── scale-benchmark.test.ts
│   │   └── benchmarks/
│   │       ├── convergence-benchmark.ts # Entry point and orchestration
│   │       ├── scale-benchmark.ts   # 10/50/100-client rich-text workload
│   │       ├── scale-workload.ts    # Paced edits and per-client delivery timing
│   │       ├── scale-report.ts      # Trial summaries and scale reports
│   │       ├── runtime.ts           # Isolated server, providers, event-driven waits
│   │       ├── measurements.ts      # Latency, throughput, traffic, memory/load
│   │       ├── quality-cases.ts     # Collects grouped conflict scenarios
│   │       ├── quality-*.ts         # Insert/delete, formatting, offline cases
│   │       ├── report.ts            # JSON and Markdown report writer
│   │       ├── types.ts             # Report and benchmark contracts
│   │       └── memory-worker.ts     # Isolated GC-enabled memory workload
│   └── e2e/collaborative.spec.ts
├── pnpm-workspace.yaml
└── package.json
```

---

## Testing & Benchmarks

### Unit & Property-Based Suite (`Vitest` + `fast-check`)

```bash
pnpm test:unit
```

Tests compare normalized `Y.XmlFragment` nodes, text, and mark spans. They cover
concurrent insert/delete/format edits, shuffled and duplicate updates, offline
merges, and real `y-indexeddb` hydration using `fake-indexeddb`. `fast-check`
exercises 2, 3, and 5 clients. On failure, the seed, shrink path, and minimal
counterexample are written to `tests/reports/property-failures.json`.

For dedicated 1,000 and 10,000 operation runs in PowerShell:

```powershell
$env:CRDT_STRESS='1'; pnpm test:unit
```

To replay a failure, set `CRDT_SEED` and `CRDT_PATH` from the failure report
before running the matching Vitest test.

### End-to-End Browser Suite (`Playwright`)

```bash
pnpm test:e2e
```

The Chromium suite covers live editing, connection status, formatting, undo/redo,
disconnect/reconnect, an offline IndexedDB edit surviving reload and merging
with a second tab, history preview and restore, renaming a contributor, and editor font controls.

### Live WebSocket Benchmarks

```bash
pnpm test:benchmark
```

This starts a Hocuspocus WebSocket server and real providers, measures mutation
to destination state and reconnect to convergence, and records wire message
and byte counts. The current run's measured data, environment, conflict case
matrix, and qualitative observations are written to
`tests/reports/benchmark-report.json` and `tests/reports/benchmark-report.md`.
Set `BENCHMARK_TRIALS` to change repeated trial count,
`BENCHMARK_WARMUP` for warm-up runs, and
`BENCHMARK_STRESS=1` to include the 10,000 operation throughput/memory case.
The server runs in a separate process for the benchmark. Each memory workload
also runs in its own Node process. Values are absolute heap/RSS after forced GC
with the workload replicas retained; they include the Node runtime. The server stores current Yjs
state in `server/data/` by default (override with `CRDT_DATA_DIR`). Version history lives in
`server/data/history/`, retains the latest 200 distinct content states per document, and survives restarts.
The server records a version after 2.5 seconds of inactivity, or at most every 30 seconds during
continuous edits. Profile/name changes persist without creating a new content version. The history
panel groups versions in ten-minute windows and previews a version before restoration.
Contributor IDs live in browser tab storage and display names live in the shared Yjs document.
They support renameable attribution for collaboration, but are not an authenticated audit log.

For concurrent rich-text load:

```bash
pnpm test:benchmark:scale
```

This runs 10, 50, and 100 WebSocket clients against one shared document, with three fresh-document
trials per client count. After one warm-up edit per client, each trial submits rich-text edits for
five seconds at a target rate of 100 edits/s. One edit atomically inserts and formats a token
(bold, italic, or font size) and writes a delivery marker. The marker lets the benchmark record
when each remote `Y.Doc` applies the edit without polling the whole document.

The JSON and Markdown reports in `tests/reports/scale-report.*` include receiver latency p50/p95/p99,
latency until all peers receive each edit, delivered edits/s inside the fixed window, per-trial
results, scheduler lag, and wire traffic. Set `BENCHMARK_SCALE_CLIENTS` (comma-separated),
`BENCHMARK_SCALE_TRIALS`, `BENCHMARK_SCALE_DURATION_MS`, or `BENCHMARK_SCALE_RATE` to adjust the run.
The clients share one Node process and clock, each with its own `Y.Doc` and WebSocket provider;
delivery markers add instrumentation traffic. Browser rendering and geographically distributed
clients are outside this benchmark.
