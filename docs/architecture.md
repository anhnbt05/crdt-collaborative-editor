# Architecture

SyncWrite is one collaboration context with a browser-local replica per open editor and one authoritative persistence service. Yjs supplies the CRDT algorithm; this project studies integration, recovery behavior and observable convergence rather than proposing a new CRDT.

## Relational accounts and personal workspaces

The production composition root is `bootstrap/createApplication.ts`. It connects to PostgreSQL, verifies the required schema, constructs Better Auth with the SQL adapter, injects document authorization and the personal-workspace service into Hocuspocus, and owns pool/mail-worker cleanup. `createServer` still accepts in-memory/file adapters for isolated compatibility fixtures; the application entry never silently falls back to them.

`infrastructure/database/schema.ts` and committed SQL migrations define account, personal-workspace, document ACL, invitation and email-outbox storage. Exactly one workspace belongs to an account; no workspace/team membership exists. `infrastructure/security/managedAuth.ts` delegates identity and verification to Better Auth. `PostgresAccessService` adapts identity and SQL grants to the asynchronous `AccessService` port. `PostgresWorkspaceService` supplies personal lists/preferences without granting workspace-wide access to collaborators. HTTP adapters receive these ports; they do not instantiate database adapters.

Async WebSocket checks preserve outgoing message order and fence permission changes during an awaited lookup. The bounded, short-lived authorization cache is explicitly invalidated before affected connections are rechecked. SQL-backed accounts do not change the single-process/filesystem requirements of collaboration and restore orchestration.

`AccountReader` and `WorkspaceAccess` are the narrow session/permission ports used by workspace operations. The workspace SQL adapter receives its database separately and does not import a concrete authentication adapter. `application/services/requireAccount.ts` owns the common authenticated-account guard; `infrastructure/persistence/personalWorkspace.ts` owns concurrent creation of the unique workspace row. Both document creation and workspace loading reuse that persistence operation. Persisted theme IDs and their validation live in `shared/themes.ts`; browser-only labels, colors and previews remain in the browser theme definitions.

Email delivery uses a `MailSender` port with SMTP and Resend adapters. Invitation creation and its optional email-outbox message commit in one SQL transaction. The invitation inbox is the single place to accept/decline requests; there is no separate in-app notification feed or read endpoint. A bounded outbox worker claims jobs with leases and retries; SMTP acceptance is at least once. Verification messages use explicit email buttons. Provider failures are logged as categories, never raw request bodies or credentials. The retired notification table has a bounded compatibility purpose described in [ADR 0003](adr/0003-retire-workspace-notifications.md).

The lazy `features/workspace` entry composes shared controls, dialogs and form fields. Its query cache is account-scoped and cleared when identity changes. Appearance preferences are included in the application session so direct document links also apply the correct account theme. Background bytes remain in an owner-protected filesystem store reusing image validation; their metadata lives in SQL. See [the accepted decision](adr/0001-personal-workspaces-and-relational-auth.md) and [account workflows](authentication.md).

## Boundaries

| Layer | Existing modules | Responsibility |
| --- | --- | --- |
| App composition | `client/src/app` | Route selection, lazy feature entry points, release updates, app header |
| Client features | `client/src/features/{editor,history,admin,home,ai}` | Feature components, hooks, API adapters, models and styles kept together |
| Shared browser code | `client/src/shared/{ui,hooks,theme,document,model,utils,styles}` | Reusable controls, focus/popover behavior, themes, font definitions and display contracts |
| Shared contracts | `shared/` | Protocol/schema validation and history metadata/comparison shapes |
| Domain | `server/src/domain` | History/catalog models, storage-key validation and transport-independent error reasons |
| Application | `server/src/application/{services,ports}` | History/restore/deletion workflows and the interfaces they require |
| Infrastructure | `server/src/infrastructure/{persistence,collaboration}` | Atomic file storage, retention, Yjs rendering/comparison/restore, Hocuspocus session operations |
| Presentation | `server/src/presentation/{http,security}` | Request parsing, authentication, Origin/body/rate guards and HTTP error mapping |
| Server composition | `server/src/bootstrap/createServer.ts`, `server/src/index.ts` | Construct adapters, inject dependencies, bind Hocuspocus hooks and start the process |
| Operations | `infra/` | TLS termination, process isolation, persistent disk, deployment and recovery |

Server domain and application modules import only their own layer, inward layers and the shared contracts. They do not import Yjs, Hocuspocus, filesystem APIs or HTTP types. `VersionHistoryService<Document>` receives a `HistoryDocuments<Document>` port plus storage ports and a token factory. `yjsHistoryDocuments` implements document operations, while the service owns serialization, restore generations, checkpoints and retirement. `HocuspocusSessions` adapts live document metadata, disconnection and unloading to the administration port. The bootstrap is the place that selects concrete implementations.

This uses ports and adapters with an inward dependency rule. CRDT describes how replicas merge; it does not prescribe a folder layout. Client features follow React composition rather than reproducing the server's layer hierarchy. Shared client code cannot import features or the app shell. Feature hooks/API/models cannot import view components. Architecture tests inspect static imports, dynamic imports and re-exports to keep these rules enforceable.

Components reuse the shared toolbar primitives, dialog focus hook and popover positioning/focus hook. The same history preview frame is used for historical snapshots and comparison output. Transport guards are centralized so a new history route must pass the same Origin, request-size and rate checks.

All JSX action buttons compose `shared/ui/Button`. General variants share styling and native button/ref behavior; `ToolbarButton`, `HistoryActionButton` and `PanelActionButton` add the behavior and presentation of their own context. Toolbar focus preservation stays explicit so a formatting action can retain the editor selection while a dialog close button can receive focus. Responsive control height is defined in `shared/styles/tokens.css`. `shared/ui/Pagination` accepts page data and a change callback without depending on document services. Administration labels live in `features/admin/model/documentPresentation.ts` rather than being imported from another view component.

The theme picker owns its styles in `shared/theme/theme-picker.css`; picker surfaces/headings and toolbar buttons own their shared styles under `shared/ui`. Homepage and admin rendering therefore do not require editor CSS. Editor/history styles load with the editor; the history panel layout is also available to its loading fallback. Font definitions and sandboxed preview font CSS remain shared.

`PickerPopover` provides the common surface, accessible label and optional heading. Font, theme and alignment pickers use a listbox with selectable options. Table operations use a group of action buttons so commands like deleting a row have no selection state.

`useToolbarState` reads the current Tiptap selection. Selecting an image limits `AlignmentControl` to left, center and right. The same TextAlign extension writes `textAlign` on images, paragraphs and headings. The editor owns the selection and document state throughout.

`DocumentTable` uses Tiptap's `TableView` to refresh the column definitions when local or remote edits change the table. `TableInsertLayer` delegates pointer events across the editor. The `tableEdge` helper identifies the boundary and positions one temporary guide outside the editable content. Only a click resolves the cell to a document position and runs Tiptap's insertion command. The `TableControl` menu uses the same commands on the selected cell for touch and keyboard users.

`imageView` renders the image node as a figure. Pointer movement previews the new width locally. Releasing the handle commits the width once through the editor so collaborators and history see the same result. Both the live view and the server's history renderer use `shared/images.ts` to constrain width and alignment. Markdown exports keep the image link and alt text.

`ListboxOption` owns option roles, selection classes and default tab stops for the theme, font and alignment pickers. `useDismissiblePopover` owns keyboard navigation, dismissal and positioning. `Dialog` owns the modal portal, backdrop and dialog semantics; callers compose `useDialogFocus` and supply their dismissal policy. This preserves the distinction between cancelling a restore confirmation with Escape and closing its preview, and allows deletion to remain blocked while its request is running.

The history feature under `client/src/features/history` separates the lifetime of the panel from the lifetime of one selected snapshot.

| Responsibility | Owner |
| --- | --- |
| List and selection | `useVersionHistory` refreshes the list while the panel is open. `HistoryVersionList` keeps the pin filter and expanded time group across refreshes. |
| Snapshot and restore | `HistoryPanel` keys `HistoryPreview` by document and snapshot ID. Changing either unmounts the previous preview and cancels its read. `useHistoryPreview` submits the selected snapshot's precondition and requires review after a conflict. |
| Presentation | `HistoryPreview` shares the restore action and feedback between the panel and `HistoryPreviewModal`. The editor supplies the callback that returns focus to the live document. |
| Metadata and comparison | `useHistoryMetadata` owns the draft being edited. `useHistoryComparison` owns comparison requests and results. |
| Data rules | `model/historyModel.ts` groups snapshots and reconciles metadata by version. A refresh can update author names while preserving a newer pin or title. |
| HTTP | `api/historyApi.ts` translates server responses and error codes into typed results and user messages. |

`tests/src/architecture.test.ts` checks dependency direction and keeps native buttons, modal portals and HTTP calls in their intended layers.

The editor component composes `useCollaborativeEditor`, `useCursorLabels`, and `useDocumentTitle` rather than owning their side effects. `useDocumentSetting` adapts Yjs observers to React's `useSyncExternalStore`; font and title consumers subscribe only to their own setting. `LoadingStatus` is shared by the lazy editor boundary and editor initialization states. Existing `DocumentActions` and `ToolbarButton` remain the shared entry points for document forms and formatting actions.

`useCollaboration` owns one session's lifetime from React and subscribes to its state. `features/editor/infrastructure/collaborationSession.ts` coordinates provider connections, the IndexedDB replica, contract/generation acceptance, quarantine saves and disposal together. A disposed session cannot publish state into a newly opened editor. React hooks do not construct providers or open databases directly. Reuse targets stable behavior and explicit boundaries; session coordination remains one unit.

`DraftRecovery` displays the actions supplied by `useDraftRecovery`. The hook chooses the live document only for the active draft. For archived drafts, `readDraft` opens the correct database and releases it after serialization. The `draftBackup` adapter reads the Yjs fragment for Markdown or encodes the full state for advanced recovery. Both formats use the same browser download helper. Document exports and chat composition share the Markdown table formatter.

Image support uses small adapters with explicit responsibilities: `DocumentImage` defines the Tiptap schema/rendering, `createImagePastePlugin` owns clipboard/upload cancellation and CRDT-relative insertion, and `uploadDocumentImage` owns the browser HTTP call. The server's image route factory receives the application `ImageStore` interface; `FileImageStore` implements filesystem persistence without HTTP types or status codes. Storage errors become HTTP responses at `presentation/http/imageHttp.ts`. These are the adapter, observer and dependency injection patterns at actual integration boundaries; additional service classes or generic component frameworks are unnecessary here.

Storage contracts live in `application/ports`, separate from file implementations in `infrastructure/persistence`. The pinned and unpinned retention limits are shared with the client. Operator authentication lives at `presentation/http/adminAccess.ts`, physical deletion at `infrastructure/persistence/documentPurger.ts`, and deletion orchestration at `application/services/documentAdmin.ts`. Administration accepts a plain query DTO; the HTTP adapter parses URL parameters. Administration, metadata and comparison errors carry reasons; HTTP adapters map them to statuses. A missing snapshot file becomes an absent value at the storage boundary, so workflows do not inspect filesystem error codes.

Browser tests can use `E2E_SERVER_PORT` and `E2E_CLIENT_PORT` to run isolated test-owned servers alongside a developer's existing session. Both temporary data storage and API interception stay under test control; routes match API pathnames rather than accidentally intercepting source modules stored in feature `api` folders.

## Editing and persistence

Tiptap/ProseMirror edits a local `Y.Doc`. `y-indexeddb` persists browser changes. Hocuspocus exchanges incremental Yjs updates over `/collaboration`; the UI distinguishes a local save from acknowledgement by the server. A WebSocket connection does not imply that every local edit has been acknowledged.

The server debounces saves (2.5 seconds, maximum 30 seconds) and stores Yjs state together with the restore generation atomically. File paths use hashes of document identifiers. History retains up to 200 unpinned snapshots and 20 pinned snapshots per document. Metadata naming/pinning has its own conflict version and does not change snapshot contents or live state.

Document UUIDs are independent of display titles, which live in `documentSettings.title`. Image bytes stay under `CRDT_DATA_DIR/images/` while the tree contains immutable image URLs. Upload validation checks the contract and restore generation before reading, before writing and after writing; stale uploads cannot insert into a restored editor. Old snapshots retain their attachment references, so deleting a visible image does not delete its file. Attachment count and byte limits live in `shared/images.ts`.

Graceful shutdown flushes document persistence. An abrupt host/disk failure can lose updates not yet durably saved; browser persistence and verified off-host backups are separate recovery layers. Do not claim per-edit durable server acknowledgement.

## Operator administration and deletion

The lazy `/admin` entry reuses the account provider, shared authentication layout and fields. `useDocumentAdmin` owns abortable inventory/deletion requests and visit-scoped query caches; it holds no credential. `AdminAccess` adapts the HttpOnly session cookie to the administrator authorization port after shared Origin/rate guards. The SQL account adapter checks session validity and the current `system_role` on every privileged request, bypassing the document authorization caches. Public account endpoints cannot assign system roles or usernames. A trusted, separately bundled operator tool provisions username/password administrators using Better Auth-compatible hashes; the UI and normal accounts share the same native session lifecycle.

`DocumentCatalog` owns UUID/storage-key inventory and durable tombstones in `document-catalog.json`. It imports existing state files and recovers identifiers from matching history indexes when possible; unavailable legacy identifiers/dates remain unknown. `DocumentAdminService` commits deletion intent before closing collaborators and delegates physical cleanup through a purger adapter. Version-history tasks serialize retirement with pending saves/restores/metadata writes; attachment cleanup waits for pending file writes. HTTP, WebSocket admission/messages/outgoing traffic and uploads consult tombstones, so an offline replica cannot recreate a deleted ID. Successful logical deletion can return cleanup-pending status; retries are idempotent. Catalog writes are drained/closed on server destruction.

The complete server data directory, including the catalog, is the backup/recovery unit. Device drafts are kept separately with a terminal deleted-document reason and raw Yjs export; deletion does not remotely erase browser caches or off-host backups. Operator deletion releases demo capacity, while historical creation/deletion counts remain in the catalog. See [operator setup and behavior](admin.md).

## Compatibility and restore

Application release/build, protocol/schema, restore precondition and restore generation are different concepts. [Compatibility](compatibility.md) describes the protocol contract. [Restore safety](restore-safety.md) describes the live precondition and generation boundary. A stale or incompatible offline draft is kept separately for deliberate backup/recovery rather than automatically merged into the new live state.

Preview and comparison are read-only. Comparison captures server-confirmed live state at a point in time and reports later changes without mutating the displayed result. It does not include an unacknowledged local draft, detailed formatting differences or per-block authorship. See [comparison](history-comparison.md) and [metadata](history-metadata.md).

## Hosting and security

Nginx serves `client/dist` and proxies HTTPS/WSS requests to `127.0.0.1:1234`. The backend is never a public VM ingress port. A separate managed disk mounted at `/var/lib/syncwrite` holds state, contracts and history. The service runs as an unprivileged user; release files are administrator-owned and read-only to that user.

Production uses a standalone Node bundle built/tested off the VM. CI's `runtime-build` artifact supplies the backend/static client to one tested container image, which is published to GHCR and deployed by digest after provenance verification. Nginx serves the matching extracted frontend while the non-root backend container binds through host loopback. Deployment checks the embedded commit and origin before activation; it does not install build tools or run tests on the 1 GiB student VM. Development uses the repository coordinator in `scripts/dev.mjs`: it owns both child processes, checks ports, starts Vite after backend health, reloads server source/environment changes, and releases both ports on shutdown. The backend still uses the tsx import hook.

The backend authenticates account sessions using an HttpOnly cookie and evaluates document permissions at HTTP and Hocuspocus boundaries. Restricted documents require an explicit grant. Link-enabled documents grant the configured role to the holder of the link. See [authentication architecture](authentication.md). [SECURITY.md](../SECURITY.md) defines the threat model and the gate before private-document use. Keep demo and real data separate. Multiple backend processes must not write the same data directory: the locking and connection coordination are process-local.

## Delivery and discovery

Vite emits hashed assets. Nginx retains shared immutable assets across releases so old open PWA tabs still load their chunks. The service worker excludes API/WebSocket/health routes from navigation fallback. Updates remain user controlled after the active draft is persisted.

The homepage has static title/description/social metadata and fallback explanatory content. A verified build-time `SITE_URL` adds the canonical URL and homepage-only sitemap. Document and participant query URLs receive `noindex` from the proxy, document views also update the browser robots meta, and social metadata never includes document content. These are crawler instructions, not access controls.

React has a separate runtime chunk. The homepage entry imports the editor lazily and does not preload Tiptap, ProseMirror or collaboration code. The PWA still caches the full application in the background for offline editing; reduced critical-page JavaScript does not mean a smaller complete offline download. Production browser tests verify initial resource loading, metadata through document/home navigation, and service-worker updates with these boundaries.

## HTTP and server state

`shared/http/httpClient.ts` creates the ky client. Requests use same-origin credentials, no browser cache, a 15-second response timeout and zero automatic retries. Feature API adapters own error translation because restore responses can report that a write was already applied even when the status is an error. Chat streaming disables the response-header timeout and keeps its AbortSignal, SSE decoder and end-of-stream checks.

`shared/query/queryClient.ts` configures TanStack Query. Queries share simultaneous reads and consume its AbortSignal. Mutations have no retries. Offline calls fail immediately through the feature's error UI instead of waiting to replay after reconnect. Query data is held in memory.

Feature-level `queries/` files define keys and read functions. History lists poll while observed and reconcile metadata versions during refresh. A preview is discarded when its last observer closes and fetches again when reopened. Its precondition stays fixed during confirmation. Comparisons retain their original content while a separate revision query detects live changes. Successful restores invalidate the document's history queries.

Admin requests use the normal account's HttpOnly cookie. Query keys contain a random visit ID and filters, never credentials. Signing out, losing authorization or leaving the dashboard aborts requests and removes the visit's queries. A late deletion result cannot repopulate a different account's dashboard.

The query cache stores HTTP results only. Yjs, Hocuspocus and IndexedDB retain ownership of the live document and offline drafts. Views consume feature hooks and reuse the existing presentation components.

`shared/credentials.ts` defines credential limits used by the authentication adapter, administrator provisioning and client validation. `accountValidation` contains pure, localized field checks; `useFieldValidation` tracks interaction, submit visibility and first-error focus for both authentication hooks. `FormField` renders accessible descriptions, invalid state and theme-aware error styling; `PasswordField` composes it with the existing visibility button. Validation neither queries account existence during typing nor replaces server authentication. These boundaries use composition and small functions rather than a generic form framework.

`SharePanel` composes the invitation form, membership list and general access settings. `useDocumentSharing` owns serialized, abortable permission updates through `sharingApi`; permission enforcement remains on the server. `CommentsPanel` renders the thread and composer while `useDocumentComments` owns paginated queries and submission. `useDocumentActions` handles document creation/opening, and `useWorkspaceAppearance` handles appearance drafts and uploads. Shared buttons, fields, avatars, copy-link feedback and empty states own their styling; feature styles avoid broad button overrides that break theme hover colors.
