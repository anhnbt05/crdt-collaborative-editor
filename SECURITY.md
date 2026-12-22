# Security policy

SyncWrite v0.1.0 is being prepared as an **sample-data collaboration sandbox**. It is not suitable for private or sensitive documents. No stable production support window or response-time SLA is promised yet; fixes are developed against the default branch.

## Report a vulnerability

Use GitHub's private vulnerability reporting on the repository **Security → Advisories → Report a vulnerability**, if enabled. The owner must enable private vulnerability reporting before announcing a public demo. If that option is unavailable, contact a repository maintainer through a private contact listed on their GitHub profile and request a secure reporting channel. Do not open a public issue containing an exploit, private document, credential or access URL. A dedicated security contact address is still pending maintainer configuration.

Include the affected commit/build, environment, minimal sample-data reproduction, impact and suggested mitigation. Remove secrets and personal information. Disclosure timing should be agreed privately with maintainers.

## Trust model

- Documents default to Restricted access with an Owner, explicit collaborator grants and optional link access. The server validates session cookies for account identity and checks permissions on REST and WebSocket operations. See [authentication and RBAC](docs/authentication.md).
- The administrator inventory/deletion API requires an authenticated account with a current SQL administrator role. Origin validation reduces cross-site browser attacks. Account identity comes from authenticated sessions.
- HTTPS protects traffic in transit to the proxy. The server and anyone with host/disk access can read persisted documents and history. IndexedDB can be read by scripts executing on the same origin and by the device's user.
- Server restore checkpoints and generations protect against accidental concurrent/stale restores. They do not authorize the caller.

## Controls included

Production requires exact HTTPS origins. HTTP and WebSocket boundaries validate origins, document-name length, JSON type/size and request/connection/message limits. Demo mode hides metrics and caps room admission, including persisted rooms. JSON/API responses use `no-store`, `nosniff` and `noindex`. Oversized WebSocket frames are rejected before protocol decoding.

Nginx adds TLS, security headers/CSP, per-IP rate and connection limits, private backend routing, no-referrer policy and logs without query strings. The systemd unit runs without root with read-only application files, restricted writable paths and a memory ceiling. Preview HTML stays in a sandbox with scripts disabled and an additional CSP. Existing serializers escape unsupported/untrusted document content.

The application limiter deliberately ignores forwarded IP headers. Behind the single proxy its HTTP quota is shared across the instance; Nginx enforces per-IP quotas. The included deployment is for one VM and is not a distributed rate limiter.

System administration requires a valid account session and the current SQL `system_role='admin'`; bearer operator keys are not accepted. Administrator checks bypass the bounded document/account caches, so subsequent privileged requests observe session revocation and role changes. Trusted operator provisioning creates username/password administrator identities without requiring mailbox setup; public signup/profile requests cannot grant system roles or provision usernames. These identities use an internal non-routable address solely for the auth library's required schema; mail recovery is blocked and credential recovery uses the operator tool. Credentials use the established password adapter and native HttpOnly session cookies. Resetting administrator credentials through the tool revokes existing sessions. The inventory/DELETE endpoints retain Origin/rate controls, no-store/noindex responses and confirmation requirements. An administrator cannot delete their currently authenticated account. Durable deletion tombstones fence stale clients and are included in server backups; local drafts and off-host copies are not remotely erased.

## Residual risks and deployment gate

Per-message limits do not cap accumulated CRDT document size or lifetime disk growth. Repeated edits, metadata traffic and retained snapshots can consume resources; room reservations are released only through operator deletion, with no automatic expiry. Monitor memory, disk, HTTP 429/5xx, restart frequency and certificate expiry. Public hostile traffic can still exhaust a sandbox. Keep a network allowlist or access gateway in front of it until the operator has reviewed these limits, monitoring and backup behavior. No public deployment has been verified in this checkout.

Authentication and role enforcement cover WebSocket admission/messages and document REST routes, including direct history and image requests. Before hosting sensitive documents, define retention, deletion, abuse handling, account recovery and encryption requirements. The access store is single-process and email invitations use user-delivered secret links.

Do not log document content, user-provided URLs, authentication headers or environment values. Never store API keys in Vite variables. Keep data and backup directories outside the web root; treat backups as sensitive even for a demo. A successful secret/dependency scan is a point-in-time result, not proof of absence of vulnerabilities.

For a leaked credential: revoke/rotate it first, assess access, then coordinate any Git-history rewrite with contributors. Do not rewrite history or delete evidence automatically. See [deployment](docs/deployment.md) for backup and rollback steps.
