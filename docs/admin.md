# Document administration

The separate **`/admin`** page shows total recorded creations, current documents and deleted documents. Operators can search by title or ID, filter status and paginate. Same-title documents remain separate by ID. Counts include persisted documents and documents newly opened on the server, rather than only currently connected rooms.

## Enable operator access

User accounts and role assignment are deferred. The temporary operator boundary uses a backend-only **`CRDT_ADMIN_TOKEN`**. Without it, the admin API is disabled and returns HTTP 404; knowing `/admin` does not grant inventory or deletion access.

1. Generate a random key on the operator's machine, for example `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
2. Set `CRDT_ADMIN_TOKEN` in the backend environment with at least 32 characters. For the repository's systemd/container deployment, update `/etc/syncwrite/server.env` and restart the service. Never commit the key or use a `VITE_` variable.
3. Open `https://<hostname>/admin`, enter the key in **Khóa quản trị**, and select **Mở trang quản trị**. Local development uses `http://127.0.0.1:5173/admin`; export the variable to the backend process before `pnpm dev`.
4. The key stays in tab memory, not localStorage, sessionStorage, cookies or URLs. Locking or reloading the page requires it again. Changing the backend key and restarting invalidates the old key for subsequent requests.

The admin page is `noindex`, absent from the sitemap and loaded independently of the public homepage. Apply the updated Nginx configuration so `X-Robots-Tag` applies before JavaScript runs. Use the existing HTTPS deployment boundary. Development-branch CI does not activate these changes on the live demo.

For **Git Bash on Windows**, generate and copy the key before starting the app in the same terminal:

```bash
export CRDT_ADMIN_TOKEN="$(command node.exe -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")"
printf 'Key length: %s\n' "${#CRDT_ADMIN_TOKEN}"
# Continue only when the length is 64.
printf '%s' "$CRDT_ADMIN_TOKEN" | clip.exe
pnpm dev
```

Calling `node.exe` directly avoids a possible `node` alias that wraps `winpty` and fails with `stdout is not a tty` inside command substitution. Exporting a key in a local terminal only configures the local backend; the demo server needs its own environment setting.

## Inspect and delete documents

- **Tổng đã tạo** remains unchanged after deletion; **Đang còn** and **Đã xóa** show current state. **Người đang mở** counts connections, not authenticated accounts. Saved content size measures persisted Yjs state and excludes images, history and device copies.
- Select **Xóa tài liệu**, inspect the target and type its exact ID to confirm. For a legacy record without a recovered original ID, use its displayed storage key. Cancel or Escape leaves the document unchanged.
- The server commits a durable tombstone before blocking old REST/WebSocket requests and closing collaborators. Retirement waits for an in-flight save before purging files; later queued saves cannot recreate the document.
- Server deletion removes `.yjs` state, the contract sidecar, all historical snapshots and document-owned image files. Minimal identifiers/timestamps remain in `document-catalog.json` for counts and to prevent reusing the deleted ID across restarts.
- If cleanup fails, the ID stays blocked. The deleted filter shows **Chờ dọn file** and **Dọn file còn lại** retries cleanup. Retries do not increase deletion counts.
- Device drafts and off-host backups are not erased remotely. An open editor displays **Tài liệu đã bị xóa** and offers a raw local backup. Recovery requires a new document ID and deliberate import. A Yjs backup contains image URLs, not image bytes; recovering purged images requires a server backup containing `images/`.

## Legacy data and recovery

On first startup, the catalog imports existing `.yjs` files and recovers original IDs from matching history indexes when available. It never guesses an ID from its hash. Unknown legacy IDs remain administrable by storage key. Unknown historical creation dates remain unknown; deletions before the catalog existed cannot be counted retrospectively.

Back up the complete `CRDT_DATA_DIR`, including **`document-catalog.json`**, `history/` and `images/`. Existing backup scripts capture the full directory. Do not remove or roll back only the catalog while retaining newer data/clients: its tombstones are authoritative. A damaged catalog fails closed rather than discarding deletion records. Custom persistence without a purge adapter returns 501 instead of claiming successful deletion.
