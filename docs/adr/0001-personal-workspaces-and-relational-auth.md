# Personal workspaces and relational authentication

Status: accepted by the project owner on 2026-12-20.

The in-app notification feed and its runtime storage usage are superseded by [ADR 0003](0003-retire-workspace-notifications.md). Invitation emails remain supported.

Every verified regular account has exactly one personal workspace. A unique owner constraint enforces this invariant. Workspace name, theme and background are private account preferences; they do not grant access to another account's workspace. Collaboration remains scoped to individual documents through Owner, Editor, Commenter and Viewer roles. There is no team membership or workspace-wide inherited access.

Neon PostgreSQL stores account identities, sessions, personal workspaces, document ownership, memberships, invitations, comments, notifications and the mail outbox. Better Auth owns password/Google authentication, email verification and session cookies. Drizzle defines the relational schema and versioned migrations. SQL adapters remain outside application/domain modules.

The existing Yjs document, history, restore-generation, tombstone and image formats remain in the managed data directory. SQL stores the document catalog projection needed for personal document lists. Authorization and tombstones both apply before a protected operation. Document title changes pass through the Yjs document so the editor and SQL projection agree.

Legacy account labels are not proof of mailbox control. Imported users retain their IDs and password compatibility, but start unverified and must verify email before obtaining an application session. Legacy sessions are not imported. Existing explicitly assigned ownership is preserved; unassigned anonymous documents require an operator decision.

Email verification uses an explicit button in the email and a confirmation action in the application. Verified Google identity satisfies email ownership verification. Invitation notifications default on and can be disabled by the sender without granting a way around account verification. Verified recipients may accept invitations from their authenticated personal inbox; private invitation URLs remain supported.

Email/password and Google are authentication methods for the same user when both verified email addresses match. Google links to the existing user ID without creating another personal workspace or changing ownership, document permissions, password or the chosen profile. The initial local email confirmation remains required before implicit linking; unverified provider email and different-address linking are rejected.

The supported collaboration topology remains a single backend process with one filesystem data directory. Moving relational data to Neon does not make Yjs rooms, history coordination or file stores safe for multiple writers. A bounded authorization cache is invalidated on account/permission mutations; asynchronous WebSocket checks are fenced against permission changes while they await SQL.
