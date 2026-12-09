# Codex for OSS application draft

Not submitted. Recheck the current official [program page](https://developers.openai.com/community/codex-for-oss), [application](https://openai.com/form/codex-for-oss/) and terms linked from those pages before applying. Eligibility, available support and review decisions belong to OpenAI; no acceptance is promised.

## Project description

SyncWrite is an open-source local-first collaborative rich-text editor built with React, Tiptap/ProseMirror, Yjs, Hocuspocus and IndexedDB. It is developed as an SE400 distributed-systems project to study real-time collaboration, offline reconnection, version history and safe restoration. The repository includes property-based tests, multi-client browser tests, PWA update tests and reproducible WebSocket experiments.

The project integrates established CRDT libraries. Its contribution is the editor and reliability/recovery workflow, documented contracts and measured integration behavior; it does not claim a new CRDT or complete preservation of human editing intent.

Repository: https://github.com/anhnbt05/crdt-collaborative-editor

License: MIT. [Sample-data demo](https://crdt.ngocanh2005it.site/) verified with public HTTPS/WSS and offline browser checks; see the [Azure acceptance record](reports/2026-12-08-azure.md), [current delivery status](ci-cd.md) and [v0.1.0 release](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0). Release scope remains an anonymous OSS/demo; authenticated document access is separate work.

## Intended use of support

Use Codex for reviewing changes at the WebSocket/HTTP and offline-draft boundaries, investigating failed CI and randomized traces, expanding regression coverage and maintaining architecture/deployment documentation. If API credits are requested, scope them to repository maintenance and reproducible test analysis. Do not upload user documents, credentials or private deployment configuration.

## Applicant information to complete privately

- Actual applicant name and GitHub username (the authenticated account in this session is `wangming1389`).
- Accurate maintainer role and responsibility agreed with the team; repository WRITE access alone does not prove primary-maintainer status.
- Contact email and, only if the form requests it, OpenAI Organization ID. Never provide an API key.
- Verified contribution links and a concise description of the applicant's actual work.
- Final public license/README/release/report links and demo URL only if available.
- Requested benefits and the current form's required statements/terms.

Verified with GitHub CLI on 2026-12-08: `wangming1389` authored the following merged contributions:

- [PR #3 — CRDT test benchmarks](https://github.com/anhnbt05/crdt-collaborative-editor/pull/3), merged 2026-12-02.
- [PR #4 — Scale benchmarking and reporting](https://github.com/anhnbt05/crdt-collaborative-editor/pull/4), merged 2026-12-03.
- [PR #5 — Responsive editor and popover behavior](https://github.com/anhnbt05/crdt-collaborative-editor/pull/5), merged 2026-12-04.

These links establish specific contributions; they do not establish an unconfirmed maintainer title.

Before submission, review every claim, complete release/deployment gates relevant to the application, and have the named applicant approve the final personal details and terms. Keep personal details out of public repository files. Submission has not been performed by this change.
