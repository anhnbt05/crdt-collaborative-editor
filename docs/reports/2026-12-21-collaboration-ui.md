# Workspace and collaboration UI review

The workspace now emphasizes document titles, search and actions. Repeated slogans and ownership copy were removed. Document cards use a quieter paper preview, clear update dates and separate sharing, rename and delete controls. Existing personal workspaces, document roles, themes and backgrounds remain the model.

Sharing groups invitations, existing members and general link access. Notifications default to enabled; opting out still creates a private invitation link. Copy controls report success and select the link for manual copying when clipboard access fails. Opening sharing from a document card retains its title. Narrow layouts wrap the invitation controls instead of widening the dialog.

Comments use a scrollable thread with author avatars and timestamps, plus a composer that remains visible. Initial loading opens at the latest comments; older pages remain available. Failed submission preserves the draft, and Ctrl/Command+Enter submits it. Viewers receive read controls only.

Broad access-card button overrides were removed. Shared button variants own hover colors using theme tokens. Workspace background swatches preserve their actual background on hover. Browser checks measure primary-button text contrast at least 4.5:1 across all six themes and verify sharing/comments fit at 320px.

## Responsibilities

- Components compose presentation; `useDocumentSharing`, `useDocumentComments`, `useDocumentActions` and `useWorkspaceAppearance` own their respective workflows.
- `useAccountSession` owns refresh, identity changes and session cache coordination; `AccessProvider` supplies context and loading feedback.
- API adapters use the shared HTTP client. Sharing cancels obsolete requests and serializes updates. Server authorization remains authoritative.
- Shared buttons, fields, avatars, copy-link feedback and empty states own their CSS. Architecture checks reject direct HTTP calls in views and enforce dependency direction. No generic form framework or new service hierarchy was introduced.

## Validation

- TypeScript: server, client and tests passed; production frontend and standalone server/tool bundles built.
- Unit/integration: 202 passed; two optional stress tests skipped. SQL tests used a disposable PostgreSQL database.
- Browser: all 147 tests passed, including the SQL workspace/admin and Google-linking flows. All nine collaboration UI tests passed again after the final title/layout adjustment.
- Production PWA/update: six passed. Operational/development lifecycle checks: 29 passed, one Linux-only check skipped on Windows.
- Standalone deployment smoke and container smoke passed, covering authentication, administrator provisioning, authorization, two-client synchronization, history persistence, restart and runtime isolation. The local Docker build used a build-only Debian mirror host override after DNS stalled; repository networking configuration was unchanged.
- Local environment values and private administrator credentials were checked against repository files and the existing unpublished commits without printing the values. Private environment/data/test artifacts stay ignored.

Owned test servers and the disposable database were stopped. No production deployment was performed.
