# SyncWrite

A local-first collaborative rich-text editor built with React, Tiptap/ProseMirror, Yjs and Hocuspocus. Write together in real time, keep drafts in IndexedDB, and reconnect after editing offline.

Developed for **SE400 — CRDT and Local-First Architecture for Real-Time Collaborative Editing**. **[v0.1.0](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0)** is the initial public OSS/demo release. Its release page records the exact source, CI run, image digest and downloadable verification records.

[Try the sample-data sandbox](https://crdt.ngocanh2005it.site/). The original Azure hostname remains available for existing browser-local drafts. See the [Azure persistence/recovery acceptance](docs/reports/2026-12-08-azure.md) and [GHCR/OIDC delivery acceptance](docs/reports/2026-12-09-ci-cd.md). The demo follows main and can advance beyond a release; `/release.json` identifies its current build. This small demo has no uptime or concurrent-user guarantee.

![SyncWrite welcome screen with document creation and collaboration options](docs/images/welcome.png)

[View the editor screenshot](docs/images/editor.png). Screenshots use isolated local sample data.

Guides: [Use SyncWrite](docs/user-guide.md) · [PRs, Dependabot and release/image tags](docs/maintainer-guide.md) · [Azure quickstart](docs/azure-quickstart.md).

> **Source and deployment:** current source uses verified accounts, personal workspaces and document permissions backed by PostgreSQL. The hosted demo remains for sample data; check its build and deployment acceptance separately. See [account setup](docs/authentication.md).

## Features

- Verified email/password accounts, Google sign-in and exactly one personal workspace per account.
- Personal document lists, per-document roles/invitations, optional invitation notifications and owner deletion.
- Workspace themes/backgrounds synchronized through Neon PostgreSQL.
- Rich text: headings, lists, alignment, document fonts, font size and personal undo/redo.
- UUID document links independent of titles, with legacy links preserved.
- Administrator page at `/admin`: account-based access to document inventory, counts, search, user management and deletion.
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
# Configure server/.env from server/.env.example first.
pnpm --filter server db:migrate
pnpm dev
```

Configure Neon and the email sender using [account setup](docs/authentication.md) and [email/Google instructions](docs/email-and-google-setup.md). Open <http://127.0.0.1:5173>, register, confirm your email, then create a document from your personal workspace. Existing document URLs remain supported:

```text
http://127.0.0.1:5173/?doc=725f5f96-a8d9-47db-9d14-61aa1df8f56f
```

`pnpm dev` starts the backend on `127.0.0.1:1234`, waits for its health endpoint, then starts Vite on port 5173. Keep this terminal running while using the application. Starting the command again detects the existing workspace session. Run `pnpm dev:stop` to close both services before starting again; terminating the coordinator also closes its managed children. Source, shared contracts and `server/.env` changes automatically restart the backend. A port occupied by another application produces a clear error without stopping that application. `pnpm dev:client` and `pnpm dev:server` remain available for separate terminals. Vite proxies both `/api` and the `/collaboration` WebSocket endpoint; do not expose either development server to the Internet.

New documents use a fresh UUID as their collaboration key; their title lives in the shared Yjs `documentSettings.title` map and projects into the SQL document list. Account display names are stored server-side. Existing name-based links keep their original key so migrated documents and drafts remain accessible.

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
on loopback port 8001. The legacy development shell includes a compact streaming chat
panel; the new authenticated shell withholds it until its separate integration is complete. Redis is optional for temporary history. Local preview supports general
chat and text the user pastes. Document retrieval and mutations remain disabled
until authenticated, document-scoped backend APIs are implemented. The current
production container does not include the Python service.

SQL integration, workspace browser and deployment smoke checks require `TEST_DATABASE_URL`
pointing to a dedicated test database. Apply the committed schema to that database first
using `DATABASE_DIRECT_URL` and `pnpm --filter server db:migrate`. CI provisions PostgreSQL
automatically. Tests use synthetic accounts and a fake mail sender; they do not load
`server/.env` as their test configuration. SQL unit cases are skipped without
`TEST_DATABASE_URL`; deployment smoke requires it explicitly.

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
| `CRDT_PUBLIC_DEMO` | `false` | Enable extra demo limits and hide metrics |
| `CRDT_ALLOWED_ORIGINS` | local browser origins in development | Comma-separated exact browser origins |
| `VITE_COLLABORATION_URL` | `ws(s)://<current-host>/collaboration` | Optional build-time transport override |
| `SITE_URL` | unset | Build-time public HTTPS origin for canonical, social URL and sitemap |
| `APP_BUILD_ID` | Git commit plus `-dirty` when modified | Build identity shown in the application |

Use [client](client/.env.example) and [server](server/.env.example) examples. The local backend loads `server/.env`; environment variables supplied by the parent process take precedence. Production uses the deployment environment file. Never put secrets in `VITE_*`: those values are public browser code.

Authentication and document-level RBAC are enabled by default. Production startup requires explicit HTTPS allowed origins. See [Authentication and document permissions](docs/authentication.md) for accounts, sharing, access checks and migration of existing documents.

Server defaults include a 1 MiB WebSocket message limit, 64 KiB JSON body limit, connection/message/request limits and 100 demo-room reservations (including persisted rooms). In demo mode `/api/metrics` is hidden. See [security scope](SECURITY.md) for residual risks and [deployment](docs/deployment.md) for proxy limits.

Raw image uploads use `POST /api/images` with the document ID, current collaboration contract and restore generation. Images stay outside the CRDT payload under `CRDT_DATA_DIR/images/`; each document permits 100 distinct files or 50 MiB total. Back up that directory together with document state and history. Paste requires a connection; immutable image URLs are retained for historical snapshots. Deploy the client and server schema 3 together and apply the updated Nginx upload limit. See [compatibility](docs/compatibility.md) before upgrading or rolling back.

For system administration, migrate SQL and run `pnpm --filter server db:admin admin` to provision a username/password administrator. Open `/admin` and sign in; email and mail-provider setup are not required for this provisioned account. The application uses its normal HttpOnly session cookie and checks the current SQL system role for every admin request. Shared operator keys are no longer accepted. Deletion records a durable tombstone before closing collaborators and purging state, history, contract files and images. Offline drafts cannot recreate the deleted ID; device-local backups remain available. Include `document-catalog.json` in server backups and rollback/recovery plans. See [the operator guide](docs/admin.md).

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

SyncWrite is [MIT licensed](LICENSE). Dependencies retain their own licenses, including SIL OFL for bundled fonts. Run `pnpm notices` after dependency updates; distributed builds include generated third-party notices at `/third-party-notices.txt`. See [upstream license provenance](third-party/README.md).

Limitations: no end-to-end encryption, one backend instance with filesystem document persistence, no automatic demo-data expiry, and no detailed formatting diff. Markdown export does not retain paragraph alignment. Browser-local drafts are not an off-device backup. Google and email delivery require provider configuration; AI integration remains separate work.
