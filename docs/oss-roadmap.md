# Development, deployment and OSS readiness

Status recorded on **2026-12-08**. This file separates work prepared in source from live infrastructure and repository settings. The supplied roadmap remains the scope; advanced authenticated collaboration is a separate feature tracked in [issue #12](https://github.com/anhnbt05/crdt-collaborative-editor/issues/12), not completed by the sandbox hardening here.

| Deliverable | Status | Evidence or remaining dependency |
| --- | --- | --- |
| Public repository | Verified | `gh repo view`: PUBLIC |
| Product name and license | Prepared | SyncWrite throughout product UI/docs; MIT chosen by user delegation; dependency notices included |
| Security review | Local checks completed; hosting gate pending | Origin/resource/input guards, dependency upgrades, current/history secret scans and regression tests; see `SECURITY.md` and validation report |
| Azure VM and persistent storage | Login/quota/policy/what-if verified; not provisioned | Students basic plan in `docs/azure-student-budget.md`; spending approval pending |
| Static Public IPv4 handoff | Pending | An actual deployed VM/IP is required |
| DNS, HTTPS and WSS | Configuration prepared; not live verified | Domain owner and hostname required |
| GitHub About | Owner action required | `wangming1389` has WRITE; metadata update returned HTTP 404; no change asserted |
| English README and technical docs | Prepared | README, architecture, deployment, compatibility, history and benchmark docs |
| GitHub Actions | Prepared | Build/unit/audit, browser/PWA, secrets, infrastructure validation; explicit manual benchmarks |
| OSS contribution/security docs | Prepared; private reporting setting pending | CONTRIBUTING, SECURITY, CHANGELOG, templates, LICENSE and notices |
| Tests and benchmarks | Local results recorded | `docs/validation.md`, `docs/benchmarks.md`, raw measured reports |
| v0.1.0 release | Prepared; not published | Verified commit, review, CI, deployment acceptance and team release decision |
| Codex for OSS | Draft prepared; not submitted | Applicant details and final review required |

## GitHub owner actions

Description:

```text
A local-first collaborative rich-text editor powered by Yjs CRDT, featuring offline editing, version history, safe restoration, and reproducible distributed systems benchmarks.
```

Topics: `crdt`, `local-first`, `collaborative-editing`, `yjs`, `tiptap`, `distributed-systems`, `offline-first`, `pwa`, `typescript`, `property-based-testing`, `websocket`, `rich-text-editor`.

Leave the website unset until the public domain passes the deployment acceptance checks. Enable private vulnerability reporting (currently disabled), establish a private security contact and configure branch protection/rulesets after the first CI run makes the job names available. Require build/unit, browser/PWA, secret scan and infrastructure validation plus maintainer review. Do not bypass protections for the initial release.

The attempt to update About and enable private vulnerability reporting was denied by GitHub with HTTP 404 despite successful repository reads and WRITE access. An owner/admin must perform those settings changes. This is a repository permission limit, not a request to share tokens.

## Deployment handoff record

| Item | Actual value |
| --- | --- |
| Subscription / operator | Azure for Students; authenticated operator settings kept locally |
| Resource group / VM / Azure region | Planned: rg-syncwrite / vm-syncwrite / Central India; not provisioned |
| Static Public IPv4 / Standard+Static verification | Pending — do not use an example IP |
| Domain owner / agreed hostname | Pending |
| HTTPS URL / WSS endpoint | Pending |
| Deployed full commit SHA | Pending |
| Dated estimated monthly cost / approval | 2026-12-08: $11.1095 base/month without free VM allowance; $15 monitoring budget proposed; spending approval pending |
| Data disk mount and reboot verification | Pending |
| Off-host backup / successful recovery drill | Pending |
| TLS renewal / external smoke test | Pending |
| Public exposure approval and residual-risk review | Pending |

Use [the Vietnamese onboarding guide](azure-quickstart.vi.md) to collect inputs and [the deployment runbook](deployment.md) to execute. Static IP must be retrieved from Azure, verified against the VM and handed to the domain owner before DNS/TLS work.

## Release checklist

- [ ] Review the implementation and merge only after required CI checks pass.
- [ ] Verify the final clean commit, lockfile, versions, notices, changelog and no existing `v0.1.0` tag/release.
- [ ] Re-run benchmarks on an isolated environment; record source identity and preserve raw output. Never reuse a dirty-checkout result as a clean release result.
- [ ] Verify live deployment acceptance, restart persistence, backup/recovery and rollback compatibility.
- [ ] Have the team confirm release scope and known limitations.
- [ ] Prepare a draft GitHub Release with [the release notes](releases/v0.1.0.md), pinned to the verified commit; publish/tag only after the review above.
- [ ] Record actual demo URL, deployed SHA and release URL.
- [ ] Review and submit the [OSS application draft](codex-oss-application.md) with accurate applicant information.

No automatic merge, tag publication, paid provisioning or application submission is implied by a checkbox being prepared in source.
