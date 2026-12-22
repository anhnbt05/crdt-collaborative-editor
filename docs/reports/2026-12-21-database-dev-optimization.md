# Database and development lifecycle optimization

The reported `EADDRINUSE 127.0.0.1:1234` was caused by multiple development server processes. The previous validation left an owned development session running. The current coordinator detects a live workspace session, preserves unrelated processes, waits for backend health before launching Vite, and supports `pnpm dev:stop`. Both managed children close their sockets if their parent disappears. Source and `.env` changes restart the backend cooperatively. Direct backend startup also catches listener errors and closes its resources.

## Database changes

- Migration 0002 enforces normalized unique account email, matching document/workspace ownership, valid theme/background/revision and mail delivery states. Canonical email or invitation conflicts abort the migration rather than merging accounts.
- Added indexes for account lookups, expiry cleanup, document members, active document ordering, comments and pending mail. Comment authors have nullable user references while retaining their historical display names.
- Document search/sort/pagination now execute in PostgreSQL. Owned/shared queries use separate branches. The UI requests 20 documents per page and 50 comments per page, with a maximum API page size of 100. Cursors preserve timestamp microseconds and bind to the account/filter or document context. The same reusable pagination component supports the workspace and existing admin screen.
- Account creation hooks normalize email. Better Auth encrypts future OAuth access/refresh tokens; raw ID tokens are discarded. Migration clears previous Google grants while preserving provider bindings, passwords, sessions, profile, workspace and document IDs.
- Empty outboxes no longer poll every three seconds. Transactional invitation producers wake the worker after commit; known retry/lease times schedule a wake. Final expired delivery leases are failed and scrubbed. Session/verification cleanup runs in bounded batches on API activity. Docker liveness avoids SQL; deployment readiness checks required SQL columns. The single-process topology remains required.
- Workspace lookup reads an existing personal workspace before attempting creation, avoiding repeated insert-on-conflict work.

Query adapters, input/cursor validation, maintenance, mail scheduling and UI query hooks have separate files. HTTP handlers validate and delegate; views render feature hooks and shared UI. There is no new generic repository or pattern framework.

## Local measurement

`pnpm test:benchmark:database` uses a dedicated local PostgreSQL 17 container. It seeds 200 users, 50,000 documents, 10,000 documents owned by the target user and 8,000 explicit shares for that user; the fixture transaction rolls back. The final run used `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` against the actual query adapter. Timings below are individual local execution measurements, not HTTP latency, percentiles or a production guarantee.

| Query | SQL execution | Returned rows | Plan detail |
| --- | ---: | ---: | --- |
| Previous combined unbounded dashboard | 32.124 ms | 16,363 | Sequential scans, hash joins and sort |
| Owned documents, recent first | 0.104 ms | 21 | `documents_owner_recent_live` index |
| Owned documents, name order | 0.100 ms | 21 | `documents_owner_name_live` index |
| Shared documents, recent first | 19.367 ms | 21 | Planner chose scans, hash joins and sort |

The owned-page query has substantially less work and a bounded result. Shared-document ordering still needs work when one account has thousands of memberships. Substring search currently uses `ILIKE` without a trigram index. Neither result justifies declaring all queries optimal. New indexes add write and storage costs; production measurements should guide further indexes or a denormalized shared-document projection.

## Neon migration

Read-only preflight found no canonical email/invitation conflicts, ownership mismatches, invalid appearance or invalid mail state. A PostgreSQL 18 custom-format backup of `syncwrite` and `syncwrite_migrations` was saved under the ignored `server/data/backups` directory with an owner-only Windows ACL. `pg_restore --list` validated the archive; a full restoration drill was not performed.

Migration 0002 was then applied to the configured Neon database. Repeating the migrator succeeded without another journal entry. Before/after comparisons confirmed unchanged users, password hashes, workspace settings/ownership, document identities/ownership/storage references, membership grants and sessions. The journal contains three migrations. The backup contains private data and is not committed.

## Validation

- TypeScript: server, client and tests passed.
- Unit/integration: 199 passed, two optional stress tests skipped; SQL tests used an isolated PostgreSQL database. After the final schema-readiness extraction, the nine affected SQL integration tests passed again.
- Operational policy/lifecycle: 29 passed, one Linux-only helper test skipped on Windows. Actual root dev tests cover duplicate starts, source/environment restart, normal stop, parent termination, stale-lock recovery, occupied unrelated ports and direct listener failure.
- Browser: 128 passed, including verified onboarding, appearance, owner deletion, document pagination/search and loading older comments. PWA production/update tests: six passed.
- Fresh database migration succeeded; Drizzle generation reported no schema drift.
- The final standalone bundle passed production startup/authentication, HTTP, two-client synchronization, persistence through restart and history restore from a temporary directory without `node_modules`.
- The final production-origin Docker image built as local tag `syncwrite:auth-deploy-check`. Docker Desktop's DNS intermittently failed to resolve Debian's package host; the successful local build used an ephemeral `--add-host` override, without changing repository or production DNS configuration. Container smoke passed Node version, non-root/read-only/capability/memory/loopback controls, Origin guards, two-client synchronization, persisted history and restart. The isolated Linux rollback fixture also passed.
- Local startup against the configured Neon database returned HTTP 200 for the Vite-proxied session and SQL readiness endpoints. Mail sending was disabled for this smoke check. The owned development session was stopped immediately afterward.
- The final image's bundled migration tool connected to Neon using its direct TLS connection and repeated the already-applied migrations successfully, running with a read-only filesystem and dropped capabilities.

Owned development/test processes were stopped after validation, the coordinator lock was absent, and ports 1234, 5173, 13479 and 5159 had no listeners. The disposable PostgreSQL test container was removed. Existing unrelated Docker services were preserved. The local image was not published and the production VM was not activated.

Production activation is separate: the image, host operational scripts and production environment must be installed together. Existing JSON-backed production data still needs the documented supervised import. Live Google consent and real mailbox delivery have not been exercised by these fake-provider integration tests.
