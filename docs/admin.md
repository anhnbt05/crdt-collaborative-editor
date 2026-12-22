# Account-based administration

Both the main login form and `/admin` accept an email or username. Provisioned administrators use their username and password. Signing in as an administrator opens the administration dashboard directly. Administrators do not receive personal workspaces. A normal account is denied administration even if it owns documents. An existing valid administrator session opens the dashboard directly and survives page reload. Sign-out revokes that session through the normal account flow.

## Provision and recover an administrator

Run migrations first, then use the trusted operator CLI from the repository:

```sh
pnpm --filter server db:migrate
pnpm --filter server db:admin admin
```

The CLI generates a random password and prints it once when it creates the account. Store the output privately. A repeated command preserves the existing password. To explicitly replace the password and revoke that account's sessions:

```sh
pnpm --filter server db:admin admin --reset-password
```

An operator can supply a password through the temporary `SYNCWRITE_ADMIN_PASSWORD` environment variable (8–256 characters), rather than through command-line arguments. Remove the variable after use. Usernames are unique, normalized to lowercase, and contain 3–30 ASCII letters, digits, underscores or dots. Passwords are case-sensitive and have no uppercase/symbol composition requirement. There is no committed/default password, environment key or browser key-entry flow.

The standalone image includes the same tool at `server/dist/provision-admin.mjs`. Run it as a supervised one-off using the production environment's direct database connection. Do not put credential output into CI logs. Provisioning does not send email or require a mail provider. These trusted username identities have an internal non-routable address to satisfy the auth library's required schema; ordinary registrations retain email confirmation. Mail-based verification/recovery is blocked for internal identities; recovery uses this tool.

The system role is stored in `users.system_role`, separate from document roles. Public signup/profile requests cannot provision usernames or set this role. Every admin API checks the current SQL session and role; changing a role or revoking sessions takes effect on subsequent privileged requests. An administrator cannot delete the currently authenticated account. Document editing still follows the document's own collaboration grants.

## Inventory and deletion

The dashboard lists recorded document creations, active/deleted documents, ownership and users. Search, status filters and pagination retain their existing behavior. Same-title documents remain separate by ID. User rows show names and email addresses or usernames, with document and active-session counts. The only user-row action is deletion. User-editing and session-revocation APIs are not exposed by the dashboard. Administrator credential recovery remains available through the trusted operator CLI.

Deleting a document requires its exact ID (or displayed storage key for legacy records). The service records a durable tombstone before closing collaborators and purging Yjs state, history, contracts and images. A partial file cleanup can be retried; stale clients cannot recreate the deleted ID. Device-local drafts and downloaded backups remain on their devices.

Back up both SQL and the full managed data directory, including `document-catalog.json`, history and images. Image rollback is separate from relational data recovery. Keep the existing HTTPS/Origin/rate boundaries. The admin route remains noindex, excluded from the sitemap and lazy loaded. Production activation still requires installing the updated image/operational scripts and applying migrations.
