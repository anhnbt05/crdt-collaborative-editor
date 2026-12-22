# Retire the workspace notification feed

Status: accepted by the project owner on 2026-12-22. Supersedes the in-app notification feed in ADR 0001.

Pending document invitations are the single collaboration inbox. The recipient can accept or decline them, and the navigation badge counts pending invitations. Email delivery remains optional, defaults on, and commits to the outbox in the same transaction as the invitation. Email verification, document permissions and mail-worker delivery remain unchanged.

Remove the notification UI, client requests, shared response field, HTTP read endpoint, application port and SQL read/write operations. The workspace overview no longer queries or returns duplicate notification records. The retired endpoint returns 404. Do not change applied migration files or snapshots.

## Database retirement boundary

The old `syncwrite.notifications` table and its schema declaration remain only for the previous deployable image. CD deliberately applies additive migrations while that image is still serving requests. Dropping the table in that step would break the previous workspace endpoint and code rollback. The current application neither reads nor writes the table.

After the previous image is no longer a rollback target:

1. Back up PostgreSQL if the obsolete feed records need to be retained. They contain no invitation acceptance state.
2. Run `server/maintenance/retire-workspace-notifications.sql` using the direct database connection. It drops only the old feed table, with bounded lock/statement timeouts and no `CASCADE`. Invitations, memberships, documents, accounts and email outbox records remain intact.
3. Remove the compatibility declaration from `schema.ts` and generate the next Drizzle migration/snapshot. Use `DROP TABLE IF EXISTS` in that migration so databases already cleaned by the maintenance script and fresh installations converge. Preserve all historical migrations.

An image that still uses the removed table cannot be restored by code rollback after this cleanup. Recreate its historical table schema first if that older image is required. This maintenance SQL is intentionally excluded from automatic deployment migrations.
