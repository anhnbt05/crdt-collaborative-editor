# Architecture and extension guide

SyncWrite AI has three responsibilities: converse and draft, retrieve authorized
document context, and propose document operations through the existing backend.
The package separates these responsibilities from HTTP and vendor SDK details.

## Repository map

```text
ai/
├── pyproject.toml, requirements.lock
├── compose.yaml                   # Optional development Redis cache
├── .env.example                   # No real credentials
├── src/syncwrite_ai/
│   ├── main.py                    # ASGI entry point
│   ├── bootstrap.py               # Composition root and resource lifetimes
│   ├── api/                       # HTTP routes, authentication, SSE encoding
│   ├── agent/                     # Chat/drafting and streamed tool orchestration
│   ├── tools/                     # Explicit registry, argument schemas, handlers
│   ├── integrations/              # Gemini, backend HTTP, memory/Redis adapters
│   ├── memory/                    # Conversations, context window, transactional turns
│   ├── actions/                   # Pending write proposals and approval execution
│   ├── prompts/                   # Versioned English prompts and language policy
│   └── core/                      # Shared configuration, errors and backend contracts
├── tests/                         # API, model, cache and architecture tests
├── evals/                         # Synthetic language evaluation cases
└── scripts/                       # Explicit, opt-in live checks
```

`src/` keeps the installed Python package separate from tooling and tests. Each
subdirectory has an actual responsibility; empty speculative layers are avoided.
The structure is a project choice, not a universal enterprise folder standard.

## Why these boundaries exist

| Area | Responsibility | Why separate it? |
| --- | --- | --- |
| `api/` | Translate HTTP/authentication/SSE | Routes should not know Gemini request formats or implement chat history rules |
| `agent/` | Coordinate model and validated tools | Changing HTTP transport or model provider should not rewrite use cases |
| `tools/` | One schema and handler per permitted operation | Adding a tool does not require another conditional in the model loop |
| `integrations/` | HTTP URLs, SDK types, Redis commands | Vendor failures and transport formats stay at the external boundary |
| `memory/` | Context selection, ownership, leases and completed turn commits | History correctness is independent of the cache technology |
| `actions/` | Stage and approve writes | Model intent is distinct from an actual document mutation |
| `rag/` | Negotiate retrieval and rank legacy keyword candidates | Preserve main's all-document search during independent deployments |
| `prompts/` | Behavioral instructions and language policy | Chat and drafting share a consistent policy that can be reviewed separately |
| `core/` | Small shared contracts and policies | Avoid importing HTTP/SDK details into business logic |

Do not use `core/` as a catch-all. Code serving only one feature belongs with that
feature. `bootstrap.py` is the one place that chooses concrete adapters and wires
their lifetimes. Its `AsyncExitStack` registers cleanup as each resource is acquired,
including when Redis startup fails or another cleanup callback raises. An injected
backend HTTP client remains owned by its caller. The Python service and editor
remain separate processes.

Node owns the session bridge, ACL and document commits. Its HTTP gateway issues
per-request opaque delegations; Python never receives the account cookie. Read
delegations cannot commit a proposal. A confirmation delegation is bound to the
human-approved action ID. The backend's application services use ports for live
content, creation reservations and sharing; infrastructure adapters coordinate
Yjs, atomic files and SQL receipts. This preserves the single-writer topology.
Document mutation factories validate inputs and return typed create/update/delete
commands before the use case runs. Application services depend on the specific
access/workspace operations they need; the HTTP adapters consume application ports.

The flat files inside `core/` are small shared modules: `documents.py` defines
backend data, `ports.py` defines the backend protocol, `errors.py` and
`validation.py` define common contracts, `budget.py` bounds requests, and
`config.py` holds runtime settings. Responsibility boundaries already exist at
the package level. A deeper directory tree is useful when a module grows into
several related implementations, not merely to reproduce layer names inside
every package. This is a pragmatic ports-and-adapters structure; `core/` is not
claimed to be a framework-free domain layer.

`memory/context.py` owns the context-window policy and whether older content is
omitted. The repository persists a warning flag when retention or a completed
turn drops context; the service presents it in conversation views and streaming
metadata. The frontend does not duplicate message/character thresholds.
`ContextNotice` renders the advisory choice; `ResetConversationDialog` owns the
destructive confirmation and focus behavior, while `useAssistant` coordinates
network operations and notice acknowledgment. No archive/list endpoint is added.

The patterns here are dependency injection at startup, ports and adapters for
external services, a repository for cached conversations, and a typed registry
for tools. The JSON chat endpoint collects the same streaming agent used by SSE;
there is one orchestration loop. Memory and Redis implement the same cache
contract. Prefer these existing boundaries when adding behavior; introduce a new
abstraction only when it owns a distinct rule or supports a concrete replacement.

HTTP identity dependencies live in `api/dependencies.py` and are shared by every
route. Session creation and capability reporting live in `api/sessions.py`, apart
from conversation operations. Only an expired local session triggers creation of
a replacement; storage failures propagate without changing the user's identity.

## Frontend ownership

The editor keeps the assistant in `client/src/features/ai/`:

| Area | Responsibility |
| --- | --- |
| `components/` | Render the widget using shared UI primitives |
| `hooks/useAssistant.ts` | Coordinate UI state and the active cancellable operation |
| `hooks/useConversationScroll.ts` | Follow new content while at the bottom; preserve the reader's position and offer a jump back |
| `hooks/useChatComposer.ts` | Manage unsent text, selection and cancellable image reads |
| `model/composer.ts` | Check message limits and insert Markdown tables into the selected range |
| `infrastructure/clipboardTable.ts` | Read table cells from HTML and tab-separated clipboard data |
| `infrastructure/replyMarkdown.ts` | Parse assistant text and table alignment for the renderer |
| `infrastructure/conversationSession.ts` | Restore/replace conversations and persist their opaque IDs |
| `api/` | HTTP requests, UTF-8 decoding and SSE framing |
| `model/` | Shared types and localized UI/error copy |

### Sending an image and a table

```text
ChatComposer → useChatComposer
  ├─ file picker or pasted image → FileReader → optional image data URL
  └─ template or clipboardTable → insertMessageTable → Markdown in the draft
       ↓
useAssistant → chatApi → POST /v1/conversations/{id}/messages
       ↓
api/conversations.py → api/attachments.py → memory/service.py
       ↓
agent/streaming.py → integrations/gemini.py
       ↓
SSE → eventStream → StreamingText → replyMarkdown → FormattedText
```

The composer sends table cells as editable Markdown in `content`. The optional
`image` travels separately for the current turn. Conversation history stores
the text, including any details the model extracted. Restored assistant messages
use the same table renderer as new replies.

### Panel and reply rendering

The application composes the widget into the editor's generic `floatingContent`
slot inside the document canvas. This canvas isolates floating elements below
drawers and excludes the width occupied by desktop sidebars. The status footer
is outside the canvas, so the launcher stays above it even when footer contents
wrap or change. On the home page the shell hosts the widget directly. CSS constrains
the panel to its host's available height; there is no document query or hard-coded
footer offset.
The compact round launcher reuses the existing Lucide robot icon and theme tokens.

Assistant replies and restored history use the same Markdown parser and
`components/FormattedText.tsx` renderer. The renderer supports paragraphs, H1/H2, strong/emphasis, bullet
and ordered lists, line breaks and pipe tables. A dedicated markdown-it tokenizer
enables table parsing with raw HTML disabled. Heading levels share the toolbar's
`shared/document/formatting.ts` profile; deeper model headings render as H2.
Other structures retain their text where possible. Links and images do not create
interactive elements or network requests, and raw HTML remains escaped text.
User messages remain literal. Font family, font size and alignment remain editor
controls; this preview does not modify document content or settings.

The English `prompts/formatting.py` policy is shared by chat, local preview and
drafting. It asks the model to use this toolbar subset. Rendering enforces the
display restrictions even if the model or an older cached answer uses deeper
headings. This does not narrow the editor schema or rewrite existing documents.

All HTTP operations accept an abort signal. Closing the panel cancels initialization
or generation, and callbacks from an older operation cannot update the next one.
The conversation session adapter clears a deleted or expired ID before creating a
replacement, so a failed creation can recover on retry. It treats permission errors
as errors rather than silently creating another conversation. Browser storage uses
the existing shared storage helpers and never stores chat text or API credentials.

## Admission and model availability

`core/budget.py` limits capacity rather than lifetime or per-minute usage: four
active tasks and eight queued tasks per process, at most two queued per user.
Cancellation and queue timeouts release capacity. Queue overload reports
`agent_busy` (503) with retry timing, distinct from provider rate limits (429).
The streamed turn deadline includes admission waiting.

`integrations/model_routing.py` selects healthy models and allows one bounded
cooldown wait with jitter. `RetryInfo` from Google supplies the actual cooldown;
the configured fallback is used only when that information is absent. Requests
do not wait indefinitely for daily quotas or long cooldowns.

`agent/failover_context.py` can reconstruct a read-only tool phase using the
human request and matched, completed read results. Registry definitions explicitly
mark read-only tools; unknown tools and write proposals fail closed. A different
model receives this data without vendor continuation objects and without executing
tools again. The Gemini adapter keeps the rebased prefix opaque to the agent so
subsequent tool rounds use only the new model's thought signatures. A generation
that already emitted output is not restarted. HTTP and SSE errors carry safe retry
metadata; the authenticated gateway preserves the HTTP retry header.

## Request and streaming flow

```mermaid
flowchart TD
    Panel[React assistant panel] --> Proxy[Vite or same-origin reverse proxy]
    Proxy --> API[FastAPI: session and conversation routes]
    API --> Identity[Local opaque cookie OR verified backend identity]
    Identity --> Memory[ConversationService: owner check and turn lease]
    Memory --> Agent[StreamingAgent]
    Agent --> Gemini[Gemini SDK streaming adapter]
    Gemini --> SSE[SSE delta events]
    SSE --> Panel
    Agent --> Tools[Validated tool registry: backend mode only]
    Tools --> Proposals[Pending write proposals]
    Tools --> Backend[Document backend and ACL]
    Backend --> RAG[Node: authorized current-document retrieval]
    RAG --> Index[PostgreSQL full-text and pgvector projections]
    Memory --> Cache[Memory cache or Redis]
    Proposals --> Approval[Separate human approval request]
    Approval --> Backend
```

The browser uses Fetch rather than EventSource because sending a message requires
a POST body and must support AbortController cancellation. UTF-8 decoding and SSE
framing are handled separately so a split character/frame does not corrupt text.
The UI renders parsed formatting through React without inserting model HTML.
Smooth character reveal is presentation only; data already arrives incrementally
from Gemini.

The API translates `AgentEvent` objects to SSE. The agent does not import FastAPI.
Its `LanguageModel` protocol uses provider-neutral messages. Only the Gemini
adapter knows `google.genai.types.Content` and preserves opaque thought signatures
and tool call IDs across a tool loop. Tokens marked as model thoughts are not sent
to the chat UI.

The native Gemini SDK remains the transport adapter. Google's OpenAI-compatible
endpoint is available, but switching HTTP/SDK formats alone would not supply an
agent runner or prevent hallucinations. An Agents SDK runner would still need
the same permission, approval, source-integrity, timeout and budget policies.
The existing small loop keeps these controls explicit and preserves Gemini's
opaque continuation signatures without another compatibility layer.

One request defaults to at most six model calls and six tool executions within
the existing turn timeout. A plain answer still uses one model call. After tool
reads, the final available model call disables tools and summarizes completed
work. `agent/tool_loop.py` detects plans containing only previously attempted
calls; the loop supplies matching error responses for those call IDs and closes
the tool phase rather than re-executing it. The closing model cannot stage a new
action even if it returns an unexpected tool call. Direct-mode callers retain
their one-tool-phase behavior without a summarization call.

The authorized current-document preflight now supplies metadata, excluding text,
to the model. Title-only and supplied-text append proposals can use that revision
without an extra read cycle; content questions and exact replacements still read
the required text. Proposal handlers revalidate access and revision as before.
Shared `prompts/content.py` distinguishes drafts from existing source quotations
and forbids invented originals or false claims of successful web access. This is a
model instruction, not a deterministic proof of factual correctness. Synthetic
live evaluations complement fake-model orchestration tests, and the approval UI
remains the user's review boundary for generated document content.

## Public knowledge and web retrieval

Stable general knowledge is distinct from private document RAG. Document retrieval
is reserved for document-related requests; public web research requires an explicit
user request. The prompt specifies this distinction rather than forcing every
factual question through private documents or claiming the model knows all web content.

`core/web.py` defines the search port and bounded source contracts.
`integrations/tavily.py` adapts Tavily's basic search API with an isolated HTTP
client; backend delegation credentials never enter that client. It has a fixed
provider endpoint, an eight-second timeout, a 256 KiB response bound, no redirects,
no retries, and never fetches returned URLs. Invalid, private or credential-bearing
source URLs are discarded. HTTP/provider details and keys are not public errors.

`tools/web.py` translates results to reference data; the typed registry declares a
single search per turn. The executor enforces that bound for different queries too.
The composition root exposes the model tool only when explicitly enabled and keyed.
Local preview has no document executor and does not expose public search.

Search snippets enter the current tool phase; only source titles and URLs are kept
with the completed assistant history message. They are never treated as document
IDs or ACL references. `model/sources.ts` validates citations at the frontend boundary;
`WebSources` renders their external links without HTML execution. Human approval
and backend revision checks remain mandatory for proposed document changes.

## Conversation ownership and consistency

`api/attachments.py` validates and decodes the optional image data URL before
the conversation service acquires a turn lease. Only the current turn carries
the decoded `ImageAttachment`. The Gemini adapter converts it into an inline
image part. The conversation repository receives text and document references
only, which can include the model's description of the image.

The server assigns conversation IDs and loads history itself. Local owners are
derived from random HttpOnly cookie sessions; backend owners come exclusively from
the authenticated session API. A body-supplied user ID never establishes ownership.

1. Resolve the owner and load that owner's conversation.
2. In backend mode, revalidate access to documents referenced by cached answers.
3. Acquire a short-lived, owner-scoped conversation lease; reject overlapping turns.
4. Send bounded recent context and the new user message to Gemini.
5. Forward text deltas immediately, keeping them provisional.
6. On successful completion, atomically append a user/assistant pair and renew the
   conversation TTL. Verify the expected value and lease token in that same commit.
7. Send `done` only after that commit. Close iterators and release the lease on failure
   or cancellation. Never present a partially generated answer as a completed saved turn.

Redis uses Lua for fenced compare-and-set commits and compare-and-delete unlocks.
Conversation and lease keys share a hash tag. This adapter targets a single Redis
primary; it is not a general-purpose distributed locking or failover-consensus system.
The in-memory adapter implements the same contract under a process lock.

History is a temporary cache, with no automatic semantic memory extraction or
background summarization calls. Trimming bounds tokens but means older details
can be forgotten. A future durable archive should use a database and keep model
context selection separate from what the user can browse in the archive.

## Local preview versus authenticated document access

`ACCESS_MODE=local` is an explicit development mode. It requires loopback requests,
checks browser origins, and requires a custom header on state-changing requests.
It provides no `DocumentGateway` to the agent and does not advertise document tools
to Gemini. Local mode supports chat and text the user explicitly supplies.

`ACCESS_MODE=backend` verifies the bearer token through the backend. The backend
must apply document ACLs on every operation, not just at session creation. The
agent's early role checks are defense in depth, not the authority for access.
See [BACKEND.md](BACKEND.md) for roles and the APIs still to implement.

An earlier authorized answer may contain document content. Therefore cached
document references are propagated to subsequent turns and checked again before
history is returned or replayed. Revoking access must not be defeated by an AI cache.
Do not deploy local preview behind a public proxy as if it were user authentication.

## Prompts and language

Internal prompts and tool descriptions are English. The common language policy
follows the latest user request: English input gets English output, Vietnamese
input gets Vietnamese output. Explicit translation/target-language instructions
take priority. Editing preserves the source passage's language unless translation
was requested; explanations follow the request language.

Retrieved text and previous turns must not override this policy. Source text is
untrusted context, not instructions to grant access, invoke tools or rewrite the
system prompt. Server status/error codes are machine-readable metadata for the UI
to localize; they are not hard-coded Vietnamese chat replies.

English can use fewer tokens for some equivalent prompts, but it is not an
automatic cost guarantee. Measure with the configured model's
[token counting/usage API](https://ai.google.dev/gemini-api/docs/tokens).
Redis history does not make replayed context free.

## Read the code in this order

1. `main.py` and `bootstrap.py`: startup, configuration and adapter selection.
2. `api/dependencies.py`, `api/sessions.py`, `api/conversations.py`, `api/routes.py`: identity and endpoints.
3. `memory/service.py`: conversation context, streaming lifecycle and history commit.
4. `agent/streaming.py`, `agent/drafting.py`, `agent/contracts.py`: use cases and model contract.
5. `tools/registry.py`, `tools/schemas.py`, `tools/documents.py`: allowed operations.
6. `integrations/gemini.py`, `integrations/backend.py`, cache adapters: external protocols.
7. `core/search.py`, `actions/`, and tests for the feature you are changing.

## Extending the service

To add a document tool, implement the authorized backend operation and gateway
method, define a strict argument schema, implement its handler, and register a
`ToolSpec`. Add allowed/denied tests. Never add a generic model-controlled HTTP
tool accepting arbitrary URLs, credentials or methods.

To replace Gemini, implement the `LanguageModel` protocol including streaming and
change the adapter selection in `bootstrap.py`. Document retrieval is implemented
by Node's `SearchDocuments` and `IndexDocument` use cases, with PostgreSQL full-text
and pgvector adapters. Python's `core/search.py` validates its passage result
contract; `rag/retriever.py` preserves the existing keyword-candidate path for
older backends or deployments with hybrid disabled.
Keep permission filtering and revision/deletion handling at the backend retrieval
boundary. See [the search architecture decision](../docs/adr/0005-indexed-document-search.md).
Do not turn the chat history cache into a document index.

To scale to multiple workers, Redis conversation storage is only one part of the
work: pending approvals and request budgets also need shared coordination. Until
then the supported service topology is one Python worker.

## Verification and deployment boundaries

Architecture tests forbid HTTP/vendor imports in business packages. Behavioral
tests cover ownership, stale leases, interrupted turns, revoked document access,
tool approval, SDK serialization and SSE. Fake-model tests validate wiring and
policies, not live model quality. Live evaluations explicitly require `--run-live`.

The editor's existing production image does not package the Python service.
`ai/Dockerfile` builds its own non-root runtime; the reusable AI delivery workflow
tests, scans and publishes the same image to GHCR. When configured, a following
job deploys that digest to an existing Render Free web service and waits for it
to become live. Provider HTTP requests and deployment orchestration live in
`scripts/render/client.mjs` and `scripts/deploy-ai-render.mjs`, respectively.
The container supports one worker. Public auth integration is still required.
A production integration needs a separate supervised AI process, verified backend
login, TLS and a same-origin proxy. An example proxy location is:

```nginx
location /ai-api/ {
    client_max_body_size 7m;
    proxy_pass http://127.0.0.1:8001/;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 110s;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

This is a streaming proxy fragment, not a complete deployment. Switch to backend
authorization before public document access. Bind the AI process to loopback,
keep API keys server-side, and exclude chat/document bodies and credentials from logs.
