# Application and document compatibility

The release and build values in the application version panel serve display and diagnostics only. Two different builds can collaborate when they support the same protocol and schema contract. The current contract in `shared/compatibility.ts` is:

```json
{ "protocolVersion": 2, "schemaVersion": 3 }
```

Protocol 2 adds restore-generation guards to Hocuspocus and Yjs. Schema 2 extends schema 1 with image nodes (`image`, with `src` and `alt`). Display titles live in `documentSettings.title`; collaboration keys are independent document IDs. Schema 3 adds optional image width in pixels, image alignment (`textAlign`, left by default) and the table, tableRow, tableHeader and tableCell nodes. Existing trees need no Yjs rewrite.

## Server checks

The client must send `protocolVersion=2&schemaVersion=3&restoreGeneration=<known generation>` in the WebSocket query parameters. The restore generation is a non-negative safe integer in canonical decimal form. The client may send `restoreGeneration=new` only with a new, empty local Y.Doc. After confirmation, the client must store the server-issued generation and reuse it when it reconnects. Do not assign a new generation to hydrated content. The server must not infer a baseline from missing or invalid metadata. It checks the contract and generation before loading a document, before every incoming message and before every outgoing message, including for an open session.

The server accepts a connection with a stateless message:

```json
{ "type": "compatibility", "contract": { "protocolVersion": 2, "schemaVersion": 3 }, "restoreGeneration": 0 }
```

A rejected connection closes with code `4409`. Stable reasons include `missing-or-invalid-contract` and `incompatible-contract`. Invalid document metadata also blocks access, and the server does not repair it with the baseline. A client that declares correct metadata is not authenticated. Authentication and authorization are tracked in issue #12.

The server stores the document contract in `<sha256(document-ID)>.contract.json` beside the `.yjs` file. A client cannot change this contract through a CRDT map. The server upgrades sidecars 1/1, 2/1, 2/2 and missing sidecars to 2/3. Historical snapshots with those contracts remain valid. Other contracts are not upgraded automatically. New snapshots record 2/3. Older clients are rejected before receiving nodes they cannot preserve.

The server reads an old raw `.yjs` file at generation 0. When it saves, it atomically writes a file with the header `CRDT-STATE-1\n` and JSON `{restoreGeneration, update}` where `update` is base64-encoded Yjs state. The generation and content change in one rename, which prevents a new generation from being stored with old content or the reverse. Tools that read the file directly must use `FileDocumentPersistence.load/loadRecord` and must not pass the envelope to `Y.applyUpdate`.

`GET /api/history/preview?doc=demo&id=snapshot-id` also returns a `precondition` tied to the live state when the preview opens. `POST /api/history/restore` requires an explicit `docName`, snapshot `id`, that marker and the `contract` in the JSON body.

```json
{ "docName": "demo", "id": "snapshot-id", "userId": "alice", "contract": { "protocolVersion": 2, "schemaVersion": 3 }, "precondition": "token-from-preview" }
```

Only history reads without a `doc` query parameter fall back to `default-doc`. Restore and metadata writes use the document named in the request body. A missing or invalid restore target returns HTTP `400`. A deleted target returns HTTP `410`, with no effect on other documents.

An incompatible caller or snapshot receives HTTP `409`, for example `{ "ok": false, "error": "incompatible-contract" }`, before any content changes. The check also applies when the document is not loaded. See [restore safety](restore-safety.md) for conflicts, save failures and sessions around a restore boundary.

## Browser drafts

The IndexedDB registry `crdt-editor-draft-registry` and store `documents` record the document name, active database, contract, known `restoreGeneration`, confirmation or quarantine state, and retained backups. Each draft uses the namespace `crdt-editor-document:<UUID>`. The application reads an old database named after the document with plain Yjs for backup. It does not attach content with an unknown schema or restore generation to Tiptap or import that content automatically into the shared document.

Local migration from 2/1 or 2/2 to 2/3 keeps the same database, raw Yjs content, verification and restore generation, and updates only contract metadata. Quarantined drafts, unknown schemas and protocol 1 drafts are never promoted. An older application cannot attach a 2/3 draft to its editor.

The first open requires a connection and compatibility confirmation before the application attaches the editor. A draft confirmed with the same contract can open offline. The server checks it again on reconnect. Hocuspocus BroadcastChannel is disabled so tabs cannot pass content around the server-side checks.

If the server rejects the client, the client stops editing and synchronization and marks the draft as quarantined. Reloading or updating the application does not resend a quarantined draft automatically. **Open a server copy** creates a new local copy and keeps the old copy in the backup list. The new copy still needs server acceptance. Do not delete or automatically merge the old copy.

**Download backup** exports readable UTF-8 Markdown with linked images and pipe tables. It reads the active document from memory or opens the archived database directly. The backup panel starts collapsed while editing.

**Advanced recovery data** exports JSON in the `crdt-editor-backup-v1` format. The file contains `docName`, `contract`, `restoreGeneration` (or `null` when unknown) and `update`, which is the complete base64-encoded Yjs state. An open draft backup takes the state directly from memory and includes edits that the application could not write to IndexedDB. Unknown nodes and attributes remain because the data does not pass through Tiptap or Markdown.

To inspect or recover a backup manually with Node.js and Yjs, read it in a trusted environment:

```js
import { readFile } from 'node:fs/promises';
import * as Y from 'yjs';

const backup = JSON.parse(await readFile('crdt-editor-draft-backup.json', 'utf8'));
if (backup.format !== 'crdt-editor-backup-v1') throw new Error('Unknown backup format');
const document = new Y.Doc();
Y.applyUpdate(document, Buffer.from(backup.update, 'base64'));
// Inspect using raw Yjs; choose an editor/migration that supports backup.contract.
```

There is no backup import UI. Import data into a document only after you verify the contract and decide how to handle the content. Do not pass an update with an unknown schema directly into a collaboration session. A backup file contains document content and must be handled as source data.

Operator deletion closes clients with code `4411` and permanently fences that document ID. Local drafts are quarantined with a deleted-document reason and remain available as raw backups. The new client cannot open a server copy under a deleted ID. See [operator administration](admin.md) for durable tombstones, cleanup and recovery limits.

## Deployment and limits

- Back up the document directory including images and snapshots, then deploy the 2/3 server and client together. The new server rejects schema 1 and 2 clients, protocol 1 clients and clients that omit metadata. Users must load the new application. Open sessions disconnect when the server restarts and the server checks them again before synchronization. Do not clear IndexedDB. The application keeps old local copies quarantined for backup and does not assign them generation 0 or the current generation automatically. Keep old PWA assets until users choose to update. After tables, image widths or image alignments have been saved, rollback requires restoring the matching pre-upgrade data and application together.
- PWA updates remain user controlled. Reload only after the application saves the draft and quarantine metadata. A save failure leaves the page in place. When no update is ready or the network is unavailable, the UI explains the state and still offers backup. Updating the application does not mean the client is synchronized with the server.
- The server caches sidecars in one process. `DocumentContracts.set()` is an internal integration point for operators and tests, not a migration API. An external file change requires a server restart. Concurrent contract changes from multiple processes are not supported. Do not increase the schema number and assume the content has been migrated.
- A real schema change requires a separate migration specification, backup plan and deployment order. No automatic conversion or lossless downgrade between schemas is guaranteed.
- Local data depends on browser storage capacity and eviction policy. Download a backup before you clear site data. Private browsing and browser eviction do not provide durable IndexedDB storage.

Tests in `tests/src/compatibility.test.ts`, `tests/src/local-draft.test.ts`, `tests/e2e/compatibility.spec.ts` and `tests/e2e/app-update.spec.ts` cover direct connections, reconnect and restart, restore, unknown nodes, backup, mobile behavior and real service-worker updates. Default logs do not contain document or draft content.
