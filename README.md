# SyncWrite

[![CI](https://github.com/anhnbt05/crdt-collaborative-editor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/anhnbt05/crdt-collaborative-editor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A collaborative rich-text editor with private workspaces, real-time editing and offline drafts.
Built with React, Tiptap, Yjs and Hocuspocus, with account and sharing data stored in Neon
PostgreSQL.

[Open SyncWrite](https://crdt.ngocanh2005it.site/) | [User guide](docs/user-guide.md) |
[Architecture](docs/architecture.md)

![SyncWrite personal workspace showing owned documents and collaboration controls](docs/images/workspace.png)

_Workspace preview with isolated sample data. The interface is in Vietnamese._

## Features

- **Personal workspaces** with account-synced themes and backgrounds.
- **Verified accounts** with email/password and Google sign-in. Matching verified emails share one
  identity.
- **Document collaboration** with Owner, Editor, Commenter and Viewer roles, comments, and optional
  email invitation notifications enabled by default.
- **Rich-text editing** with tables, images, typography, collaborator cursors and Markdown export.
- **Offline drafts and PWA** with IndexedDB persistence, synchronization status, recovery when
  reconnecting and controlled application updates.
- **Version history** with named and pinned snapshots, comparisons, and reviewed restores that
  preserve conflicting offline drafts.
- **Administration** with a separate account-based dashboard for document and user inventory, search
  and deletion.

## Quick start

Requires **Node.js 22** (minimum 22.14.0), **pnpm 10.34.1**, PostgreSQL and an email sender. Neon
and Gmail SMTP are supported.

```bash
pnpm install --frozen-lockfile
```

Create `server/.env` from [server/.env.example](server/.env.example). Configure the pooled
`DATABASE_URL`, direct `DATABASE_DIRECT_URL`, a `BETTER_AUTH_SECRET` of at least 32 characters, and
your email sender. Keep the local auth URL and allowed origin aligned with `http://127.0.0.1:5173`.

Follow [account configuration](docs/authentication.md) and
[email / Google setup](docs/email-and-google-setup.md) for provider settings. Google sign-in is
optional for local development.

```bash
pnpm --filter server db:migrate
pnpm dev
```

Open **http://127.0.0.1:5173**, register and confirm your email before signing in. `pnpm dev` starts
the backend, waits for readiness, then starts Vite. Use `pnpm dev:stop` to stop both services.

To provision an administrator, run `pnpm --filter server db:admin admin` and follow the
[operator guide](docs/admin.md). Administrators use `/admin` and do not receive personal workspaces.

## Architecture

```mermaid
flowchart LR
  Browser[React + Tiptap + Yjs] <--> Local[(IndexedDB)]
  Browser <-->|HTTPS / WebSocket| Server[Hocuspocus + Better Auth]
  Server --> SQL[(Neon PostgreSQL)]
  Server --> Files[(Document files)]
```

PostgreSQL stores accounts, sessions, workspaces, document metadata and permissions, comments and
email delivery jobs. The managed filesystem stores document state, snapshots, attachments and
workspace images. IndexedDB keeps device-local drafts. Backups must cover both PostgreSQL and the
managed data directory.

| Directory | Responsibility                                                       |
| --------- | -------------------------------------------------------------------- |
| `client/` | React features, reusable UI, local drafts and PWA                    |
| `server/` | HTTP/WebSocket boundaries, application services and storage adapters |
| `shared/` | Collaboration contracts, schemas and shared types                    |
| `ai/`     | Optional Python/Gemini service                                       |
| `tests/`  | Unit, integration, browser, deployment and benchmark checks          |
| `infra/`  | Azure, Nginx, systemd, deployment and recovery                       |

## Development

| Command                | Purpose                                                  |
| ---------------------- | -------------------------------------------------------- |
| `pnpm typecheck`       | Check server and client types                            |
| `pnpm build`           | Build the frontend and standalone backend                |
| `pnpm test:unit`       | Run unit and integration checks                          |
| `pnpm test:e2e`        | Run browser checks                                       |
| `pnpm test:e2e:pwa`    | Verify production PWA behavior                           |
| `pnpm test:deployment` | Verify the standalone server bundle                      |
| `pnpm test:benchmark`  | Run isolated convergence and content-quality experiments |

Install the browser with `pnpm --filter tests exec playwright install chromium`. Linux runners need
`--with-deps`. Headed zoom checks use `xvfb-run -a` in CI.

SQL-backed checks require a **dedicated test database** through `TEST_DATABASE_URL`. Migrate it
first using `DATABASE_DIRECT_URL`. SQL unit cases skip without that URL, while deployment smoke
checks require it. CI provisions its own PostgreSQL service.

## Documentation

| Topic                            | Guide                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| Accounts, workspaces and sharing | [Authentication](docs/authentication.md)                                                          |
| Application use                  | [User guide](docs/user-guide.md)                                                                  |
| Design and protocol              | [Architecture](docs/architecture.md), [compatibility](docs/compatibility.md)                      |
| History and recovery             | [Restore safety](docs/restore-safety.md), [comparison](docs/history-comparison.md)                |
| Hosting and operations           | [Azure setup](docs/azure-quickstart.md), [deployment](docs/deployment.md), [CI/CD](docs/ci-cd.md) |
| Measurements and maintenance     | [Benchmarks](docs/benchmarks.md), [maintainer guide](docs/maintainer-guide.md)                    |

## Project scope

Document persistence currently uses one backend instance with a managed filesystem. Browser-local
drafts are not an off-device backup. See [security scope](SECURITY.md) for the supported boundaries
and limitations.

The [AI assistant](ai/README.md) runs separately and supports local chat, streamed replies and
rewriting supplied text. Integration with the authenticated editor and document-scoped APIs remains
separate work. The production editor image does not include the Python service.

## Contributing and license

Developed for **SE400 — CRDT and Local-First Architecture for Real-Time Collaborative Editing**.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contributions and [SECURITY.md](SECURITY.md) for private
vulnerability reporting. SyncWrite is [MIT licensed](LICENSE). Bundled dependencies and fonts retain
their [upstream licenses](third-party/README.md).
