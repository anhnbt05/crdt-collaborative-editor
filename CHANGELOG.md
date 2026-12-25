# Changelog

## Unreleased

- Add optional PostgreSQL full-text + pgvector document RAG, durable background indexing and an explicit maintenance backfill, retaining the existing keyword search during independent deployments.
- Keep the assistant composer focused while the document editor finishes loading.
- Search all accessible documents from the assistant instead of the 20 most recent ones, using a self-refreshing keyword index in PostgreSQL.
- Connect the production chatbot through the existing authenticated Node gateway.
- Add permission-checked live document tools and explicit preview/approval for create, append, replace, rename, delete and collaborator changes.
- Persist bounded mutation receipts with Yjs/tombstones or SQL sharing transactions to prevent duplicate writes.
- Add approval, ACL, conflict, SQL concurrency and mobile UI coverage. Activation requires the gateway URL and streaming Nginx route described in the deployment guide.

## [0.2.0] ? 2026-12-22

- Account authentication, personal workspaces, document-scoped access and sharing.
- Account/document administration, appearance settings and clearer responsive controls.
- Image/table editing, Markdown backups and safer history/navigation behavior.
- Separate Python AI preview with streaming, temporary conversations, model balancing/fallback and confirmation before clearing chat.
- Verified AI images on GHCR and optional digest-pinned Render Free delivery.
- Component-aware CI/CD: contributor documentation skips runtime builds/deploys; app and AI validate independently.
- Integrate Dependabot workspace, Nodemailer type and fast-check 5 updates, including the asynchronous property-runner migration.

Authenticated production chatbot integration and direct document approval UI remain outside this release. See [release notes](docs/releases/v0.2.0.md).

## [0.1.0] — 2026-12-09

- Collaborative rich-text editing with local persistence, offline reconnection and personal undo.
- Version history, named/pinned snapshots, block comparison and restore concurrency checks.
- Protocol/schema compatibility and lossless separation of incompatible/pre-restore drafts.
- PWA offline reload and user-controlled updates.
- Explicit sandbox deployment configuration, Origin validation, HTTP/WebSocket limits and protected metrics.
- Same-origin collaboration endpoint, public-page social metadata and domain-aware sitemap/canonical URLs.
- Azure infrastructure templates, hardened service/proxy examples, controlled deployment, backup and rollback documentation.
- CI, dependency/secret checks, contribution templates, MIT license and third-party notices.
- Tested-image publication to GHCR with provenance verification and VM-scoped Azure OIDC deployment by digest.
- Transactional container activation, bounded readiness checks and code rollback preserving document data.
- Vietnamese user and maintainer guides, coordinated Node runtime policy and grouped Actions updates.

This initial release is an anonymous sample-data sandbox. Authentication/document permissions, end-to-end encryption and multi-instance persistence are outside this release. See [the release notes](docs/releases/v0.1.0.md) for limits and verification records.

[0.1.0]: https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0

[0.2.0]: https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.2.0
