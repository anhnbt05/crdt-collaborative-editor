# Authenticated document backend contract

The Node backend implements these endpoints using Better Auth, document-scoped
authorization and live Hocuspocus/Yjs state. The browser calls the same-origin
`/ai-api/v1/*` gateway with its existing session cookie. Node gives Python a new
opaque delegation for that HTTP request; Python passes it back on `/api/ai/*`.
The original session credential stays inside Node. See the
[deployment and completion guide](../docs/chatbot-deployment.md).

## Identity and roles

The backend resolves the opaque token to an authenticated account and rechecks
the original session. Delegations expire after 180 seconds and are revoked when
the gateway request completes or disconnects. Chat requests receive read access;
only a human POST to `/ai-api/v1/actions/{id}/confirm` authorizes that action ID
to write. There is no shared admin key, copied cookie or model-visible credential.
Direct Better Auth cookies/tokens cannot substitute for an AI delegation.

A minimal data model is:

```text
users(id, ...)
documents(id, owner_id, revision, deleted_at, ...)
document_members(document_id, user_id, role)
  UNIQUE(document_id, user_id)
  role IN {editor, commenter, viewer}
```

The owner comes from `documents.owner_id`; newly created documents belong to the
authenticated creator. Membership is document-specific, not a global account role.

| Document role | Read and RAG | Edit | Delete/manage sharing |
| --- | --- | --- | --- |
| viewer | Yes | No | No |
| commenter | Yes | No | No |
| editor | Yes | Yes | No |
| owner | Yes | Yes | Yes |

Creating a document is an account capability. Only owners may read sharing or
propose email invitations, role changes and revocations. All writes require
explicit approval; the agent has no tool for confirming its own proposals.

## Endpoints

All endpoints take `Authorization: Bearer <opaque-delegation>`. The Python client
uses fixed paths and does not follow redirects. Error bodies must not expose
document content, secrets or stack traces.

### Session

`GET /api/ai/session`

```json
{"user_id":"verified-user-id","can_create_documents":true}
```

Return 401 for missing/invalid/expired identity. A 404 here becomes
`backend_auth_contract_not_implemented` in the agent, before calling Gemini.

### List accessible documents

`GET /api/ai/documents?limit=20`

```json
{
  "documents":[{"id":"document-id","title":"Report","revision":"opaque_revision","role":"editor"}],
  "has_more":false
}
```

Filter ACLs before pagination. Do not disclose inaccessible document IDs/titles.
Return at most 20 non-deleted documents; indicate additional results with
`has_more`.

### Search documents

`POST /api/ai/search` with `{"query":"quarterly report"}` (at most 1,000 characters):

```json
{"document_ids":["document-id"],"has_more":false,"incomplete":false}
```

Return at most ten candidates the account owns or was invited to, best match first.
`has_more` means further documents matched. `incomplete` means some accessible
documents could not be indexed in time or read, so an empty result is not conclusive.
The query travels in the body because URLs can reach access logs. Candidates carry no
content: the agent reads each one through the endpoint below, which rechecks access.

The document-list endpoint is for browsing; neither search mode is limited to that page.

### Search hybrid passages

`POST /api/ai/search`, with `{"query":"natural-language question"}`.

```json
{
  "sources":[{"document_id":"document-id","title":"Report","revision":"opaque_revision","start":0,"text":"Relevant passage"}],
  "coverage":"indexed_accessible_documents",
  "retrieval":"hybrid",
  "degraded":false,
  "indexing_pending":false
}
```

Request this response using `X-SyncWrite-Search: passages-v1`. It requires hybrid
search enabled on Node. Otherwise the endpoint returns the keyword candidate
contract above, which the Python retriever also supports. Accept only a
nonblank query of at most 1000 characters. Search the user's owned and explicitly
shared documents across the index, not just the first list page. A public link
alone does not make a document discoverable through corpus search. There are at
most five passages of 1200 UTF-16 code units each. `start` is a UTF-16 source offset.
Recheck the current session, document permissions, tombstones and live content
before exposing passages. Sources use current revision tokens, even when a
formatting change did not require new embeddings.

`retrieval: "lexical"` and `degraded: true` mean query embedding failed; full-text
search still ran. `indexing_pending` means owned/shared documents need indexing
or stale candidate passages were excluded. The assistant must not treat an empty
result as proof a document does not exist. See
[index lifecycle and limits](../docs/document-search.md).

### Read Live state

`GET /api/ai/documents/{id}`

```json
{
  "id":"document-id","title":"Report","revision":"opaque_revision","role":"editor",
  "text":"Plain text extracted from the document's Live state"
}
```

Return a consistent capture of text, title and revision. Text is capped at 100K
characters by this contract; larger documents need a range/search extension.
Do not present an old Historical snapshot as current Live state.

Revision tokens are opaque ASCII `[A-Za-z0-9_-]+`, at most 200 characters. Change
them when content, formatting or title changes, including Restore. They protect
agent edits and do not replace Restore precondition, Restore generation or
Version metadata revision.

### Create

`POST /api/ai/documents`, with `Idempotency-Key: <action-id>`:

```json
{"title":"New report","text":"Initial content"}
```

Recheck create permission, generate the ID and owner server-side, initialize through
the editor's Yjs/schema adapter, and return 201 with `id` and `revision`. Do not
accept owner/membership declarations from this request body.

### Update

`PATCH /api/ai/documents/{id}`, with:

```http
Idempotency-Key: <action-id>
If-Match: "opaque_revision"
```

The body contains a title change, one exact text replacement, an append, or a
title combined with one content change. Titles are limited to 80 characters,
content changes to 16,000 characters:

```json
{"find_text":"Original sentence.","replacement":"Revised sentence."}
```

Require owner/editor access and the expected revision. Verify the original passage
occurs exactly once. Map the plain-text span to editor/CRDT positions and apply a
transaction through Hocuspocus/Yjs, preserving formatting outside the affected span.
The current adapter supports replacement within one Y.XmlText node; replacement
across blocks returns `replacement_crosses_blocks` (409). Use
`{"append_text":"A new paragraph.\nAnother paragraph."}` to add paragraphs.
Do not replace the entire rich-text document with flattened text or write storage
files behind active collaboration sessions.

Serialize the revision check and mutation with incoming document updates; do not
leave an asynchronous gap between the final check and commit. Return 200 with
`id` and a new `revision`, or 409 without applying a conflicting edit.

### Delete

`DELETE /api/ai/documents/{id}`, with the same idempotency and If-Match headers.
Require owner access and the expected revision, then reuse the existing tombstone,
session-disconnection and cleanup orchestration. Return 200 `{"deleted":true}`.
Do not route user operations through the shared admin credential.

### Document sharing

`GET /api/ai/documents/{id}/sharing` requires owner access and returns:

```json
{"id":"document-id","revision":"sharing_revision","members":[{"email":"linh@example.com","role":"viewer"}],"link_role":null}
```

Members combine accepted collaborators and unexpired invitations. This revision
tracks sharing state independently from the document content revision.

`PATCH /api/ai/documents/{id}/sharing` uses the same action ID/If-Match headers and
`{"email":"linh@example.com","role":"commenter"}`. A null role revokes access
or cancels an invitation. SQL commits the membership/invitation, email outbox and
approval receipt in the same transaction under a document lock. Replays do not
send another invitation. AI responses never include private invitation tokens.
The chatbot does not manage workspace-wide members, system accounts or link access.

### Commit and retry boundaries

Yjs writes are staged on a clone. The updated state and server-owned receipt are
saved atomically before applying to the live document; receipts are outside the
client-editable Yjs state. Content commits share the history/restore queue and
fence incoming collaborative messages while saving. Delete receipts live with the
tombstone; creation first reserves a stable document ID. Receipts last up to 24
hours, with bounded capacity. This requires the existing single Node writer.

Python proposals are single-use, expire in five minutes, and disappear on restart.
No automatic write retry runs after a failed or disconnected confirmation. A
timeout can mean the write committed: inspect the document before proposing again.
Closing/reloading the panel restores chat text, not pending approval cards; ask
for a fresh proposal to review current content and permissions.

## Approval, replay and idempotency

The model's `propose_*` calls only create a server-held pending action. A separate
authenticated request confirms its exact payload. Pending actions are user-bound,
expire after five minutes and are single-use. No model tool can invoke confirmation.

The backend must recheck current ACLs and revision at execution, even if approval
was prepared earlier. Bind idempotency keys to user, method, resource and payload
hash; replaying an identical request returns its original result, while changing
the request under the same key is rejected. Persist the key/result atomically
with the mutation and define a retention period before deployment.

Cached assistant answers can contain document-derived text. The agent records
referenced document IDs and rechecks current read permission before returning
or replaying that conversation. Revoked access cannot be bypassed through Redis.

Errors: 401 identity required; 403/404 forbidden/missing under the backend's
anti-enumeration policy; 409 stale revision/conflict; 429 rate limit. Audit actor,
operation, document ID and result, not raw content or credentials.

## RAG integration limits

`syncwrite.document_search` stores the distinct lowercase words of each document's
title and text, not the text itself. A search first reindexes accessible documents
whose `documents.updated_at` changed since they were indexed, for up to five seconds;
the next search continues with the rest. No backfill command is required. Edits become
searchable once the editor saves them, normally within a few seconds.

The backend ranks documents by matched words, weighting rare words higher. The agent
reads up to ten candidates from Live state, chunks them into 1000 characters with 200
overlap, scores keywords and returns at most five passages with document, revision and
offset metadata. This is keyword matching: synonyms and words typed without Vietnamese
diacritics do not match. Documents over 100K characters are never candidates.

Deleting a document erases its words in the same transaction. Redis conversation
storage does not provide document retrieval or indexing.

The backend searches PostgreSQL full-text and pgvector projections across owned
and explicitly shared documents. Background indexing is eventually consistent;
`indexing_pending` and `degraded` describe known coverage and embedding limitations.
Current permissions and live-content fingerprints are rechecked before passages
are returned. The inherited 100K-character live-read limit still applies.

See [document search operations](../docs/document-search.md) for activation,
chunking, model changes, deletion cleanup, retries and evaluation limits. Redis
conversation storage is separate from this document index.
