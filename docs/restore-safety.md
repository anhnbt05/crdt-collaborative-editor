# Restoring content and offline drafts

A preview is a read-only snapshot with an explicit timestamp. Restore requires confirmation because it replaces the shared document's content, formatting and font for every collaborator. Canceling the confirmation sends no restore request. Before replacing content, the server keeps a snapshot of the live state being replaced so users can restore that snapshot later.

The restore precondition is a document-specific token returned by preview. A content, formatting or font change invalidates an old token. Presence and display-name changes leave it valid. The token does not survive a server restart. The server checks it again after backup I/O, then blocks old updates at the point of application while saving the new state. At most one of two restores with the same token can succeed, even when the target content is identical. The UI reports a conflict, keeps the preview and requires **Review changes** before a new confirmation. It does not retry automatically.

Before mutation, the API rejects a request with HTTP 409 and `{ok:false, applied:false, error}` for `missing-or-invalid-precondition`, `stale-preview`, `snapshot-not-found` or `restore-generation-exhausted`. Contract failures retain their own reasons. The same rules apply to loaded and unloaded documents. **Review changes** closes the preview and history and returns focus to the shared document. The user must reopen history and select a snapshot to obtain a fresh preview before confirming again.

The content fingerprint uses node structure, attributes, text and marks, and font. XML strings can confuse text containing tags with actual formatting, so they are excluded from the fingerprint. Old snapshots remain readable. The first save after an upgrade may create an additional snapshot because the hash format has changed.

Each persisted restore increments the server-managed restore generation. The generation and state are written atomically in one file. During commit preparation, old connections become read-only. At commit, the server closes them with code 4410 and reason `document-restored` before sending the new content. Queued incoming messages must also pass the generation check. CRDT metadata cannot change the generation. A reconnect with the wrong or missing generation closes with 4410 and reason `restore-generation-mismatch` before initial synchronization. The [protocol 2 contract](compatibility.md) defines the baseline and rollout.

An online tab whose updates have all been confirmed saves the old copy, creates a new Y.Doc and opens the server copy after restore. A tab with unconfirmed updates or an offline draft from an old generation stops editing, quarantines its Y.Doc and offers a readable Markdown backup. The advanced recovery controls also provide the original Yjs state. The client takes the backup before applying any restore update to the draft. **Open a server copy** creates a new local namespace and keeps the old copy in the backup list. Reloading or updating the PWA preserves quarantine and does not merge the old copy automatically. Without a restore, clients with the same contract and generation continue to edit offline and merge normally.

For example, Alice and Bob first synchronize the same document. Alice disconnects and edits her offline draft while Bob restores an earlier snapshot through version history. When Alice reconnects or reloads, her draft is kept separately and synchronization stops. Its backup still contains her edits and the content she was editing before Bob's restore. Alice can explicitly open the server copy, including any further edits by Bob, while retaining the original backup. The two-device browser tests in `tests/e2e/history/offline-backups.spec.ts` cover both reconnect and reload with independent IndexedDB storage.

A backup or state-save failure returns HTTP 503 with `applied:false` and `restore-save-failed`. It leaves the generation and live state unchanged. If the state and generation commit but the history record fails, the API returns 503 with `applied:true` and `restore-applied-history-unavailable`. The content has changed and the new generation remains mandatory. Check the server document and history before trying again. This error response represents an applied restore. The pre-restore snapshot remains available. The filesystem has no shared transaction across state and the history index, so the API explicitly reports this partial result.

Retention is limited to 200 unpinned snapshots and 20 [pinned versions](history-metadata.md). Local drafts depend on IndexedDB policies, so download a backup before clearing site data. Tokens and generations do not replace authentication or authorization, and clients can still forge metadata (#12). Only one server process is supported. Schema migration, automatic backup import or merge, and multiple processes sharing the same data store are outside the current scope.

## Regression checks

Run the browser scenarios with `pnpm --filter tests exec playwright test e2e/history`. Each test starts a fresh server with a temporary directory. `fixture.ts` routes the browser's collaboration socket, history requests and images to that server. A second independent browser context must call `history.attach(context)` before opening a document.

| Scenario | Check |
| --- | --- |
| Deleted default document | `tests/src/document-admin.test.ts` deletes it through the admin API and restarts against the same directory. Other documents retain read, pin, rename and restore access. |
| Wrong or missing target | `tests/src/restore-safety.test.ts` sends invalid names with a valid default document preview. Only an explicit target can advance the generation. |
| Selection during a slow preview | `preview.spec.ts` delays the first response, switches snapshots and checks the restore target and live content. It also checks that refreshing preserves a collapsed group. |
| List updates | `tests/src/history-model.test.ts` checks grouping, late responses, author updates and expired snapshots. |
| Full-page confirmation | `restore-dialog.spec.ts` checks a deleted default document, spacing at two screen widths, retry after a simulated failure and a warning after a partial save. |
| Concurrent edits | `restore-safety.spec.ts` checks stale previews, cancellation, explicit review and competing restores. |
| Disconnected drafts | `offline-backups.spec.ts` checks reload, reconnect, pending edits and downloaded file contents. |
| Image and table round trip | `rich-restore.spec.ts` restores a centered image and a three-column table. The other device's Markdown still contains its two-column edits. |
| Read-only history and metadata | `comparison.spec.ts` and `metadata.spec.ts` check live comparisons, keyboard access, pinning and conflicts. |

Run the server scenarios with `pnpm --filter tests exec vitest run --config vitest.unit.config.ts src/document-admin.test.ts src/restore-safety.test.ts`. Use synthetic documents for these checks and keep local user data out of fixtures.

After `pnpm build`, run `pnpm test:deployment` to check the standalone server bundle. The test waits for each edit to appear in history before restarting the process. It then compares the live document with the original snapshot before and after restoring it. Two clients can display the same text before the server has persisted a new version.
