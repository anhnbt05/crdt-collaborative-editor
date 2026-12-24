# CI, GHCR delivery and Azure deployment

Production origin: **https://crdt.ngocanh2005it.site**. The application now requires Neon-backed authentication. Activation needs the corresponding production auth configuration on the VM. A failed activation retains the previous release.

## Branch policy

The optional Python AI service has a separate tested image and reusable workflow.
After GHCR publication, a configured Render job deploys the exact digest to an
existing Free web service and waits for a live deployment of that image. It never
creates a service or changes its compute plan. No AI Azure deployment is included.
The Node image and `DEPLOY_ENABLED` do not deploy Python.

Integrate feature work into `dev` first. Pushes to `main`/`dev` and PRs select checks
from the changed paths. Detection and full-history secret scanning always run;
documentation edits do not build images, run browser/Python suites or deploy.

The final check requires `success` for every job selected by these scopes. A
selected job reporting `skipped` or missing its result fails CI. Main app releases
require GHCR publication and, when `DEPLOY_ENABLED=true`, Azure deployment. The
reusable AI workflow applies the same rule to image verification, selected
publication and configured Render deployment. Unrelated jobs and intentionally
disabled deployments may still be skipped; documentation-only changes retain
their small validation scope.

| Changed input | Validation | Main delivery |
| --- | --- | --- |
| Contributor Markdown, `docs/`, issue templates | Scope/policy checks and secret scan | None |
| `client/`, `server/`, `shared/`, Node dependencies or app Docker inputs | App build/typecheck, unit, browser/PWA and container checks | Combined web/backend image and optional Azure activation |
| Python runtime, configuration, dependencies or AI Docker inputs | Python checks and AI image smoke/security checks | AI image and optional Render deployment |
| App or Python tests only | Checks for that component | No runtime image publication |
| `infra/` | Infrastructure validation and delivery tooling tests | No app/AI image publication |
| Render delivery adapter/workflow | AI checks/image verification and delivery tooling tests | AI image and optional Render deployment |
| Shared CI policy/setup | All component checks | Both images, subject to their activation switches |

Frontend and backend share one runtime image and integration suites, so a change
to either selects the app pipeline. Markdown shipped as a runtime asset (for
example under `client/public/` or `ai/src/`) still selects its component.
Unclassified inputs conservatively select every component. `Run workflow` forces
a complete run, including delivery on `main`; use it to reapply reviewed operational
scripts or initialize hosting after configuring its variables/secrets.

Push comparison covers the complete `before..after` range; PRs compare their head
against the merge base. Deleted files and both sides of renames participate, with
no GitHub paths-filter file-count limit. Initial pushes without a baseline also
select full validation. Decisions appear in the workflow summary. Rules live in
[`scripts/ci/scopes.mjs`](../scripts/ci/scopes.mjs).

Dependency audit and the Trivy high/critical gate remain enabled for selected
components. Images are built and tested on the runner (`push: false`) before
publication. A selected failed/canceled check blocks its delivery; an unrelated
skipped component does not. The final **CI checks** job gives branch protection a
stable required check even on documentation-only changes.

`dev` never runs the main-only image export, GHCR publish/provenance or Azure deployment jobs, even with `DEPLOY_ENABLED=true` or a manual dispatch on `dev`. Those jobs require `refs/heads/main`; PR events are excluded. Superseded dev/PR validation may be canceled, while main delivery stays serialized. The current `main` demo remains in place until a separately reviewed `dev` to `main` promotion. This branch policy does not change deployment variables or Azure trust.

## Delivery model

```mermaid
flowchart LR
  Source[PR or main commit] --> Checks[Build, unit, browser/PWA, secrets, infra]
  Checks --> Image[Runtime image: tested artifacts]
  Image --> Verify[Container persistence, rollback state, vulnerability scan]
  Verify -->|main only| Registry[GHCR digest + provenance]
  Registry --> Trust[Anonymous pull check + attestation verification]
  Trust -->|main OIDC, activation switch| Azure[Azure Run Command on one VM]
  Azure --> Transaction[Prepare, cold backup, activate, health/release check]
  Transaction -->|failure| Previous[Restore previous unit, image and frontend]
```

The workflow is [CI](../.github/workflows/ci.yml). Shared Node/pnpm setup lives in a small [composite action](../.github/actions/setup-workspace/action.yml). Application build/typecheck runs once; its standalone backend, static frontend and license become `runtime-build`. The Docker context explicitly allows only these artifacts. No source credentials, `.env`, SSH keys or `node_modules` are sent to Docker.

Runners are pinned to **Ubuntu 24.04** rather than a moving OS alias, matching the VM's supported OS generation. Review runner upgrades deliberately alongside Playwright and infrastructure checks. Browser dependency installation has its own five-minute timeout; install/network failures remain failures rather than skipped tests.

The container job builds a Linux amd64 image and checks the actual non-root runtime, read-only filesystem, capability/memory/loopback controls, two-client CRDT convergence, persisted history and restart. A separate disposable fixture checks rollback filesystem transactions and retention of newer document data; its service/network interfaces are stubbed, so it is not an end-to-end production rollback drill. Trivy produces a CycloneDX SBOM and blocks **fixable HIGH/CRITICAL** vulnerabilities. This intentionally does not claim zero vulnerabilities: unfixed findings and the compiled application's dependency inventory require review alongside `pnpm audit` and third-party notices.

The Node base is pinned by digest; the build applies distribution security updates and removes npm/corepack/yarn because runtime dependencies are bundled. These updates remediate actual findings detected by the initial image gate. Security package resolution can change between builds, so source/SHA tags alone are not a reproducibility guarantee: the tested, checksummed image is transferred without rebuilding, attested and deployed by its exact digest. Linux operational files have explicit LF line endings for Windows checkouts.

Only a successful `main` run can publish. The tested image is saved with a checksum, transferred between jobs, then pushed without rebuilding as:

```text
ghcr.io/anhnbt05/crdt-collaborative-editor:sha-<full-source-sha>
ghcr.io/anhnbt05/crdt-collaborative-editor@sha256:<digest>
```

Publication retries GHCR blob-unavailable errors up to four times with 5/10/15-second delays, always using the same tested image. Authentication and other failures stop immediately. The publisher pulls the resulting immutable digest and checks its image ID against the tested image before exposing outputs to provenance attestation and deployment. Exhausted retries or an image mismatch fail the job.

SHA tags are convenient names and can change on rerun; **deployment uses the digest**. A GitHub build-provenance attestation binds that digest to the source/workflow. Before deployment, `gh attestation verify` enforces the repository, workflow file, `refs/heads/main`, source SHA and GitHub-hosted builder. The OCI revision label and embedded `release.json` are also checked on the VM; labels alone are not signatures.

PR/fork runs cannot publish or request the deployment identity. No `pull_request_target`, untrusted `workflow_run` artifact handoff, registry PAT on the VM or repository self-hosted runner is used. Only the publisher has package/attestation write permissions. CI can cancel obsolete PR runs; main runs are serialized and are not interrupted during activation. The VM also uses a deployment lock.

## VM architecture

Keep the existing Nginx, certificates and renewal hooks. Nginx serves `/opt/syncwrite/current/client/dist` and retained `/srv/syncwrite/assets`, and proxies APIs/WSS to **127.0.0.1:1234**. One image carries both frontend/backend versions; deployment extracts its static files and runs its backend container.

The container runs with the existing host `syncwrite` UID/GID, so the **UUID-mounted managed disk at `/var/lib/syncwrite` retains its ownership and contents**. Only that directory is writable persistently. The root filesystem is read-only, capabilities are dropped, privilege escalation is disabled, PID count is bounded and memory is limited to 512 MiB with 384 MiB Node old-space. Logs rotate at 10 MiB × 3 files. Docker has no public management listener, and no user is added to the Docker group. The root systemd Docker client is distinct from the non-root application inside the container.

Existing `/etc/syncwrite/server.env` remains outside releases. Its allowed Origins, including the teammate's domain configuration, are retained. The runner explicitly sets the container bind address to `0.0.0.0`; Docker publishes it only on host loopback. The existing backend NSG isolation remains in place. TLS, Nginx and SSH rules are not rewritten by routine image deployments.

## One-time setup and activation

Verified on **2026-12-09**: [PR #17](https://github.com/anhnbt05/crdt-collaborative-editor/pull/17) is merged, **`DEPLOY_ENABLED=true`**, and [main CI/CD](https://github.com/anhnbt05/crdt-collaborative-editor/actions/runs/48220891972) has published/attested an image, exchanged Azure OIDC credentials and activated its exact digest on the existing VM. Anonymous GHCR pulls, public release identity, two-browser WSS/offline behavior and retention of pre-migration document content/history passed. An initial startup connection reset exercised automatic rollback to the standalone service; bounded readiness retries fixed that failure before successful activation. See the [acceptance record](reports/2026-12-09-ci-cd.md) for identities and limits.

1. Merge changes only after **CI checks** passes for all selected components. Use that stable check in branch protection and keep required review; the workflow does not change repository rules or create a GitHub environment.
2. A successful main run publishes/attests the image with the repository's short-lived `GITHUB_TOKEN`. This repository's package permits anonymous pulls. For a new package, verify visibility and, if private, have a package admin select **Package settings → Change visibility → Public**. Public OSS images allow credential-free pulls; the deploy preflight refuses private images before contacting the VM. No registry token is forwarded through Run Command.
3. For a new VM, install the reviewed files as an administrator:

   ```bash
   sudo bash infra/linux/install-container-deployment.sh
   ```

   The installer prepares Docker and root-owned scripts in `/usr/local/libexec/syncwrite`; it does **not** replace the running unit. Review root-owned mode-0600 `/etc/syncwrite/deployment.env` (hostname/image repository), `/etc/syncwrite/server.env`, mount and Nginx paths. Each main deployment now sends the operational scripts from its reviewed checkout through Run Command and installs them under the deployment lock before invoking the image deployment. Existing configuration values are preserved, and a regular root-owned `server.env` is restricted to mode `0600`. The production environment is validated and SQL migrations run before the cold backup or service activation.
4. Configure Azure federation with the reusable PowerShell script. It previews by default:

   ```powershell
   ./infra/azure/configure-cd.ps1 -SubscriptionId '<subscription-id>'
   # After reviewing its subject, actions and target VM:
   ./infra/azure/configure-cd.ps1 -SubscriptionId '<subscription-id>' -Apply
   ```

   Windows operators using portable GitHub CLI can pass `-GithubCli '<full-path-to-gh.exe>'`. This creates a user-assigned managed identity, GitHub federation and a custom role assigned only to this VM. Actions are VM read and Run Command execution. **Run Command is administrative guest access**; it is not a harmless read-only capability. No Contributor role or subscription-wide deployment assignment is granted. The script reads GitHub's real OIDC settings, including immutable owner/repository IDs, instead of assuming the legacy subject. Custom subject templates require explicit review. Reapplying the script preserves an existing activation switch and never turns deployment on.
5. After the public package and VM tooling are ready, enable CD and run CI on main:

   ```bash
   gh variable set DEPLOY_ENABLED --repo anhnbt05/crdt-collaborative-editor --body true
   gh workflow run ci.yml --repo anhnbt05/crdt-collaborative-editor --ref main
   ```

   Required repository variables are `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_VM_NAME` and `DEPLOY_ENABLED`. The setup script fills them; credentials and subscription settings are not committed. Current trust uses a **main-branch subject**. Adding a GitHub environment changes the OIDC subject and requires a coordinated trust update; do not append `environment:` without doing that review.
6. Confirm a successful publish and deploy job, actual image digest in the step summary, public `/release.json` SHA/origin and two-browser WSS/offline behavior. Azure Run Command's ARM success is insufficient: the runner also requires the guest command's success marker, printed only after health and public release verification. If the guest check fails, inspect its private output and rollback status.

Disable new automatic deployments with `DEPLOY_ENABLED=false`. This does not stop a running deployment or the current application. Existing Azure costs and the $20 notification budget are unchanged; that budget does not stop charges. No additional paid VM, registry or monitoring resource was created for this workflow.

## Deployment transaction and rollback

`deploy-image.sh` validates the fixed image repository/digest, source label, mount, release origin and source manifest before changing the running app. It pulls/extracts first, retains old hashed assets, makes a cold backup, then switches the unit/image/frontend. Activation checks loopback/public health and the public source SHA/origin. Deployment and rollback share bounded readiness retries, including startup connection resets and temporary HTTP failures; each request has connection/response deadlines. Failed activation restores the previous service definition, image reference and frontend link. The first migration can therefore return to the original standalone Node unit. An existing release with different image contents is rejected; retries cannot overwrite an immutable release directory.

Artifact activation, image preflight and public release acceptance all call the same `verify-release.mjs` entry point and pure `lib/release.mjs` validator. It rejects development builds, abbreviated/mismatched source identities, malformed hostnames and foreign origins. The validator has separate file/CLI regression checks. Deployment and rollback share state capture/restoration helpers; cleanup is registered before acquiring inspection resources, and failed recovery preserves private recovery files for the operator.

The successful deployment retains a private previous-state archive. For an intentional code rollback:

```bash
sudo bash /usr/local/libexec/syncwrite/rollback-container.sh
```

It verifies the recovery state, backs up current data, restores the previous unit/image/frontend and checks health. A failed rollback attempts to restore the state from before that rollback. Document data is retained throughout. This is **code rollback**, not historical document restore or schema migration reversal. Follow [compatibility and restore boundaries](compatibility.md) before changes that alter persisted formats. A tar listing/checksum is not a recovery drill; periodically restore an off-host archive separately using [the recovery runbook](deployment.md).

Backups and old images/releases are retained for recovery; this workflow does not prune arbitrary Docker images, delete document data or promise automated off-host retention. Review disk space, backup age, memory and actual costs. Keep at least the current and previous deployable images in GHCR; deleting packages can prevent recovery after a local image is removed. Update base-image digests through Dependabot and review new scans. Host Docker/Node/security updates remain an operator responsibility.
