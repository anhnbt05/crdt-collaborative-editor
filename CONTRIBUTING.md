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

For the optional Python AI service, see [its setup guide](ai/README.md) and
[architecture boundaries](ai/ARCHITECTURE.md). Keep project documentation and
internal prompts in English; multilingual input/output fixtures are intentional.
Run Ruff and `pytest ai/tests` in the AI virtual environment. CI also exercises
the Redis adapter against a Redis service. Live Gemini evaluations are opt-in,
must use synthetic data, and must not run automatically in CI. Never commit
`.env` values or record keys/chat contents in test artifacts. Keep the pinned
Python dependency constraints in `ai/requirements.lock` current when dependencies change.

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

`pnpm test` type-checks the tests, then runs Vitest, the deployment policy tests, Chromium and the PWA suite. Set `CRDT_STRESS=1` to include the larger property tests. The Python suite and production build have their own commands. Playwright starts separate servers on loopback ports 13479 and 5159. If either is busy, choose free ports with `E2E_SERVER_PORT` and `E2E_CLIENT_PORT`. It never attaches to a running editor.

For version history changes, see the [restore regression checks](docs/restore-safety.md#regression-checks).

Dependency updates must include the lockfile and pass `pnpm deps:check`. Run `pnpm notices` to inspect licenses. Vite regenerates the ignored notices artifact before serving or building. Review any missing license text and pinned security overrides. Re-run PWA tests after build-tool changes.

Dependabot's `npm` ecosystem includes this pnpm workspace; keep `pnpm-lock.yaml` as its only package-manager lockfile. Minor/patch Actions updates are grouped, while Node major upgrades require a coordinated runtime review. See [the maintainer guide](docs/maintainer-guide.md) for bot review, PR templates and release/image tags.

Property-test failure artifacts record a seed, shrink path and operation trace under `tests/reports/`. Preserve them when reporting a failure. Do not hide nondeterminism with blanket retries or weaken convergence/restore checks to make CI green.

Vulnerabilities belong in the private reporting process in [SECURITY.md](SECURITY.md).
