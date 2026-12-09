# Architecture

SyncWrite is one collaboration context with a browser-local replica per open editor and one authoritative persistence service. Yjs supplies the CRDT algorithm; this project studies integration, recovery behavior and observable convergence rather than proposing a new CRDT.

## Boundaries

| Layer | Existing modules | Responsibility |
| --- | --- | --- |
| Presentation | `client/src/components`, `styles`, `theme` | Editor UI, accessible dialogs/popovers, sandboxed history previews |
| Browser lifecycle | `client/src/hooks`, `utils/localDraft.ts` | Connections, local saves, release updates, generation-bound drafts |
| Shared contracts | `shared/` | Protocol/schema validation and history metadata/comparison shapes |
| Transport boundary | `server/src/createServer.ts`, `security.ts` | HTTP/WS validation, resource controls, service invocation, safe errors |
| Document services | `versionHistory.ts`, `historyComparison.ts`, `restore.ts` | Snapshots, metadata conflicts, comparisons, restore orchestration |
| Storage | `persistence.ts`, `history.ts`, `documentContracts.ts` | Atomic file updates, per-document serialization, retention, contracts |
| Operations | `infra/` | TLS termination, process isolation, persistent disk, deployment and recovery |

Components reuse the shared toolbar primitives, dialog focus hook and popover positioning/focus hook. The same history preview frame is used for historical snapshots and comparison output. Transport guards are centralized so a new history route must pass the same Origin, request-size and rate checks.

## Editing and persistence

Tiptap/ProseMirror edits a local `Y.Doc`. `y-indexeddb` persists browser changes. Hocuspocus exchanges incremental Yjs updates over `/collaboration`; the UI distinguishes a local save from acknowledgement by the server. A WebSocket connection does not imply that every local edit has been acknowledged.

The server debounces saves (2.5 seconds, maximum 30 seconds) and stores Yjs state together with the restore generation atomically. File paths use hashes of document identifiers. History retains up to 200 unpinned snapshots and 20 pinned snapshots per document. Metadata naming/pinning has its own conflict version and does not change snapshot contents or live state.

Graceful shutdown flushes document persistence. An abrupt host/disk failure can lose updates not yet durably saved; browser persistence and verified off-host backups are separate recovery layers. Do not claim per-edit durable server acknowledgement.

## Compatibility and restore

Application release/build, protocol/schema, restore precondition and restore generation are different concepts. [Compatibility](compatibility.md) describes the protocol contract. [Restore safety](restore-safety.md) describes the live precondition and generation boundary. A stale or incompatible offline draft is kept separately for deliberate backup/recovery rather than automatically merged into the new live state.

Preview and comparison are read-only. Comparison captures server-confirmed live state at a point in time and reports later changes without mutating the displayed result. It does not include an unacknowledged local draft, detailed formatting differences or per-block authorship. See [comparison](history-comparison.md) and [metadata](history-metadata.md).

## Hosting and security

Nginx serves `client/dist` and proxies HTTPS/WSS requests to `127.0.0.1:1234`. The backend is never a public VM ingress port. A separate managed disk mounted at `/var/lib/syncwrite` holds state, contracts and history. The service runs as an unprivileged user; release files are administrator-owned and read-only to that user.

Production uses a standalone Node bundle built/tested off the VM. CI's `runtime-build` artifact supplies the backend/static client to one tested container image, which is published to GHCR and deployed by digest after provenance verification. Nginx serves the matching extracted frontend while the non-root backend container binds through host loopback. Deployment checks the embedded commit and origin before activation; it does not install build tools or run tests on the 1 GiB student VM. The development server still uses tsx for its watch/start lifecycle.

This is an anonymous sandbox. A room identifier conveys no authorization, and an allowed Origin can be forged outside a browser. [SECURITY.md](../SECURITY.md) defines the threat model and the gate before private-document use. Keep demo and real data separate. Multiple backend processes must not write the same data directory: the locking and connection coordination are process-local.

## Delivery and discovery

Vite emits hashed assets. Nginx retains shared immutable assets across releases so old open PWA tabs still load their chunks. The service worker excludes API/WebSocket/health routes from navigation fallback. Updates remain user controlled after the active draft is persisted.

The homepage has static title/description/social metadata and fallback explanatory content. A verified build-time `SITE_URL` adds the canonical URL and homepage-only sitemap. Document and participant query URLs receive `noindex` from the proxy, document views also update the browser robots meta, and social metadata never includes document content. These are crawler instructions, not access controls.
