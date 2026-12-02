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
    Mem["In-Memory Y.Doc Store"]
    Hist["Snapshot History (/api/history)"]
    WS <--> Mem
    Mem --> Hist
  end

  Provider <-->|"WebSocket Delta Sync"| WS
```

### Sync Lifecycle

1. **Local Read/Write First** — On load, `IndexeddbPersistence` hydrates `Y.Doc` immediately from browser storage so offline state survives page reloads.
2. **Real-Time Delta Sync** — Active sessions exchange compact binary updates and Awareness states (remote cursors, user names, colors) over `ws://localhost:1234`.
3. **Offline & Reconnect** — Disconnecting detaches the WebSocket provider while local edits continue committing to IndexedDB; reconnecting exchanges state vectors to fetch and merge only missing updates.

---

## Features

| Capability | Implementation |
| :--- | :--- |
| **Rich-Text Editing** | Insert, delete, **Bold**, *Italic*, Headings (`H1`, `H2`), Bullet & Ordered Lists via Tiptap v2 + ProseMirror |
| **Document Outline** | Live Table of Contents sidebar auto-extracted from `H1`/`H2` headings with click-to-jump navigation |
| **Conflict-Free Merging** | Decentralized `Y.Doc` (`Y.XmlFragment`) guaranteeing replica convergence across concurrent, out-of-order, and duplicate updates |
| **Local-First Persistence** | Automatic browser persistence via `y-indexeddb` keyed by document name |
| **Live Presence & Cursors** | Real-time remote carets, author labels, inline user renaming, and collaborator avatar stack via Yjs Awareness |
| **Collaborative Undo / Redo** | Per-user undo/redo stack (`y-prosemirror` `yUndoPlugin`) with `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` |
| **Offline Simulation** | One-click disconnect/reconnect controls in the status bar with live sync & browser network indicators |
| **Curated Themes** | 6 self-contained themes (`Light`, `Retro`, `Pastel`, `Dracula`, `Dim`, `Sunset`) persisted in `localStorage` |
| **Custom Typography** | Editor font switcher (`Default`, `Google Sans`, `Spectral`, `Times New Roman`, `Cambria`, `JetBrains Mono`) |
| **Snapshot History** | Periodic 30s server snapshots (`MAX_SNAPSHOTS = 50`) with slide-over history drawer and restore endpoint |

---

## Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 5, `lucide-react` | Application shell, theme system, toolbar, and status bar |
| **Editor Engine** | Tiptap v2 (`@tiptap/react`, `StarterKit`) | Rich-text editing schema and ProseMirror bindings |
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
| `pnpm test:benchmark` | Run Yjs in-memory performance benchmarks |

---

## Project Structure

```text
crdt-collaborative-editor/
├── client/                         # React + Tiptap web client
│   ├── src/
│   │   ├── components/             # AppHeader, Editor, Toolbar, HistoryPanel, StatusBar, ThemePicker
│   │   ├── hooks/                  # useCollaboration, useConnectionStatus, useEditorStats, useSessionParams
│   │   ├── styles/                 # CSS design tokens (tokens.css) & editor layout styles
│   │   └── theme/                  # Theme/accent registry & ThemeProvider context
│   └── vite.config.ts              # Vite config + /api proxy to Hocuspocus
├── server/                         # Hocuspocus WebSocket & snapshot server
│   └── src/
│       ├── index.ts                # Hocuspocus lifecycle hooks, HTTP history routes & metrics
│       └── history.ts              # In-memory snapshot ring buffer (max 50 per document)
├── tests/                          # Automated verification & benchmarks
│   ├── src/
│   │   ├── crdt-convergence.test.ts
│   │   ├── property-based.test.ts
│   │   ├── history.test.ts
│   │   └── benchmarks/convergence-benchmark.ts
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

Covers **20 tests** across 3 suites:
- Concurrent inserts at identical positions (2 & 3 replicas)
- Concurrent delete + insert and overlapping range deletions
- Multi-round offline partition & reconnect convergence
- Out-of-order delivery, duplicate updates (idempotency), and state-vector differential sync
- Concurrent `bold`/`italic` formatting merges and snapshot history store
- Randomized `fast-check` fuzzing across 200 two-client and 100 three-client operation sequences

### End-to-End Browser Suite (`Playwright`)

```bash
pnpm test:e2e
```

Covers **6 Chromium scenarios**:
- Real-time bidirectional typing sync across independent browser contexts
- Live connection status indicator (`Đã kết nối` / `Mất kết nối`)
- Bold/Italic formatting via toolbar and DOM verification
- Collaborative Undo/Redo via toolbar buttons and keyboard shortcuts (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`)
- Manual disconnect and reconnect recovery flow
- Theme (`Dracula`) persistence across page reload
- Live Document Outline (`H1` / `H2` headings)
- Live user rename syncing presence to another browser tab

### CRDT In-Memory Benchmarks

```bash
pnpm test:benchmark
```

> **Note:** `convergence-benchmark.ts` measures pure in-memory `Y.Doc` (`Y.Text`) state-vector sync and mutation cost in Node.js (excluding WebSocket network transport and DOM rendering).

| Metric | Measured Result | Scope |
| :--- | :--- | :--- |
| **Convergence Rate** | `100.00%` (`1000 / 1000` trials) | Concurrent inserts & deletes |
| **State-Vector Merge (P50 / P95)** | `0.0121 ms` / `0.0283 ms` | 500 iterations, small edit sync |
| **Reconnect Merge (P50 / P95)** | `0.1030 ms` / `0.2595 ms` | 50 offline edits per replica (`200` runs) |
| **Delta Sync Payload** | `43 B – 48 B` | Small edit on 10–5,000 char documents |
| **Full Encoded State** | `4.90 KB` | 5,000-character document |
| **Local Write Throughput** | `76,310 ops/s` (`1k`), `8,462 ops/s` (`10k`) | Sequential random insert/delete ops |
| **Memory Delta** | `+1.95 MB` heap (`+3.04 MB` RSS) | 100 `Y.Doc` instances × 100 edits each |
