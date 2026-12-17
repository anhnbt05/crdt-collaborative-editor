# SyncWrite

A local-first collaborative rich-text editor built with React, Tiptap/ProseMirror, Yjs and Hocuspocus. Write together in real time, keep drafts in IndexedDB, and reconnect after editing offline.

Developed for **SE400 — CRDT and Local-First Architecture for Real-Time Collaborative Editing**. **[v0.1.0](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0)** is the initial public OSS/demo release. Its release page records the exact source, CI run, image digest and downloadable verification records.

[Try the sample-data sandbox](https://crdt.ngocanh2005it.site/). The original Azure hostname remains available for existing browser-local drafts. See the [Azure persistence/recovery acceptance](docs/reports/2026-12-08-azure.md) and [GHCR/OIDC delivery acceptance](docs/reports/2026-12-09-ci-cd.md). The demo follows main and can advance beyond a release; `/release.json` identifies its current build. This small demo has no uptime or concurrent-user guarantee.

![SyncWrite welcome screen with document creation and collaboration options](docs/images/welcome.png)

[View the editor screenshot](docs/images/editor.png). Screenshots use isolated local sample data.

Guides: [Use SyncWrite](docs/user-guide.md) · [PRs, Dependabot and release/image tags](docs/maintainer-guide.md) · [Azure quickstart](docs/azure-quickstart.md).

> **Sandbox only:** participant names are display labels, not authenticated identities. Anyone who knows a document identifier can read, edit, change history metadata and restore that document. Use sample data only. Do not enter personal, confidential or regulated information.

## Features

- Rich text: headings, lists, alignment, document fonts, font size and personal undo/redo.
- UUID document links independent of titles, with legacy links preserved.
- Operator page at `/admin`: document inventory, counts, search and deletion, enabled only with a server-side admin key.
- Paste clipboard images (PNG/JPEG/GIF/WebP, up to 5 MiB) with persistent server attachments and history support.
- Real-time editing, collaborator cursors and connection status.
- Local drafts that survive reload and offline editing, with explicit synchronization status.
- Historical snapshots, named and pinned versions, isolated previews and comparison with changed words highlighted.
- Restore with live-state preconditions and restore generations, preserving incompatible or pre-restore offline drafts separately.
- Responsive interface, document outline, Markdown export and installable PWA.
- User-controlled PWA updates after local persistence; updating one tab leaves other tabs running.
- Reproducible convergence, content-quality and WebSocket scale experiments.

## Quick start

Use **Node.js 22** (minimum 22.14.0) and **pnpm 10.34.1**. Use a current patched Node 22 release for deployment; `.nvmrc` records the tested baseline.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://127.0.0.1:5173>. Create a document and share its link, or try two tabs with the same document identifier:

```text
http://127.0.0.1:5173/?doc=725f5f96-a8d9-47db-9d14-61aa1df8f56f
```

`pnpm dev:client` and `pnpm dev:server` start each service separately. The backend binds to `127.0.0.1:1234`. Vite proxies both `/api` and the `/collaboration` WebSocket endpoint; do not expose either development server to the Internet.

New documents use a fresh UUID as their collaboration key; their title lives in the shared Yjs `documentSettings.title` map. Display names remain in browser storage. Existing name-based links keep their original key so saved documents and drafts remain accessible.

## Architecture

```mermaid
flowchart LR
  Browser[React + Tiptap / Y.Doc] <-->|local persistence| IDB[(IndexedDB)]
  Browser <-->|HTTPS / WSS, same origin| Proxy[Nginx]
  Proxy --> Static[Static client build]
  Proxy <-->|loopback only| Server[Hocuspocus + history services]
  Server --> Disk[(Managed disk: state, contracts, snapshots)]
```

| Directory | Responsibility |
| --- | --- |
| `client/` | Editor, reusable UI components, hooks, local drafts and PWA |
| `server/` | Transport boundary, resource controls, persistence and history services |
| `shared/` | Protocol/schema, history metadata and comparison contracts |
| `ai/` | Optional Python/Gemini assistant with streaming and temporary memory; [setup](ai/README.md) and [architecture](ai/ARCHITECTURE.md) |
| `tests/` | Unit/property tests, real browser tests and benchmarks |
| `infra/` | Azure Bicep, Nginx, systemd, deployment and backup scripts |

See [architecture](docs/architecture.md), [compatibility](docs/compatibility.md), [restore safety](docs/restore-safety.md), [history metadata](docs/history-metadata.md) and [comparison](docs/history-comparison.md). Domain vocabulary is in [GLOSSARY.md](GLOSSARY.md).

## Verification

The optional AI assistant runs separately from the editor backend. Follow
[the AI quick start](ai/README.md) to configure Gemini and start the Python service
on loopback port 8001. The development client includes a compact streaming chat
panel; Redis is optional for temporary history. Local preview supports general
chat and text the user pastes. Document retrieval and mutations remain disabled
until authenticated, document-scoped backend APIs are implemented. The current
production container does not include the Python service.

```bash
pnpm --filter tests exec playwright install chromium
pnpm build
pnpm test:unit
pnpm test:deployment
pnpm test:e2e
pnpm test:e2e:pwa
pnpm audit --audit-level low
```

Linux runners need `playwright install --with-deps chromium`; browser zoom checks use a headed browser and run under `xvfb-run -a` in CI. Browser reports are written to `tests/playwright-report/`, and failure traces to `tests/test-results/`.

```bash
pnpm test:benchmark
pnpm test:benchmark:scale
```

Run load experiments only on an isolated environment you control. Raw JSON and Markdown go to `tests/reports/`. Read [benchmark methodology and results](docs/benchmarks.md); loopback measurements are not production guarantees or evidence of a new CRDT algorithm.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CRDT_ADDRESS` | `127.0.0.1` | Backend bind address |
| `CRDT_PORT` | `1234` | Backend HTTP/WebSocket port |
| `CRDT_DATA_DIR` | `data` relative to server working directory | Persistent state, contracts and history |
| `CRDT_ADMIN_TOKEN` | unset (admin API disabled) | Random operator key, at least 32 characters; never set as a `VITE_*` variable |
| `CRDT_PUBLIC_DEMO` | `false` | Explicitly acknowledge anonymous sandbox deployment |
| `CRDT_ALLOWED_ORIGINS` | local browser origins in development | Comma-separated exact browser origins |
| `VITE_COLLABORATION_URL` | `ws(s)://<current-host>/collaboration` | Optional build-time transport override |
| `SITE_URL` | unset | Build-time public HTTPS origin for canonical, social URL and sitemap |
| `APP_BUILD_ID` | Git commit plus `-dirty` when modified | Build identity shown in the application |

Use [client](client/.env.example) and [server](server/.env.example) examples. The backend does not automatically load `.env`; export variables or use systemd's environment file. Never put secrets in `VITE_*`: those values are public browser code.

Production startup requires `CRDT_PUBLIC_DEMO=true` and explicit HTTPS allowed origins. This is an acknowledgment of sandbox limitations, **not authentication or authorization**. Private documents require an identity provider and document-level permissions applied consistently to WebSocket and every history endpoint before deployment.

Server defaults include a 1 MiB WebSocket message limit, 64 KiB JSON body limit, connection/message/request limits and 100 demo-room reservations (including persisted rooms). In demo mode `/api/metrics` is hidden. See [security scope](SECURITY.md) for residual risks and [deployment](docs/deployment.md) for proxy limits.

Raw image uploads use `POST /api/images` with the document ID, current collaboration contract and restore generation. Images stay outside the CRDT payload under `CRDT_DATA_DIR/images/`; each document permits 100 distinct files or 50 MiB total. Back up that directory together with document state and history. Paste requires a connection; immutable image URLs are retained for historical snapshots. Deploy the client and server schema 2 together and apply the updated Nginx upload limit. See [compatibility](docs/compatibility.md) before upgrading or rolling back.

For operator administration, set `CRDT_ADMIN_TOKEN` on the backend, restart it, and open `/admin`. The key stays in tab memory and travels in the Authorization header. This is a temporary operator credential, with user login and role assignment deferred. Deletion records a durable tombstone before closing collaborators and purging state, history, contract files and images. Offline drafts cannot recreate the deleted ID; device-local backups remain available. Include `document-catalog.json` in server backups and rollback/recovery plans. See [the operator guide](docs/admin.md).

## Build and deployment

```bash
pnpm notices
pnpm build
pnpm --filter server start:production
```

The web build is in `client/dist/` and the standalone backend is `server/dist/server.mjs`. Build/test off the small VM, then deploy the matching artifacts behind HTTPS and proxy `/api` and `/collaboration` to the loopback backend. Store `CRDT_DATA_DIR` on a persistent disk. Keep `sw.js` revalidated and preserve old hashed assets while old PWA tabs are running.

[CI/CD and GHCR delivery](docs/ci-cd.md) package those tested artifacts into one non-root runtime image, scan/test it, publish only from main, then deploy by digest through VM-scoped Azure OIDC when enabled. The image contains both frontend/backend so their release identity remains aligned; Nginx/TLS stay on the host. For a local container check, build with the actual `SITE_URL` and full `APP_BUILD_ID`, run `docker build --build-arg APP_COMMIT=<full-sha> -t syncwrite:ci .`, then `pnpm test:container syncwrite:ci`.

Application release/build identity is independent of protocol/schema and document history. Do not downgrade across incompatible schema or restore-generation changes. [The Azure guide](docs/deployment.md) covers provisioning, TLS, backup verification, rollback and acceptance checks. New Azure operators can start with the [Azure quickstart](docs/azure-quickstart.md).

## Open source

Contributions are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities using [SECURITY.md](SECURITY.md), not public issues. See [CHANGELOG.md](CHANGELOG.md) and the [release/deployment roadmap](docs/oss-roadmap.md) for the actual remaining gates.

SyncWrite is [MIT licensed](LICENSE). Dependencies retain their own licenses, including SIL OFL for bundled fonts. Run `pnpm notices` after dependency updates; distributed builds include [third-party notices](client/public/third-party-notices.txt). See [upstream license provenance](third-party/README.md).

Limitations: no authenticated document access, no end-to-end encryption, one backend instance with filesystem persistence, no automatic demo-data expiry, and no detailed formatting diff. Markdown export does not retain paragraph alignment. Browser-local drafts are not an off-device backup.
