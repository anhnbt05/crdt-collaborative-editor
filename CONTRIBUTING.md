# Contributing to SyncWrite

Use Node.js 22 and pnpm 10.34.1. Install with `pnpm install --frozen-lockfile`, then run `pnpm dev`. The backend must stay on loopback during local development. Use sample documents when recording screenshots or test failures.

## Propose a change

Issues and specifications live in this repository's GitHub Issues. Read the relevant issue, [AGENTS.md](AGENTS.md), [domain glossary](GLOSSARY.md) and applicable documents before changing behavior. Use the canonical triage labels in `docs/agents/triage-labels.md`. Discuss protocol/schema or restore changes before introducing an incompatible data format.

Use a descriptive branch such as `fix/offline-reconnect` or `feat/history-filter`. Keep pull requests focused. Explain the concrete trigger, resulting behavior, validation and any data/deployment implications. Use clear commit messages such as `fix: reject stale restore approvals`. Do not commit generated reports, private data, `.env` files or credentials.

## Design conventions

- Keep UI rendering in components, browser side effects in hooks/utilities, transport validation at server boundaries and document behavior in services.
- Reuse the existing toolbar buttons, focus/popover hooks, history models and shared contracts. Extract a common abstraction when there is a real shared responsibility.
- Treat participant names, awareness state and document content as untrusted. Do not inject content into unsandboxed HTML or trust a display name as identity.
- Preserve local drafts and restore generations. A new build number alone is not a schema migration.
- Keep document API responses uncached; exclude API and WebSocket routes from service-worker navigation fallback.
- Keep the public home page discoverable while document URLs remain `noindex`. Do not put document contents or user identifiers into social metadata or logs.

## Validate

Run checks appropriate to the change:

```bash
pnpm typecheck
pnpm test:unit
pnpm test:e2e
pnpm test:e2e:pwa
pnpm build
pnpm audit --audit-level low
```

Install Chromium with `pnpm --filter tests exec playwright install chromium`. On Linux use `--with-deps` and run browser suites under Xvfb. CI runs build, audit, unit/property tests, browser/PWA tests and a full-history secret scan with read-only repository permissions. Benchmarks are an explicit manual workflow because their workload and environment matter.

Dependency updates must include the lockfile and regenerated `pnpm notices` output. Review any missing license text and pinned security overrides. Re-run PWA tests after build-tool changes.

Dependabot's `npm` ecosystem includes this pnpm workspace; keep `pnpm-lock.yaml` as its only package-manager lockfile. Minor/patch Actions updates are grouped, while Node major upgrades require a coordinated runtime review. See [the maintainer guide](docs/maintainer-guide.vi.md) for bot review, PR templates and release/image tags.

Property-test failure artifacts record a seed, shrink path and operation trace under `tests/reports/`. Preserve them when reporting a failure. Do not hide nondeterminism with blanket retries or weaken convergence/restore checks to make CI green.

Vulnerabilities belong in the private reporting process in [SECURITY.md](SECURITY.md).
