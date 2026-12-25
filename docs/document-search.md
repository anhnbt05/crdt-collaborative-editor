# Indexed document search

The document assistant uses weighted PostgreSQL full-text search and exact pgvector
similarity search. Reciprocal rank fusion combines up to 40 candidates per branch;
the backend validates up to 30 combined candidates and returns up to five current,
authorized passages. Search is scoped to owned and explicitly shared documents.
It does not enumerate documents from public links or invitations.

## Enable

1. Apply the checked-in migrations using the existing direct database connection:

   ```sh
   pnpm --filter server db:migrate
   ```

   Migration `0007_hybrid_document_search.sql` enables `vector`, creates the projection,
   passage and durable-job tables, and installs deletion cleanup. Use a migration
   role permitted to enable the extension. The feature checks its schema on startup
   when enabled; ordinary chat does not require enabling document search.

2. Configure the Node backend, in `server/.env` or the hosting environment:

   ```dotenv
   DOCUMENT_SEARCH_ENABLED=true
   SEARCH_EMBEDDING_API_KEY=your-server-only-gemini-key
   SEARCH_EMBEDDING_MODEL=gemini-embedding-001
   ```

   This can use the same Gemini project as chat. Keep the credential server-side.
   Enabling indexing sends editor document titles and passages to the configured
   Gemini embedding model. It does not send documents to Tavily. The Python process
   still needs its existing backend-mode and generation-model configuration.

3. Restart Node and Python with matching versions of this contract. The worker
   backfills existing active documents automatically; new content becomes searchable
   as background work completes. During backfill, `indexing_pending` is true.

For production, Node can use the existing AI service as the embedding transport:

```dotenv
# Node backend only
SEARCH_EMBEDDING_SERVICE_URL=https://syncwrite-ai.onrender.com
SEARCH_EMBEDDING_SERVICE_TOKEN=your-dedicated-random-service-token
```

Set the same `SEARCH_EMBEDDING_SERVICE_TOKEN` on Python, alongside its existing
`GEMINI_API_KEY`. Use a separate randomly generated secret of at least 32 characters;
never expose it to browsers or reuse a user session token. The optional GitHub Actions
secret of that name provisions only that Render environment variable before deploying
the reviewed AI image, preserving all other settings. Azure receives the matching
token through its protected configuration. Empty Python token disables the endpoint.

This keeps provider calls on the existing AI host when the provider rejects the Azure
VM location. Node still owns indexing, persistence, permission checks and retrieval.
`POST /v1/internal/embeddings` accepts bounded text and an allowlisted configured model,
authenticates the service token, and allows two concurrent calls with seven-second
provider timeouts. It grants no document/account access. Node never follows redirects
or forwards user credentials to this endpoint. The embedding model and vector stamp
stay unchanged, so missing vectors recover through the existing queue. Without the
service URL, the direct Node Gemini adapter remains available.

With hybrid disabled, main's existing all-document keyword search remains available.
New Python clients request passage results with `X-SyncWrite-Search: passages-v1`;
older clients continue receiving document candidate IDs from the same endpoint.
The Python retriever accepts either contract, so Node and Python can deploy
independently. No private documents are sent for embedding while hybrid is disabled.

## Maintenance backfill

The normal worker backfills automatically. Operators can also prime the index
before enabling that worker, using the same indexing implementation:

```sh
pnpm --filter server search:backfill
# Or from a packaged runtime, with the server environment already loaded:
node server/dist/backfill-search.mjs --run
```

Run this on the backend that owns `CRDT_DATA_DIR`; the command refuses implicit
execution without `--run`. It opens no collaboration listener and does not write
Yjs files. It processes the durable queue for up to ten minutes, prints document,
passage and pending-job counts, and exits unsuccessfully when work is incomplete.
It logs no document text or credentials. Use a read-only data mount for container
maintenance and avoid running it alongside an already active indexing worker.

Production settings belong in `/etc/syncwrite/server.env`, as listed in
`infra/linux/server.env.example`. The PR deployment pipeline still validates and
publishes reviewed `main` commits; preparing the DB alone does not deploy the worker.

## Responsibilities

| Location | Responsibility |
| --- | --- |
| `domain/searchChunks.ts` | Bounded passage boundaries and exact source offsets |
| `application/services/indexDocument.ts` | Build one current projection and reuse embeddings |
| `application/services/searchDocuments.ts` | Search orchestration and permission/current-content checks |
| `infrastructure/ai/geminiEmbeddings.ts` | Direct Gemini embedding transport |
| `infrastructure/ai/remoteEmbeddings.ts` | Authenticated AI-service embedding transport |
| `infrastructure/ai/embeddingVector.ts` | Shared vector validation and normalization |
| `infrastructure/ai/searchWorker.ts` | Background scheduling and shutdown |
| `infrastructure/ai/storedSearchDocuments.ts` | Read saved content without opening rooms or advancing timestamps |
| `infrastructure/persistence/searchQueue.ts` | Durable coalescing jobs, retry and reconciliation |
| `infrastructure/persistence/searchProjections.ts` | Atomic fenced projection replacement |
| `infrastructure/persistence/searchCandidates.ts` | Full-text/vector SQL and rank fusion |
| `presentation/http/aiSearchHttp.ts` | Search HTTP validation |
| `bootstrap/documentSearch.ts` | Adapter composition and configuration |
| `bootstrap/searchEmbeddings.ts` | Shared embedding configuration for server and maintenance |
| `tools/backfillDocumentSearch.ts` | Explicit maintenance orchestration and aggregate reporting |
| `ai/core/search.py` | Python boundary validation of search results |
| `ai/core/embeddings.py` | Provider-independent embedding contract |
| `ai/api/embeddings.py` | Internal service authentication and request validation |
| `ai/integrations/gemini_embeddings.py` | Bounded provider SDK calls |

## Lifecycle and limits

- The worker coalesces in-memory change notices, persists jobs and processes one
  document at a time. Live changes, persisted stores and Restore notify it.
  Indexing reads saved files; authorized query validation reads Live state. A missing
  source file is never treated as an empty document. Run the worker on the existing
  backend that owns the Yjs files, not a second process with a shared DB and empty disk.
  Shutdown flushes pending notices. Failed jobs use exponential backoff, capped at
  five minutes. Version checks prevent obsolete workers acknowledging newer jobs.
- Reconciliation runs at startup and once per minute. It finds active documents
  with no projection, a newer catalog timestamp or an incompatible embedding
  model/chunker stamp. A missed notification can be recovered from the saved
  document/catalog after restart. Existing membership changes take effect directly
  through SQL and the backend authorization service; they require no re-embedding.
- A content fingerprint includes title and plain text. Formatting-only revisions
  reuse embeddings. Updating a title requires new embeddings because the provider
  receives the title. Model/version changes rebuild vectors in the background.
- Passages prefer paragraph/sentence boundaries, are at most 1200 UTF-16 code units,
  and overlap by about 160 units. This is a conservative character heuristic, not
  tokenizer-based semantic segmentation. Full-text uses the `simple` dictionary;
  Vietnamese stemming/accent normalization is not implemented. Validate multilingual
  retrieval with representative questions before tuning or changing the model.
- The inherited live-document read contract supports at most 100,000 UTF-16 code
  units. Larger documents are not indexed by this implementation. They require a
  separate range-based content port; never describe search as complete when
  `indexing_pending` is true. There is no first-20-documents or 60,000-character
  truncation in the indexed search path.
- Search excludes passages whose text/title no longer match Live state and queues
  a refresh. Sources contain the current revision. Index data is never sufficient
  evidence for permission. Search failures do not authorize document mutations.
- The query embedding has an eight-second timeout. If unavailable, return lexical
  results with `degraded: true`. Document embedding failures retain lexical passages
  and retry the missing vectors. Neither mode guarantees relevant evidence exists;
  the assistant must acknowledge unsupported answers.
- Indexing and embeddings add storage and provider usage. This implementation
  avoids per-keystroke embedding and reuses unchanged passages. Per-account quotas,
  cross-encoder reranking and approximate vector indexes are not implemented.

## Validation

```sh
pnpm --filter tests exec vitest run --config vitest.unit.config.ts src/document-search.test.ts src/document-search-postgres.test.ts
```

The database tests run the production migrations and SQL against embedded
PostgreSQL/PGlite with pgvector, using synthetic data and deterministic embeddings.
They do not require Docker, a remote database or a Gemini credential. They verify
ranking, more than 20 documents, membership revocation, deletion, version fencing,
embedding recovery/reuse and stale-content exclusion. They do not measure live
embedding relevance or simulate concurrent PostgreSQL processes.

Before production relevance claims, compare lexical and hybrid retrieval using
30–50 labelled Vietnamese/English questions on representative, authorized content.
Measure passage Recall@5, answer support, p50/p95 latency and embedding usage.
Only add HNSW or reranking if those measurements justify the extra complexity.

Migration 0006 from main is preserved unchanged. Migration 0007 is idempotent and
also creates the canonical keyword table if an early hybrid branch migration was
applied first. It preserves existing projections, document content and migration
history. The recovery path is covered by the embedded PostgreSQL tests.
