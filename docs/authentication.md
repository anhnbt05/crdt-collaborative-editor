# Accounts, personal workspaces and document permissions

The application entry point uses Better Auth and PostgreSQL. Every verified regular account has one personal workspace. System administrators use the administration dashboard. Collaborators are managed per document. New documents receive server-generated UUIDs, Restricted access and one Owner. Yjs content/history, restore generations, attachments and durable deletion tombstones retain their existing formats.

## Setup

Configure the ignored `server/.env` using `server/.env.example`, then run:

```sh
pnpm --filter server db:migrate
pnpm dev
```

Use a pooled Neon URL for `DATABASE_URL` and a direct connection for `DATABASE_DIRECT_URL`. Schema objects live in the `syncwrite` namespace; migration bookkeeping lives in `syncwrite_migrations`. Committed migrations are reviewed SQL files. Generate subsequent changes with `pnpm --filter server db:generate`; do not use schema push against deployed data.

Configure SMTP or a verified-domain transactional sender and Google OAuth using [email and Google setup](email-and-google-setup.md). Gmail SMTP can be used without owning a custom domain. Missing database/auth configuration fails startup; the production entry point never falls back to JSON authentication. `FileAccessService` remains only for isolated compatibility fixtures and migration tooling.

## Account lifecycle

Register with email, display name and an 8–256 character password. Registration sends a message with an **Xác nhận email** button and does not create an authenticated application session. The button opens an application confirmation screen. After confirming, the account can sign in. Verification links expire after one hour; the login screen supports resending them.

Both login forms accept **Email hoặc username**. An identifier containing `@` uses native email sign-in; other identifiers use native username sign-in. Registration requires email. Usernames are currently operator-provisioned administrator identities, with 3–30 ASCII letters, digits, `_` or `.`, a unique lowercase stored value, and an 8–256 character case-sensitive password without a composition requirement. No password is embedded in the application. Signing in as an administrator opens the administration dashboard directly.

Password requirements appear only on the registration form. Login forms show field feedback only when validation finds an error. Format errors update while typing or after blur, with a red border, red inline note and linked accessible description; untouched fields start neutral. Submitting an invalid form focuses its first invalid input and sends no authentication request. Editing clears stale server errors, and changing form mode resets validation visibility. New passwords enforce the minimum length; sign-in only checks presence and maximum length so previously imported short passwords can still be authenticated by the server. Account existence, password correctness and privileges remain server checks performed on submission.

**Tiếp tục với Google** uses the configured Google provider and requires a verified provider email. It does not request Gmail access. A verified Google email matching an already verified password account automatically links Google to that same user ID. The existing workspace, documents, roles, password and chosen profile remain unchanged; repeated Google sign-ins reuse that identity. Both emails must be verified before the first link, and different email addresses cannot be linked. An unverified local registration must complete its confirmation link first. The header provides sign-out. Self-service password recovery and administrator editing of user credentials are not offered. Provisioned administrators recover their own credentials through the [trusted operator CLI](admin.md#provision-and-recover-an-administrator).

Better Auth owns password hashing, OAuth validation, verification tokens and signed session cookies. Production cookies are HttpOnly and Secure; SameSite=Lax permits the Google redirect flow. The application retains its Origin/body/rate guards and the library's authentication limits. Browser credentials stay in cookies, not local storage. Account changes clear private HTTP query caches. Existing offline editor drafts keep their separate account/document scope.

The outer Fetch Metadata guard permits cross-site requests only for a top-level GET navigation to the exact `/api/auth/callback/google` path (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`). Google redirects need this navigation exception; see [Fetch Metadata navigation semantics](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Mode). Origin, URL-length and rate checks still apply, and Better Auth must validate the state/cookie before issuing a session. Other cross-site API calls, POSTs and embedded callbacks remain rejected. HTTP tests cover local and production origins; the Google browser fixture explicitly forwards navigation metadata through its API replay and verifies that an invalid state cannot issue a session or trigger a provider exchange.

## Workspace and document workflow

After sign-in, the personal workspace shows **Tài liệu của tôi**, **Được chia sẻ**, **Lời mời**, **Thông báo** and **Cài đặt workspace**. Its name, theme and background persist in SQL and follow the account across devices. A background can be a preset or a validated image up to 5 MiB. Uploaded background files are owner-protected and remain on the managed filesystem; SQL stores their references. The unique workspace owner constraint prevents duplicate workspaces during concurrent first access.

Owners can create, find, open, rename, share and delete documents from their workspace. Deletion reuses the durable tombstone, session disconnection and cleanup orchestration. Renaming goes through the Yjs document before updating the SQL listing projection. A personal workspace grants no access to another account's workspace or documents.

Open **Chia sẻ**, enter an email and choose a role. **Thông báo cho người nhận** is checked by default. When enabled, creating an invitation atomically queues its email and in-app notification. When disabled, the owner can copy the private invitation link; the invitation still appears in the verified recipient's personal inbox. Accounts without verified email cannot accept invitations. Verified recipients accept in-app or follow the private URL using the exact recipient account. Invitations expire after seven days and are single-use. Owners can cancel invitations, change accepted roles and revoke grants.

General access can be Restricted or Anyone with the link. The effective shared role is the strongest of explicit membership and link access. A failed invitation acceptance never hides an independent valid owner/collaborator grant. If there is no valid grant either, access stays denied.

| Operation | Owner | Editor | Commenter | Viewer |
| --- | --- | --- | --- | --- |
| Read live content, images, history and comments | Yes | Yes | Yes | Yes |
| Export document content | Yes | Yes | Yes | Yes |
| Add document comments | Yes | Yes | Yes | No |
| Edit text, formatting, images and document title | Yes | Yes | No | No |
| Change version metadata or restore | Yes | Yes | No | No |
| Manage invitations, collaborators and link access | Yes | No | No | No |
| Delete the document | Yes | No | No | No |

The same policies protect REST and WebSocket access. Session/role changes invalidate the bounded authorization cache and close affected connections. Async checks are fenced so a permission change while SQL is being awaited cannot restore an old write grant. Reader connections remain read-only at the Yjs boundary.

## Main routes

| Route | Purpose |
| --- | --- |
| `/api/auth/session` | Application account, capabilities and personal appearance preferences |
| `/api/auth/sign-up/email`, `/sign-in/email`, `/sign-in/social` under `/api/auth` | Native Better Auth registration and sign-in |
| `/api/auth/verify-email`, `/send-verification-email` | Confirmation and resend |
| `/api/auth/list-sessions`, `/revoke-other-sessions`, `/sign-out` | Session management |
| `/api/auth/account` | Application profile/password updates |
| `/api/workspace` | Read dashboard or update appearance using its revision |
| `/api/workspace/documents` | Cursor-paginated owned/shared documents; server-side search and sorting |
| `/api/workspace/invitations` | Accept/decline by the verified recipient |
| `/api/workspace/background` | Upload an owner-scoped background |
| `/api/documents` | Allocate a document |
| `/api/documents/:id/title` | Rename through Yjs |
| `/api/documents/:id` | Owner-authorized DELETE |
| `/api/documents/access?doc=ID`, `/accept?doc=ID`, `/comments?doc=ID` | Existing document access, private invitation and comments operations |
| `/api/readiness` | Relational connection/schema readiness and configured-provider flags |

Pending collaboration requests appear in **Lời mời**, including invitations created with email delivery disabled. The separate notification feed and its read endpoint have been removed. Invitation emails still default to enabled and use the transactional outbox. See [notification retirement](adr/0003-retire-workspace-notifications.md) for the database compatibility boundary.

## Migration from access.json

Stop the old server and back up the complete data directory before applying the import. Inspect a dry run first:

```sh
pnpm --filter server db:import-legacy /absolute/data-directory/access.json
pnpm --filter server db:import-legacy /absolute/data-directory/access.json --apply
```

The importer also writes a protected copy of the source JSON before applying its SQL transaction. IDs and explicitly recorded ownership are preserved, hashes remain verifiable through the password compatibility adapter, and existing SQL rows are not overwritten on a repeat run. User ID/email or ownership conflicts fail closed. Old sessions are not imported; imported users start unverified. Existing source files, Yjs data and history remain intact.

Legacy anonymous documents with no assigned owner are not claimed by the first requesting user. An operator must verify ownership externally and assign the original document ID to an existing SQL account with the legacy-owner tool while the server is stopped.

```sh
pnpm --filter server db:assign-owner /absolute/data-directory original-document-id owner@example.com
```

Do not run an old JSON-backed application against the same live data after the SQL cutover: it cannot observe subsequent session revocations or membership changes. Initial cutover is supervised; later automatic code rollback requires a schema-compatible SQL release. Database migration rollback is separate from rolling back a container image.

## Operations and verification

Deploy the client, server, migration bundle and committed SQL together. Secrets are supplied through `/etc/syncwrite/server.env`; the image contains none. Deployment runs the exact image's migration tool before activation and checks SQL readiness afterward. Back up both PostgreSQL and the complete managed data directory; Neon does not contain Yjs files or uploaded images. The existing single-process collaboration topology remains required.

Before this release's first activation, install the updated host operational files with `infra/linux/install-container-deployment.sh` and configure the production environment file. Azure delivery calls the host-installed scripts; updating the repository alone does not update those scripts or copy local credentials onto the VM. Use `https://crdt.ngocanh2005it.site` for production auth/allowed origins and its `/api/auth/callback/google` OAuth redirect. Follow the supervised JSON import procedure above for existing production data.

`/admin` uses the normal account session and a server-controlled `users.system_role`. A trusted provisioning tool creates username/password administrators without requiring a real email or email confirmation; normal registrations still require verified email. The username provider is Better Auth's established plugin. Public signup/profile requests cannot set system roles or provision usernames. See [administrator access](admin.md). JSON compatibility fixtures cannot be enabled by a request: the legacy unauthenticated entry requires both the explicit test environment and its test flag.

CI uses isolated PostgreSQL services for verified-account, workspace and container integration checks. Mail is injected as a fake sender and Google callbacks are configured without live provider calls. Production email delivery and Google OAuth need explicit live acceptance with the configured credentials. The AI panel is withheld in the new authenticated shell until its separate identity/document contract is integrated.

## Query and storage bounds

The workspace UI requests metadata separately from documents. Document pages default to 20 rows, comments to 50; both accept limits from 1 to 100 and fetch one extra row to detect another page. Cursors include the account/filter or document context and preserve PostgreSQL timestamp precision. Owned and explicitly shared document queries have separate access paths. Link access alone never adds a document to somebody's dashboard. Legacy overview responses are capped at 20 documents; legacy comment reads return the latest 50. Live edits can change ordering between page requests; this is not a snapshot export.

Migration `0002_account_integrity_and_query_indexes.sql` adds canonical email checks, a composite document/workspace owner foreign key, validated appearance and outbox states, and indexes for active-document ordering, memberships, comments and expiration. Comment author IDs are nullable references; the historical display name survives account deletion. Existing comments keep their name and an unknown author ID. Conflicting canonical emails stop the migration for operator review. Existing Google grants are cleared once, without deleting identity bindings or sessions; later grants use Better Auth token encryption and raw ID tokens are discarded.

An empty email outbox does not poll PostgreSQL. Producers wake the worker after their transaction commits; retries and expired leases schedule the next wake. This relies on the documented single-process application topology: inserting jobs through another process requires a wake/restart or a future database notification mechanism. SMTP delivery remains at least once. Expired sessions and verification records are cleaned in batches of at most 1,000 on API activity, at most daily when caught up. Outbox retention is checked on worker activity. Docker checks `/healthz` for liveness; deployment checks `/api/readiness` for SQL readiness. This avoids periodic SQL health checks keeping Neon awake when the application is unused. Active users and collaboration authorization still generate legitimate database traffic.
