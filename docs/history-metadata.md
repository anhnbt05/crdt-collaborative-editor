# Naming and pinning versions

In version history, select a snapshot and choose **Name and pin**. Collaborators share the name and pinned state, and both survive a server restart. **Show pinned only** makes important versions easier to find. Names and pinned states also appear when you preview a snapshot or select a comparison source. A snapshot is always identified by its ID, never by its name.

The name is single-line text with leading and trailing whitespace removed. It is limited to **80 Unicode code points** and may repeat or be empty. A combined emoji can use more than one code point. Naming a snapshot does not pin it or guarantee that it survives history cleanup.

Each document retains at most **200 unpinned snapshots and 20 pinned snapshots**, for at most 220 versions. Pinned snapshots do not use the capacity reserved for the 200 regular snapshots. When 20 snapshots are pinned, the server rejects another pin and does not unpin a different snapshot automatically. The quota limits snapshot count rather than bytes, so large snapshots can still use substantial disk space.

Unpinning returns a snapshot to its original position in the history order. If it is still among the 200 most recent regular snapshots, its name and content remain unchanged. If it is too old, the UI requires **Unpin and clean up** confirmation before removing it from history. Cancel leaves the snapshot pinned. The server checks again while it processes the request, including when a new snapshot has just appeared. A request without confirmation is rejected when it has become a cleanup operation.

Version metadata has its own revision. Two users who edit from the same revision cannot overwrite each other silently, and the later writer receives a conflict. **Reload metadata** updates the revision and keeps unsaved input available for comparison. The user decides whether to save again. This revision is independent of the content revision, restore precondition and restore generation. A metadata operation does not modify Yjs, create a snapshot, make a comparison result stale or extend a restore approval.

Other clients receive updates when they refresh or through the existing history polling. Metadata does not save offline. A network error keeps the input and does not report success. If the response is lost after the server saves, reload the metadata before retrying so you can determine the actual result.

## HTTP

History entries also include `name`, `pinned` and `metadataVersion`. When an older entry omits these fields, the client reads an empty name, an unpinned state and version 0.

`POST /api/history/metadata` accepts:

```json
{
  "docName": "demo",
  "id": "snapshot-id",
  "metadataVersion": 0,
  "name": "Client review",
  "pinned": true
}
```

Only properties present in the request change. At least one of `name` or `pinned` is required. `metadataVersion` must be a non-negative safe integer. `confirmRemoval: true` is used only after the user confirms cleanup caused by unpinning. The server never increments the revision and retries an old request automatically.

Success returns `{ "applied": true, "entry": { "id": "…", "name": "…", "pinned": true, "metadataVersion": 1 } }`. `entry: null` means that cleanup removed the snapshot after a confirmed unpin. If the index commits but file cleanup fails, the response still reports `applied: true` with `cleanupFailed: true`. A snapshot that is no longer retained is unavailable through the API even if its file could not be deleted. Do not repeat the destructive operation to handle that warning.

Errors return `{ "applied": false, "error": "…" }`:

| HTTP | Reason | Meaning |
| --- | --- | --- |
| 400 | `invalid-metadata` | Data or revision is missing or has the wrong type, or the name is too long, has multiple lines or contains control characters |
| 404 | `snapshot-not-found` | The snapshot is missing, expired or belongs to another document |
| 409 | `metadata-conflict` | The revision is stale. Reload the metadata before trying again |
| 409 | `pin-limit-reached` | The document already has 20 pinned snapshots |
| 409 | `unpin-confirmation-required` | Unpinning will remove the snapshot and needs confirmation |
| 409 | `metadata-version-exhausted` | The metadata revision cannot increase safely |
| 503 | `metadata-save-failed` | Metadata did not commit, and the previous snapshot and index remain |

Responses send `Cache-Control: no-store`. Metadata and retention operations are serialized per document within one server process. The index changes before file cleanup, and a failure before commit does not delete the snapshot. Only one process may use the data store. General orphan cleanup, byte quotas and a dedicated metadata WebSocket are outside the current scope.

Access still uses the current mechanism. The `userId` and presence state are not authentication or proof of ownership. Authentication and authorization are tracked in #12. Preview, comparison and restore continue to follow the compatibility contract and the checks in [restore safety](restore-safety.md).
