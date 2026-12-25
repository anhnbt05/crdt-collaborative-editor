# SyncWrite AI

A Python/Gemini assistant for SyncWrite's authored editor documents. The optional
React panel supports streaming replies and temporary conversation history.

**Available now without backend login:** local chat, follow-up questions, and
drafting/rewriting text you paste into the chat. **Not available in local mode:**
reading editor documents, document RAG, or creating/updating/deleting documents.
Those require the authenticated backend contract in [BACKEND.md](BACKEND.md).

## Quick start

Prerequisites: the repository's Node/pnpm toolchain and Python 3.11+ (locally tested
with Python 3.14; CI uses Python 3.12). From the repository root:

```powershell
cd ai
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -c requirements.lock -e ".[dev,redis]"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Set these values in `ai/.env`, preserving your existing credentials:

```dotenv
GEMINI_API_KEY=your-key
GEMINI_MODELS=["gemini-3.5-flash-lite","gemini-3.1-flash-lite"]
GEMINI_FALLBACK_MODEL=gemini-3-flash-preview
ACCESS_MODE=local
HISTORY_STORE=memory
```

Choose a Gemini text model supporting function calling that your Google project
can access. A valid key does not guarantee available quota. Never put the key in
`client/.env`, a `VITE_*` variable, browser storage, or a Git commit.

Start the AI service:

```powershell
.\.venv\Scripts\python.exe -m uvicorn syncwrite_ai.main:app --host 127.0.0.1 --port 8001
```

For development, use `--reload --reload-include .env --reload-exclude .venv --reload-exclude dist`
with the command above. The `dev` extra installs the required file watcher. It
reloads the process when source or `.env` changes; in-memory conversations reset
on reload. Without these flags, changing `.env` does not update an already-running
process: stop and restart it. `/v1/session` reports the active `model_name`, not
just the configuration currently on disk. Do not use reload mode in production.

In another terminal, from the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

For editor integration, set `ACCESS_MODE=backend` in `ai/.env` and
`AI_SERVICE_URL=http://127.0.0.1:8001` in `server/.env`, then restart both services.
Open `http://127.0.0.1:5173`, sign in and select **Mở trợ lý**. Vite proxies
`/ai-api/*` to Node, which checks the session and streams the Python response.
Managed authentication exposes the chatbot through the runtime `features.ai`
capability; it does not require rebuilding with `VITE_AI_ENABLED=true`.
An unset Node `AI_SERVICE_URL` hides the managed-auth chatbot. Local-mode Python
APIs remain available for isolated chat experiments without editor access.
Linux/macOS users can use `.venv/bin/python` for the Python commands.

The chat controls and status/error messages are localized in Vietnamese (`Mở trợ lý`,
`Trợ lý soạn thảo`). Model replies still follow the user's request language.

Paste an image or use **Đính kèm ảnh** for one PNG, JPEG or WebP up to 5 MiB
per message. Only the current turn sends the image to Gemini. Stored conversation
history retains the text, including any details the assistant extracted from the image.
Paste spreadsheet cells or use **Chèn bảng vào tin nhắn** for a Markdown template.
Replies support Markdown pipe tables and column alignment.

The streaming messages endpoint accepts an optional `image` data URL alongside
`content`. The supplied reverse proxy allows 8 MiB to cover base64 encoding and text.
Other endpoints retain the 64 KiB application limit.

The source checkout loads `ai/.env` independently of the working directory.
An installed wheel reads `.env` from its working directory. Environment variables
take precedence. `/health` checks the process, not Gemini quota or backend access.

## Features and current availability

| Feature | Local preview, no backend login | Authenticated backend mode |
| --- | --- | --- |
| General chat, English/Vietnamese replies | Yes | Yes |
| Real streamed generation and smooth typing | Yes | Yes |
| Recent conversation memory and reload recovery | Yes, per browser session | Yes, per verified user |
| Stop a reply; clear the current chat | Yes | Yes |
| Draft/rewrite user-supplied text | Yes | Yes |
| Read an editor document by ID | No | Yes, current ACL checked |
| RAG across editor documents | No | All accessible documents; optional hybrid search with pgvector |
| Public web facts and summaries with source links | No | Optional Tavily search, explicitly requested by the user |
| Propose create/append/rename/edit/delete operations | No | Yes |
| Invite/revoke/change a collaborator role | No | Yes, owner only |
| Apply a proposed change | No | Yes, explicit preview/approval and backend validation |

The editor backend implements `/api/ai/*` using the existing Better Auth session,
ACL and live CRDT state. The same-origin gateway translates the browser session
to a short-lived opaque delegation without exposing the cookie to Python. Changes
require a separate human confirmation request, and stale proposals fail closed.
See [activation instructions](../docs/chatbot-deployment.md) for deployment.

## Optional free web search

General knowledge does not require document RAG or web search. The assistant only
uses private document retrieval for requests about the user's documents. Explicit
online research can use `search_web` in authenticated backend mode. It is disabled
by default and requires both `WEB_SEARCH_ENABLED=true` and `TAVILY_API_KEY` in the
AI service environment. Restart after changing these settings; `/v1/session`
reports the active `web_search` capability. Keys remain server-side.

Document RAG uses the Node backend's PostgreSQL full-text + pgvector index through
`POST /api/ai/search`, independently of Tavily. Enable it with the migration and
server-only settings in [document search operations](../docs/document-search.md).
In hybrid mode, Python validates passages and passes them to the model. When the
backend returns keyword candidates, the existing Python passage ranker remains the
fallback; it still reads each candidate through current permissions. The document-list tool still returns one page of
20 summaries; that pagination no longer limits search coverage.

Use Tavily's Researcher Free plan without a card or pay-as-you-go. As checked on
2026-12-24, it includes 1,000 credits/month and stops at its free limit. A basic
search uses one credit. See [Tavily billing and limits](https://help.tavily.com/articles/8298987937-billing-credits-usage-limits).
This integration never calls Google Search Grounding or changes billing settings.
It cannot guarantee free capacity if the account owner enables a paid plan externally.

Each turn allows one search, at most five short snippets, and no raw pages, images,
advanced search or automatic parameter upgrades. Failed searches do not silently
become learned facts or successful verification. Public queries go to Tavily;
the prompt prohibits sending private document text, account data or credentials.
Search results remain untrusted reference data and cannot authorize document writes.
The UI displays actual returned source links, including after temporary history recovery.
Search does not provide arbitrary URL reading, full-site crawling or copyright permission.

## Streaming

One user message can require several model/tool exchanges. `MAX_MODEL_CALLS=6`
and `MAX_TOOL_CALLS=6` bound that work; they are unrelated to history retention
or the number of user messages. The existing 90-second turn timeout also applies.
After tool reads, the last available model call is reserved for an answer with
tools disabled. Repeated tool plans stop early and use the results already read.
Explicit environment settings override these defaults, including on Render.

The current document's authorized metadata is supplied once so a title change
can be proposed without redundant list/search/read calls. A title change and
supplied appended text can share one approval proposal. Document text is still
read when a question or exact replacement needs it. Every actual write requires
the existing separate human approval and backend revision/access checks.

Chat, drafting and proposed content share a source-integrity policy: exact text
must come from supplied material or an authorized retrieved document. Missing
sources must be acknowledged; generated text must not be presented as original
lyrics or quotations. Optional public search supplies short factual snippets and URLs;
it does not retrieve copyrighted lyrics or full works. Prompt policy and
fake-model tests do not guarantee live-model factual accuracy; pending content
must still be reviewed before approval.

The path is **Gemini stream → Python async iterator → Server-Sent Events over a
POST request → browser Fetch stream → React**. The server forwards real text chunks;
it does not wait for a complete answer and then pretend to stream it. The panel
smooths bursts with animation frames and respects reduced-motion preferences.

`Stop` aborts Fetch and closes the upstream iterator. Incomplete generations are
not committed as completed history. If disconnection races with a completed
commit, reloading may still show that completed turn. Stopping does not refund
tokens already generated. Streams end with `done` or `error`; clients must not
interpret an HTTP 200 alone as a completed generation.

## Temporary memory: memory store or Redis?

The model does not keep persistent memory on its own. For each message, the server
loads recent completed turns and sends bounded context to Gemini.

| Store | Intended use | Retention |
| --- | --- | --- |
| `memory` | Development with no infrastructure | Lost on Python restart; bounded capacity and TTL |
| `redis` | Temporary history shared through a Redis primary | TTL/eviction controlled; survives Python restart while Redis data remains |
| PostgreSQL, not implemented | Durable user-visible chat archives | Explicit retention/deletion policy; optional Redis hot cache later |

For this temporary-history requirement, Redis is sufficient. A permanent chat
archive should use a durable database as its source of truth. Do not add both
databases until the product needs durable history.

Defaults: 24 hours after the last successful write, the latest 20 messages (10
complete user/assistant pairs), and approximately 64K characters per conversation.
Model context uses at most the latest 14 prior messages plus the current question,
bounded to 24K characters. Older context is dropped; this is not unlimited recall.
The server reports `context_limited` when this window or history retention omits
earlier content. The panel then offers **Tiếp tục hội thoại** or **Bắt đầu hội thoại
mới** without blocking chat. Continuing dismisses the notice for the open panel;
reopening or reloading can show it again. Starting over, including the trash button,
requires confirmation and deletes the old temporary history before creating a new
conversation. It does not create a browsable archive of prior conversations.
The local session cookie/cache entry has a 24-hour lifetime from creation.
Browser storage contains only the opaque current conversation ID, not chat text or keys.

History is owner-scoped. Concurrent turns are rejected with `conversation_busy`;
atomic commits check both the expected version and the active lease token. An old
worker cannot overwrite a newer turn after its lease expires. Failed/interrupted
turns do not leave a half-written message pair. No silent fallback from Redis to
memory occurs when Redis fails.

History replay still consumes Gemini input tokens. Redis storage is separate from
Gemini prompt/context caching, and is not the RAG document index.

### Enable Redis

With Docker running, from `ai/`:

```powershell
docker compose up -d redis
```

Set `HISTORY_STORE=redis` and `REDIS_URL=redis://127.0.0.1:6379/0`, then restart Python.
The optional Compose service binds to loopback, caps memory at 64 MB and uses LRU
eviction. Persistence is disabled: restarting Redis may discard all conversations.
TTL is an upper bound, not a promise against eviction. For hosted Redis, supply
credentials through the environment and use the provider's TLS connection URL.

## API

Interactive schema: `http://127.0.0.1:8001/docs`.

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/session` | Establish/reuse a local cookie session, or verify a backend bearer token |
| `POST /v1/conversations` | Create an owner-scoped conversation |
| `GET /v1/conversations/{id}` | Restore completed history |
| `DELETE /v1/conversations/{id}` | Clear that conversation |
| `POST /v1/conversations/{id}/messages` | Stream a message and save its completed turn |
| `POST /v1/chat` | Stateless compatibility endpoint; JSON response |
| `POST /v1/draft` | One-call draft proposal, not automatically saved to the editor |
| `POST /v1/actions/{id}/confirm` | Apply an approved proposal, backend mode only |
| `DELETE /v1/actions/{id}` | Discard a proposal, backend mode only |

Send `{ "content": "Explain convergence briefly." }` to the streaming endpoint.
SSE event names are `start`, `delta`, `tool`, `done`, and `error`. `delta.data.text`
is appended once; `done` carries the final result, sources, pending actions and token
usage. Once streaming begins, failures are SSE `error` events with stable error codes.

Conversation create/read responses and streaming `start`/`done` include
`context_limited`. Clients should use this flag rather than assuming that 20 stored
messages are all included in model context. Failed/interrupted turns do not persist
a new warning or a partial message pair.

Local requests require a loopback connection, an allowed browser Origin when
present, and `X-SyncWrite-AI: 1` for writes. The panel supplies these automatically.
This is an explicit local preview boundary, not a replacement for user authentication
on a publicly exposed deployment. Backend mode requires verified bearer identity.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Empty | Credentials and legacy single-model selection |
| `GEMINI_MODELS` | `[]` in code; two Flash-Lite IDs in example | JSON array of primary text models, equal round robin; overrides `GEMINI_MODEL` |
| `GEMINI_FALLBACK_MODEL` | Empty in code; `gemini-3-flash-preview` in example | Final fallback after eligible primaries |
| `MODEL_COOLDOWN_SECONDS` | `60` | Fallback cooldown when the provider gives no RetryInfo |
| `MODEL_QUEUE_SECONDS` | `5` | Maximum short cooldown wait, once per model operation |
| `WEB_SEARCH_ENABLED`, `TAVILY_API_KEY` | `false`, empty | Optional basic public search; requires both in backend mode |
| `ACCESS_MODE` | `backend` in code; `local` in the example | Explicit preview or delegated backend authorization |
| `HISTORY_STORE` | `memory` | `memory` or `redis` |
| `REDIS_URL` | Loopback port 6379 | Redis connection; treated as a secret |
| `HISTORY_TTL_SECONDS` | `86400` | Temporary history/session lifetime |
| `HISTORY_MAX_MESSAGES` | `20` | Complete pairs retained |
| `HISTORY_CAPACITY` | `512` | Maximum in-memory cache entries, including sessions and leases |
| `TURN_TIMEOUT_SECONDS` | `90` | Overall streamed turn timeout |
| `MODEL_TIMEOUT_SECONDS` | `30` | Timeout for each generation |
| `MAX_MODEL_CALLS`, `MAX_TOOL_CALLS` | `6`, `6` | Safety bounds within one user request |
| `MAX_OUTPUT_TOKENS` | `2048` | Per-generation output limit |
| `BACKEND_URL` | `http://127.0.0.1:1234` | Fixed backend origin |

SDK retries, automatic continuation and automatic function execution are disabled.
The adapter makes at most two bounded selection passes with one short cooldown wait. Local
chat normally makes one generation call. History, session and approval API
requests do not themselves call Gemini. There is no application-level message
counter or per-minute user usage quota. Each process runs at most four tasks and
queues at most eight more, with at most two waiting tasks per user. Queue waits
are bounded to ten seconds and count toward the streamed turn timeout; overload
returns `agent_busy` (503), not a Google quota error. These are capacity bounds,
not unlimited provider allocation. Approval storage remains process-local: run one
worker until approval and rate-limit coordination are shared too.

## Development and verification

```powershell
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m pip check
```

Tests use synthetic data, HTTP mocks and an in-process Redis emulator with Lua.
Set `TEST_REDIS_URL` to exercise a real Redis server; CI provides one. Gemini keys
are not needed in CI. Browser coverage is in `tests/e2e/ai-assistant.spec.ts`.

Paid/quota-consuming checks are opt-in:

```powershell
# Dry run unless --run-live is supplied.
.\.venv\Scripts\python.exe scripts/evaluate_languages.py
.\.venv\Scripts\python.exe scripts/evaluate_languages.py --case switch-to-en --run-live
.\.venv\Scripts\python.exe scripts/smoke_local.py --run-live
```

The smoke script makes at most two short calls, checks streaming and cross-turn
recall, and deletes its synthetic conversation. It stops on an error without retries.
Unit tests cannot guarantee a live model's language compliance or available quota.

To check every configured primary/fallback without generating content, run
`python scripts/check_gemini.py`. Add `--probe` to permit one tiny generation per model.
The script prints only model availability and sanitized error/quota flags, never
the key or raw provider response. A 404 model error is distinct from a 429 quota/rate
limit; a valid model name does not guarantee generation quota for the current project.

Some GenerateContent quota errors omit `quotaValue` in structured metadata and
report `limit: 0` only in the error message. The adapter checks that message only
when structured `QuotaFailure` evidence is also present, and never exposes it to
the UI. A zero Free Tier allocation is not the same as consuming an available
allowance. In particular, Pro preview model metadata can be readable even when
that project has no free generation allocation. Select a model with an available
tier for the project, or review its account configuration; changing API keys in
the same project does not create a new allowance.

Model routing uses process-local round robin, trying other healthy primaries then
the final fallback on quota, missing model, transient server/connection or timeout
failures. It stops on invalid requests, credentials, permission errors or blocked
responses. Once text was emitted by a generation, that generation is not restarted.
Read-only tool phases may switch models using the original request and verified
read results as reference data, without replaying tools or forwarding another
model's thought signatures. New continuations retain their rebased prefix for
subsequent tool rounds. Write/unknown-tool histories remain pinned.
Google RetryInfo is honored even when shorter than the default cooldown. If all
eligible models have a short cooldown, the router waits once with bounded jitter;
longer waits return retry metadata instead of keeping a request open indefinitely. This reduces
disruption but cannot guarantee available project quota. Routing selects for
availability, not task difficulty. Run one worker with this process-local policy.

Read the [chatbot implementation notes](../docs/chatbot-deployment.md) (Vietnamese)
for model/task tradeoffs, the planned approval policy and
the remaining auth, document, sharing and UI integration work.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the folder rationale and extension guide,
[BACKEND.md](BACKEND.md) for the missing backend integration, and the repository's
[contribution guide](../CONTRIBUTING.md) and [MIT license](../LICENSE).
