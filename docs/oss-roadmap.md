# Development, deployment and OSS readiness

Status recorded on **2026-12-09**. This file separates work prepared in source from live infrastructure and repository settings. The supplied roadmap remains the scope; advanced authenticated collaboration is a separate feature tracked in [issue #12](https://github.com/anhnbt05/crdt-collaborative-editor/issues/12), not completed by the sandbox hardening here.

| Deliverable | Status | Evidence or remaining dependency |
| --- | --- | --- |
| Public repository | Verified | `gh repo view`: PUBLIC |
| Product name and license | Prepared | SyncWrite throughout product UI/docs; MIT chosen by user delegation; dependency notices included |
| Security review | Sample-data hosting checks passed; operational limits remain | Origin/resource/input guards, secret scans, private backend bind and live CSP/history checks; see `SECURITY.md` and Azure acceptance |
| Azure VM and persistent storage | Deployed in East Asia after approval | Managed disk, full VM reboot and fresh-browser persistence verified |
| Static Public IPv4 handoff | Verified and handed to the user | Standard/Static **52.229.154.6**, association to the NIC/VM checked |
| DNS, HTTPS and WSS | Verified on Azure and custom hostnames | https://crdt.ngocanh2005it.site; custom-domain two-browser WSS/offline smoke passed |
| GitHub About | Owner action required | `wangming1389` has WRITE; metadata update returned HTTP 404; no change asserted |
| English README and technical docs | Prepared | README, architecture, deployment, compatibility, history and benchmark docs |
| GitHub Actions | Merged and live | Five validation jobs; tested-image GHCR publication/provenance and main-only Azure OIDC deployment passed; see [CI/CD acceptance](reports/2026-12-09-ci-cd.md) |
| OSS contribution/security docs | Prepared; private reporting setting pending | CONTRIBUTING, SECURITY, CHANGELOG, templates, LICENSE and notices |
| Tests and benchmarks | Local, CI and Azure smoke results recorded | `docs/validation.md`, `docs/benchmarks.md`, `docs/reports/2026-12-08-azure.md` |
| v0.1.0 release | Initial public OSS/demo scope | [Release page](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0) records the tagged source, CI/image identity, checksums and clean-source benchmark assets |
| Codex for OSS | Draft prepared; not submitted | Applicant details and final review required |

## GitHub owner actions

Description:

```text
A local-first collaborative rich-text editor powered by Yjs CRDT, featuring offline editing, version history, safe restoration, and reproducible distributed systems benchmarks.
```

Topics: `crdt`, `local-first`, `collaborative-editing`, `yjs`, `tiptap`, `distributed-systems`, `offline-first`, `pwa`, `typescript`, `property-based-testing`, `websocket`, `rich-text-editor`.

The current verified sample-data website is `https://crdt.ngocanh2005it.site/`; the Azure URL is retained for existing local drafts. Enable private vulnerability reporting (currently disabled), establish a private security contact and configure branch protection/rulesets using the passing CI job names. Require build/unit, browser/PWA, secret scan, infrastructure validation and container security/persistence plus maintainer review. [GHCR/OIDC delivery](ci-cd.md) is active with anonymous package pulls and `DEPLOY_ENABLED=true`. Do not bypass protections for the initial release.

The attempt to update About and enable private vulnerability reporting was denied by GitHub with HTTP 404 despite successful repository reads and WRITE access. An owner/admin must perform those settings changes. This is a repository permission limit, not a request to share tokens.

## Deployment handoff record

| Item | Actual value |
| --- | --- |
| Subscription / operator | Azure for Students; authenticated operator settings kept locally |
| Resource group / VM / Azure region | rg-syncwrite / vm-syncwrite / East Asia |
| Static Public IPv4 / Standard+Static verification | **52.229.154.6**, Standard/Static, verified and handed off |
| Domain owner / agreed hostname | Custom domain configured by the teammate: crdt.ngocanh2005it.site; Azure hostname retained for existing local drafts |
| HTTPS URL / WSS endpoint | `https://crdt.ngocanh2005it.site/`; `wss://crdt.ngocanh2005it.site/collaboration`, real two-browser/offline smoke passed |
| First verified container deployment | `f77942047ff4b73108cfa8d96e8d874ba1562ac0`; query `/release.json` for the current source identity |
| Dated estimated monthly cost / approval | 2026-12-08: $15.913 base/month without free VM allowance; East Asia + $20/month alerts explicitly approved, budget created/read back |
| Data disk mount and reboot verification | Passed; UUID-mounted separate 4 GiB disk, fresh browser verified content/history after VM reboot |
| Off-host backup / successful recovery drill | Passed manually; checksummed local off-host copies plus separate-directory recovery/metadata/restore drill; recurring automation remains operational work |
| TLS renewal / external smoke test | Passed; renewal dry-run/deploy hook, active timer, real browser WSS/offline/PWA/history/restore |
| Public exposure and residual risks | Anonymous sample-data sandbox only; auth/ACL issue #12, ongoing abuse/resource monitoring and private reporting remain outstanding |
| GHCR / container CD | Active; `DEPLOY_ENABLED=true`; publish, attestation verification, VM-scoped OIDC exchange and exact-digest activation passed; [acceptance](reports/2026-12-09-ci-cd.md) |

Use [the Vietnamese onboarding guide](azure-quickstart.vi.md) to collect inputs and [the deployment runbook](deployment.md) to execute. Static IP must be retrieved from Azure, verified against the VM and handed to the domain owner before DNS/TLS work.

## Release process and remaining work

The user authorized publication of v0.1.0 as the existing public OSS/demo scope on 2026-12-09. Authentication/ACL in issue #12 and PR #18 are excluded from this release. The [release page](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0) is the source of truth for actual publication, tagged SHA, CI/image identity and verification assets; the demo follows main independently.

For each release:

1. Review the implementation and merge only after all validation gates pass. Update versions, notices, changelog and [release notes](releases/v0.1.0.md); confirm scope and known limitations before freezing the final commit.
2. Verify a clean final checkout and matching successful main CI/CD. Run benchmarks locally in isolation at that exact commit and retain raw source/environment metadata. Do not run load tests on the public demo.
3. Verify image provenance, digest, public release identity and sample-data persistence. Keep the documented backup/recovery and code rollback boundaries; dated older acceptance records retain their own source identities.
4. Prepare a draft with the exact target, notes, SBOM, benchmark records, release manifest and checksums. Create/verify the annotated tag, then publish only after those records agree. Keep published tags fixed.

Owner/admin settings listed above remain operational follow-up. The [OSS application draft](codex-oss-application.md) still needs the actual applicant's private details and approval of the program terms before submission; publishing a software release does not submit that application.
