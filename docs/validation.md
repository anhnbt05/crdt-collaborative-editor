# Local verification record

Recorded on **2026-12-08** for the production/OSS preparation change. Platform: Windows x64, Node v22.14.0, pnpm 10.34.1. Source was a modified checkout based on `b787cde605b05a059fab833bc7abe3c93ec60709`; these results are not a published-release or Azure acceptance report.

The curated benchmark reports were subsequently regenerated at clean commit `9b26fb620f621967c1c535b2cfeb81abfcaf2e0a`; see their `source.dirty: false` metadata and [updated summary](benchmarks.md). Browser/unit checks above describe the implementation; Linux CI verifies the review commit separately.

| Check | Actual result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Passed |
| `pnpm build` | Passed: server/client type checks, Vite build and PWA service worker |
| Tests TypeScript (`pnpm --filter tests exec tsc --noEmit`) | Passed |
| `pnpm test:unit` | 18 files; 124 passed, 2 pre-existing benchmark tests skipped |
| `pnpm test:e2e` | 74 passed, Chromium; responsive and 120%/200% headed zoom included |
| `pnpm test:e2e:pwa` | 5 passed with real production builds/service workers |
| `pnpm test:benchmark` | Completed; 15 measured convergence trials and 15 quality cases passed |
| `pnpm test:benchmark:scale` | Completed: 10/50/100 clients, three trials each |
| `pnpm audit --audit-level low` | No known vulnerabilities reported after upgrades/overrides |
| `pnpm notices` | Generated full production dependency notices, including bundled font license texts |
| Gitleaks 8.30.1, Git history | 34 commits scanned, no leaks reported |
| Gitleaks 8.30.1, current tracked/untracked source | Staged source copy scanned with redaction; no leaks reported |
| Bicep compilation | `infra/azure/main.bicep` compiled successfully with Bicep CLI |
| Bash syntax | Deployment, backup and proxy-check scripts passed `bash -n` |
| PowerShell syntax | Provisioning script parsed without errors |
| Standalone deployment smoke | Passed: copied bundle without node_modules, HTTP/WS two-client convergence, disk persistence/restart and bounded production startup |
| Students subscription planning | Login, allowed-region policy, quota, retail estimate and subscription-level what-if verified; see student cost plan |

Security integration tests exercise production configuration refusal, allowed/forbidden browser Origins, missing demo WS Origin, hidden metrics, route/method handling, invalid names, malformed/oversized/non-JSON bodies, HTTP throttling with spoofed forwarded headers, raw socket capacity, concurrent room admission and frame-size rejection before document load. Existing compatibility/restore tests remain intact. Vitest 4 requires explicitly resetting the module-factory filesystem mock between fault-injection tests.

The browser fixtures redirect the same-origin `/collaboration` endpoint through a shared helper to each test's isolated server. The standard browser server uses a temporary data directory, and CI refuses reuse of an already-running service. Preview end/home keyboard scrolling is handled by the existing sandbox host listener; no script permission was added to the preview.

Linux CI exposed a pre-existing test assumption at a ten-minute history-group boundary. Snapshot selection now uses immutable IDs and explicitly opens collapsed groups. The restore scenario forces its original snapshot into an older presentation group to cover this case deterministically, preserving real server content, stale-approval rejection and restore-generation assertions.

## Not verified by local checks

The initial local checks did not verify live Azure behavior. Deployment was subsequently approved and completed in East Asia; [the separate Azure acceptance record](reports/2026-12-08-azure.md) records the actual IP/hostname, HTTPS/WSS, certificate-renewal dry-run, multi-browser offline reconnection, VM-reboot persistence and isolated cold-backup recovery. The [student cost plan](azure-student-budget.md) records the approved estimate and $20/month notification budget. Nginx was also validated on the Ubuntu VM. Public abuse resistance under sustained load, ongoing monitoring and future backup retention are operational responsibilities, not established by these checks.

The initial authenticated GitHub account had WRITE access. About edits and enabling private vulnerability reporting returned HTTP 404; owner/admin action remains required for those settings and branch protection. Subsequent custom-domain and GHCR/OIDC checks are recorded in [delivery acceptance](reports/2026-12-09-ci-cd.md). The [v0.1.0 release](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0) supplies its own final source, CI, image and benchmark records; the OSS application remains unsubmitted. The measurements above are retained as the original dated implementation record.

Audit and secret scanning are point-in-time tools with detection limits. They do not replace identity/authorization work in issue #12, operational review or a verified recovery drill. See [security scope](../SECURITY.md), [deployment](deployment.md) and [benchmark limitations](benchmarks.md).
