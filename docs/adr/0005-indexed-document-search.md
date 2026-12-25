# Indexed document retrieval in the existing PostgreSQL database

Status: accepted by the project owner on 2026-12-25.

Document question answering needs both exact terminology and natural-language
matches beyond the first page of accessible documents. PostgreSQL full-text search
and pgvector provide the two rankings, merged with reciprocal rank fusion. Use
the existing Neon database rather than a second database service. Start with exact
vector search; an approximate index needs measured latency/recall justification.

Yjs and its managed files remain the authoritative Live state, as in ADR 0001.
Search tables are disposable projections. Node owns chunking, indexing, ranking,
permission checks and current-content validation. Python consumes a typed search
contract through the existing delegated backend identity. The existing all-document
keyword candidate contract remains available when
hybrid is disabled and to older clients. New clients negotiate passage results
with a version header; Python can consume both during independent deployments.
Neither mode scans only the document list page. No embedding credential or database
connection is needed in the Python RAG path.

Application use cases depend on index, embedding and live-content ports.
Infrastructure adapters implement Gemini embeddings, PostgreSQL persistence and
the single background worker. The composition root selects those adapters. Do not
add frameworks or generic factories for hypothetical alternative databases.

The embedding adapter can call the existing AI service using a dedicated service
token, with that service calling Gemini through its existing provider credential.
This transport option addresses provider location restrictions observed on the
Azure VM. It adds no database or embedding model and preserves the vector stamp.
Python's internal embedding endpoint has a bounded request contract and cannot
read or mutate documents; Node remains responsible for all indexing and access.

Coalesce document changes and persist versioned indexing jobs. Reconcile missing,
outdated and model-incompatible projections on startup and periodically. Reuse
embeddings for unchanged text/title and replace passages atomically. Changes while
embedding must not overwrite newer jobs. Tombstones and current memberships remain
authoritative; a public document link does not grant corpus discovery. Deletion
removes index data, and search rechecks the current document before exposing text.

Embedding outages retain lexical search and pending retry work. Return degraded
and incomplete-coverage metadata to the model instead of claiming complete search.
Background indexing is eventually consistent and is not a synchronous editor-save
dependency. This does not change the single-writer deployment topology.
