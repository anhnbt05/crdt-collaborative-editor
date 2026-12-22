# Authenticated document backend contract

This is the contract the Python document tools call. **The existing Hocuspocus
server does not implement these `/api/ai/*` endpoints yet.** Local preview is useful
without them, but cannot read or mutate editor documents. The application now has
Better Auth sessions and document-scoped authorization (ADR 0001); reuse those
services rather than introducing a second identity/ownership system. The AI client
still expects a Bearer contract, so a session integration adapter is required.
The three-role contract below also needs mapping to the application's Commenter
role (read/comment, no document-content edits). See the
[deployment and completion guide](../docs/chatbot-deployment.md).

## Identity and roles

The backend verifies the access token/session, including signature, issuer,
audience, expiry and account state as applicable. Do not trust unverified decoded
JWT claims, display names, body-supplied user IDs, or `X-User-Id` headers.
The agent forwards the user's bearer token; it never substitutes a shared admin key.

A minimal data model is:

```text
users(id, ...)
documents(id, owner_id, revision, deleted_at, ...)
document_members(document_id, user_id, role)
  UNIQUE(document_id, user_id)
  role IN {editor, viewer}
```

The owner comes from `documents.owner_id`; newly created documents belong to the
authenticated creator. Membership is document-specific, not a global account role.

| Document role | Read and RAG | Edit | Delete/manage sharing |
| --- | --- | --- | --- |
| viewer | Yes | No | No |
| editor | Yes | Yes | No |
| owner | Yes | Yes | Yes |

Creating a document is an account capability. The agent currently has no tool to
change membership or grant permissions. Apply the same policy to WebSocket
admission/messages, history/preview/compare/metadata/restore, attachments and every
new document API. Protecting only AI endpoints does not secure the anonymous editor;
the repository's [security scope](../SECURITY.md) already requires this broader work.

## Endpoints

All endpoints take `Authorization: Bearer <user-access-token>`. The Python client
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
`has_more`. The initial lexical retriever only searches this page.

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

The body contains a title change, one exact text replacement, or both:

```json
{"find_text":"Original sentence.","replacement":"Revised sentence."}
```

Require owner/editor access and the expected revision. Verify the original passage
occurs exactly once. Map the plain-text span to editor/CRDT positions and apply a
transaction through Hocuspocus/Yjs, preserving formatting outside the affected span.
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

The current retriever reads the first 20 accessible documents, considers the first
60K characters of each, chunks into 1000 characters with 200 overlap, scores
keywords and returns at most five passages with document/revision/offset metadata.
It explicitly reports limited coverage; it is not semantic/vector search.

For larger collections, add an authorized search endpoint or a revision-aware
hybrid index. Update or remove indexed content on edit/deletion and apply current
ACLs before returning passages to the model. Redis conversation storage does not
provide this document retrieval/indexing capability.
