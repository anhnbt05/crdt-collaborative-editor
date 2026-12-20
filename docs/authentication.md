# Authentication and document permissions

SyncWrite runs its account and authorization service in the same backend process as Hocuspocus. New documents use server-generated UUIDs and start with Restricted access and a single Owner. The CRDT document, history, restore generation, image representation and persistence formats are unchanged.

## User workflow

1. Register with an email, display name and a non-empty password of your choice (up to 256 characters). Sign in using that email and password. The header account menu supports display-name and password updates and sign-out.
2. Create a document from the existing home page. The server allocates its ID and records the signed-in user as Owner before the editor connects.
3. Open **Chia sẻ**. Enter the recipient's email and select a role. The server generates a single-use invitation valid for seven days. Use **Mở email để gửi lời mời** to compose the message in your email client, or copy the invitation and deliver it privately to the recipient. The recipient signs in or registers with the specified email and opens the invitation. The application does not require an SMTP service.
4. The Owner can change accepted collaborator roles, remove collaborators, cancel pending invitations and create a replacement invitation. An invitation is distinct from the normal collaboration link. A recipient must possess the invitation secret and sign in with the specified email. Registering an email alone does not let a user claim an invitation.
5. In general access, select **Restricted** or **Anyone with the link** and a role. The normal link is usable by guests when enabled. The effective role is the strongest of the explicit collaborator and link grants. Returning to Restricted removes the link grant.
6. Use **Nhận xét** to read document-level comments or add a comment when your role permits it. Comments are server-owned data independent of the Yjs content.

| Operation | Owner | Editor | Commenter | Viewer |
| --- | --- | --- | --- | --- |
| Read live content, images and history | Yes | Yes | Yes | Yes |
| Export Markdown / read comments | Yes | Yes | Yes | Yes |
| Add document comments | Yes | Yes | Yes | No |
| Change CRDT text, formatting, images and title | Yes | Yes | No | No |
| Change version metadata / restore a version | Yes | Yes | No | No |
| Invite, change roles, remove access, change general access | Yes | No | No | No |

## Server boundaries

- Passwords use salted asynchronous scrypt hashes with N=32768, r=8 and p=3, a memory-conscious configuration described by [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Random 256-bit opaque session tokens are stored as SHA-256 digests and expire after seven days. Cookies are HttpOnly, SameSite=Strict and Secure in production. Sign-out invalidates the server session. Password changes revoke other sessions. Existing Origin/fetch-site checks and a separate authentication attempt limiter apply.
- Hocuspocus requires an authentication frame before document setup. Its token is a protocol marker; the validated identity comes from the session cookie on the WebSocket upgrade. The authorization check runs during authentication and before every incoming message and outgoing document payload. Viewer/Commenter connections are read-only at the Yjs protocol boundary, including sync-step updates. Changes to roles or session identity close the affected connections. Client-provided `userId` is ignored as an authenticated identity.
- REST history listing, revision, preview, comparison, restore, metadata and image routes use the same document policy. Direct requests cannot bypass UI restrictions. Image response caching is disabled for protected resources.
- The existing operator inventory/deletion credential remains a separate host administration capability. It is not granted to ordinary document Owners.

## REST endpoints

All routes use same-origin cookies and JSON request bodies for mutations unless specified. `403 access-denied` covers absent or insufficient document access, including unknown IDs.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/auth/register` | POST | `{ email, name, password }` and session creation |
| `/api/auth/login` | POST | `{ email, password }` and session creation |
| `/api/auth/session` | GET | Current account or null |
| `/api/auth/logout` | POST | Revoke current session |
| `/api/auth/account` | POST | `{ name, password?, newPassword? }` |
| `/api/documents` | POST | Allocate a restricted document, return `docName` |
| `/api/documents/access?doc=ID` | GET | Effective role; Owner receives collaborator and link details |
| `/api/documents/access?doc=ID` | POST | Owner only. `{ email, role }` or `{ linkRole }`. `null` removes the grant. New email grants return `invitationToken` once. |
| `/api/documents/accept?doc=ID` | POST | `{ invitation }` from the private invitation URL |
| `/api/documents/comments?doc=ID` | GET/POST | List comments or submit `{ text }` |

## Upgrade and data migration

Back up the complete data directory, including `access.json`, with filesystem permissions that protect credentials, invitations, document metadata and comments. Use one server process per data directory. New access metadata is atomically replaced in `access.json` with mode `0600`; existing Yjs files, history, images and catalog remain in their original storage locations.

Legacy documents have no reliable owner identity. The upgrade fails closed for these IDs until an operator associates each document with an account. Register the intended Owner, verify their ownership externally, stop the server, and from a source checkout run:

```sh
pnpm --filter server exec tsx src/tools/assignLegacyOwner.ts /absolute/data-directory 'existing-document-id' 'owner@example.com'
```

The command verifies the document exists in the active catalog and refuses to overwrite an existing assignment. It preserves the original ID and all historical data. Restart the server and open the original link as the Owner. Repeat for each legacy document before reopening access. Do not assign unknown documents to the first account that requests access.

Existing anonymous IndexedDB drafts remain in their original databases. Account-specific drafts are isolated by account, document and edit/read capability; anonymous drafts use a tab identity. After ownership migration, the Owner can export previous anonymous drafts from the existing backup recovery panel. These drafts are never automatically merged into the account-scoped replica. Export outstanding drafts before upgrading when possible. A collaborator downgraded to read-only can export their previous editing draft from the backup panel. Already authorized tabs can continue editing locally while disconnected; a session and the last authorized role are cached in session storage for same-tab offline reloads. Reconnection revalidates server access before any writes. Local copies cannot be remotely withdrawn from a device that already received the content. Signing out removes the active account context, and does not delete the user's saved drafts. Use separate browser profiles on shared devices.

## Deployment and limitations

Deploy the client and server together. Use HTTPS and configure exact `CRDT_ALLOWED_ORIGINS` in production. The browser WebSocket and REST API must use the same site so that the session cookie accompanies both. `CRDT_PUBLIC_DEMO=true` adds demo limits and hides metrics; authentication and document authorization remain active. The access store is single-process, consistent with the existing deployment model. Account recovery via email and managed identity provider integration are future work. Email invitations are delivered through the user's email client. The app stores account email labels, and possession of an invitation is required before a grant is applied. The service does not provide a general mailbox verification or password reset service. Guest links are bearer capabilities and may be forwarded. See [security policy](../SECURITY.md) for remaining deployment risks.
