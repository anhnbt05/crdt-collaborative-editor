# Auth and personal workspace review

Date: 2026-12-21. Scope: relational authentication, same-email Google linking, personal workspaces, document permissions, appearance, mail integration and their deployment/test boundaries. The AI service remains a separate integration.

## Findings addressed

1. **Workspace/auth implementation coupling.** The workspace SQL adapter previously imported `PostgresAccessService` to obtain its database, session and workspace row. It now receives the database separately and depends on the narrow `WorkspaceAccess` application port. The shared `requireAccount` guard resolves sessions through `AccountReader`. Concurrent first visits and document creation reuse `ensurePersonalWorkspace`, backed by the unique workspace-owner constraint.
2. **Duplicated theme contract.** Browser theme IDs and server validation were separate lists. `shared/themes.ts` now owns IDs, their type and validation. Browser theme definitions retain colors, labels and previews. Both account appearance and locally stored preferences use the same validator.
3. **SMTP resolver failure in the local environment.** Direct Nodemailer resolution failed with `EDNS` despite the system resolver working. The SMTP adapter now falls back to system DNS only for that pre-connection failure. It preserves the original hostname as `tls.servername` and keeps certificate validation enabled. Authentication/TLS/socket errors are not retried by the adapter; delivery retries remain with the outbox. Fallback transports close on success or failure. The configured adapter passed actual Gmail TLS/authentication verification without sending mail.
4. **Fixture credential inheritance.** Benchmark/deployment fixture child processes inherited the parent environment. They now clear real mail and Google credentials before applying explicit fixture configuration. Automated suites inject a fake sender; provider-linking tests mock only Google's network boundary.
5. **Theme control accessibility.** The new workspace theme regression initially could not find the `Dracula` button because decorative preview text made its accessible name `Aa Dracula`. The preview is now hidden from accessibility APIs. The real label supplies the accessible name, and the browser test verifies persistence after a reload.

## Responsibilities and patterns

| Files | Responsibility |
| --- | --- |
| `server/src/bootstrap/createApplication.ts` | Composition root: choose adapters, inject ports, own database/mail cleanup |
| `server/src/infrastructure/security/managedAuth.ts` | Configure Better Auth identity, verification, session and Google-linking policy |
| `server/src/infrastructure/security/postgresAccess.ts` | Adapt verified sessions and relational document ACLs to `AccessService` |
| `server/src/application/ports/{access,workspace,mail}.ts` | Contracts for identity, workspace and delivery operations |
| `server/src/application/services/requireAccount.ts` | Common authenticated-account guard |
| `server/src/infrastructure/persistence/personalWorkspace.ts` | Idempotent creation/loading of the unique workspace row |
| `server/src/infrastructure/persistence/postgresWorkspace.ts` | Workspace lists, appearance, recipient invitations and notifications |
| `server/src/presentation/http/workspaceHttp.ts` | Parse/validate HTTP input and invoke injected operations |
| `server/src/infrastructure/mail/sender.ts` | Simple factory selecting SMTP or Resend |
| `server/src/infrastructure/mail/smtpSender.ts` | SMTP connections, TLS, DNS fallback and non-delivery verification |
| `server/src/infrastructure/mail/outbox.ts` | Durable leasing, bounded delivery retries and shutdown |
| `client/src/features/{access,workspace}/hooks` | Session/form/query state and interaction orchestration |
| `client/src/features/{access,workspace}/api` | Browser API adapters |
| `client/src/features/{access,workspace}/components` | Feature presentation composed from shared controls and hooks |
| `client/src/shared/ui` | Reused Button, Dialog, FormField, EmptyState and Pagination primitives |
| `client/src/shared/components/DocumentActions.tsx` | Reused document create/open form |
| `shared/themes.ts` | Persisted theme IDs and validation shared by client and server |

The implementation uses dependency injection, ports/adapters, a mail-provider factory, a transactional outbox and React component composition. Architecture tests enforce inward server imports, independent shared UI, controller/view separation, shared HTTP access and centralized buttons/dialogs. Persistence adapters also cannot import concrete security adapters.

## Validation results

| Check | Result |
| --- | --- |
| Server/client type checks and production build | Passed |
| Test TypeScript compilation | Passed |
| Unit/integration suite | 196 passed, 2 opt-in CRDT stress cases skipped |
| Full browser suite | 127 passed; 1 failed on the theme accessible-name issue described above |
| Auth/workspace browser rerun after the fix | All 3 passed, including theme/background persistence after reload and owner deletion |
| PWA/service-worker suite | All 6 passed |
| Standalone server bundle | Passed HTTP, two-client convergence, persistence/restart, history restore and production SQL startup |
| Deployment policy checks | 23 passed, 1 platform-specific shell case skipped on Windows |
| Dependency audit and third-party notices | Passed; no known vulnerabilities reported |
| Changed-file whitespace and configured-secret scan | Passed; no configured secrets found in changed source files |
| Neon connection | Passed |
| Configured Gmail adapter | DNS fallback, certificate-validated TLS and SMTP authentication passed; no email sent |
| Configured Google authorization URL | Correct configured client/callback; Google returned HTTP 302 without an immediate invalid-client or redirect-mismatch error |

The same-email Google regression exercises native authorization state/cookies, callback handling, account linking, SQL sessions and document permissions with a mocked provider response. It checks the original user/workspace IDs, chosen profile, appearance, owner access, repeated sign-in and continued password login. Unverified local/provider email is rejected.

The final appearance change hides decorative preview text only. Its affected browser flows and final production build were rerun; the PWA suite passed before that accessibility-only adjustment.

## Remaining live acceptance

Google's complete authorization-code callback and Client Secret validation still require interactive sign-in with the user's Google account. HTTP 302 from the authorization endpoint does not establish that the full callback succeeds. SMTP verification establishes connectivity/authentication, not delivery to an inbox or a user's confirmation click. No real verification/invitation message was sent during this review.

Docker CLI is installed, but Docker Engine was stopped, so container build/smoke checks were not run. Standalone bundle checks passed. This review did not deploy or modify the production service.

## Follow-up: actual development command

The user's recurring Vite `ECONNREFUSED 127.0.0.1:1234` exposed a gap in the checks above: they did not launch the actual parallel workspace `pnpm dev` command. In this Windows environment its `tsx watch` child remained alive without reaching application startup or binding a port. A separate backend launch worked, and restarting the parallel command reproduced the stalled startup.

The server development command now uses `node --watch --watch-preserve-output --import tsx src/index.ts`. The stale, verified project development processes were stopped and the actual root `pnpm dev` command restarted. It now starts both services. A source-file change was used to verify that the backend process restarts and binds port 1234 again.

Post-fix checks passed for `/api/auth/session` and `/api/readiness` both directly on port 1234 and through Vite on port 5173 (all HTTP 200). A browser check against the real local Vite instance showed the login/Google button without page errors or API 5xx responses. Server type checking and the standalone server build passed. The root development command remains running for the user.

Local environment files are loaded by the backend, correcting the README's older contradictory statement. Changes to `server/.env` require restarting the development command; native watch mode handles source-module changes.

## Follow-up: production/container acceptance

Docker Desktop was subsequently started to run the previously unavailable container checks. A fresh client production build used `SITE_URL=https://crdt.ngocanh2005it.site`; the Dockerfile built successfully as the local-only image `syncwrite:auth-deploy-check` from the working tree. This image was not published or deployed.

- The real container smoke check passed native production startup, verified-account login, SQL readiness, Origin guards, two-client convergence, persistent history and restart. It also checked the supported Node major, non-root UID, read-only filesystem, capability/memory restrictions and loopback-only host publication.
- The migration bundle from that exact image ran successfully against the configured Neon direct connection. Existing committed migrations remained repeatable.
- The rollback filesystem fixture passed in a disposable network-isolated Linux container. It verified standalone/container restoration, private recovery files, invalid-input refusal and preservation of newer document data.
- That fixture initially exposed CRLF in the Windows checkout's `deployment.env.example`. Linux environment examples now use LF, enforced through `.gitattributes`, so copying the reviewed examples to Linux does not add carriage returns to shell configuration values.
- Deployment preflight now also rejects short auth secrets and an allowed-origin list missing the production origin. Its actual embedded validation program has four new regression checks. Deployment policy tests total 27 passing cases and one Windows-specific skip.
- Activation now checks public `/api/readiness` and `/api/auth/session` in addition to internal readiness, public health and release identity. Linux shell syntax checks passed for the operational scripts.

Production uses `node server/dist/server.mjs`; neither the development watcher nor Vite is needed. The image build context excludes local credentials and dependencies. Real provider credentials remain server environment settings.

Before the first relational-auth rollout, the VM still needs the updated host tooling installed using `infra/linux/install-container-deployment.sh`, the production database/Google/mail settings in root-owned `/etc/syncwrite/server.env`, and the supervised legacy-data cutover described in `docs/authentication.md`. The Azure workflow invokes host-installed deployment tooling; it does not automatically synchronize those operational files or the local `.env`. These VM operations and a live production deployment have not been performed in this review.
