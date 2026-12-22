# Azure deployment and recovery

This is a **single-VM sandbox runbook**. Templates and local checks do not prove Azure quota, actual pricing, DNS, TLS, VM stability or recoverable backups. Those checks remain pending until executed against the chosen subscription. For first-time Azure setup, use the [Azure quickstart](azure-quickstart.md).

The custom-domain sandbox is now live at **https://crdt.ngocanh2005it.site**. The following sections retain the standalone artifact/recovery path. The prepared [GHCR/OIDC workflow](ci-cd.md) reuses Nginx, the persistent disk and frontend release paths; activation status and owner steps are documented there. Container tooling installation does not itself switch the existing service.

## Approve the deployment inputs

Record the subscription, region, resource group, administrator public IPv4, public SSH key, hostname and monthly cost limit. Confirm that the operator may create compute, disks, network interfaces, NSG and a Standard Static IPv4. Review the SKU quota/availability in that region.

The basic template proposes Ubuntu 24.04, `Standard_B2ats_v2` (2 vCPU/1 GiB RAM), a 32 GiB Standard SSD OS disk and a separate 4 GiB managed data disk. `-VmSize` and `-DataDiskSizeGiB` allow a reviewed larger configuration. The data disk uses `deleteOption: Detach` when the VM is removed; deleting the resource group can still delete the disk. Managed disks are not backups. See the [student cost plan](azure-student-budget.md) before choosing a region; subscription policy may prohibit otherwise available Azure regions.

Use the [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/) or [Retail Prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices) for a dated estimate including VM hours, **both** disks, Standard IPv4, backup storage and network egress. Student credits, tax and discounts depend on the account. Set budget alerts at suitable thresholds; [alerts notify operators](https://learn.microsoft.com/azure/cost-management-billing/costs/cost-mgt-alerts-monitor-usage-spending) and do not by themselves stop resource charges. Review costs before applying.

## Plan and provision

Install Azure CLI, run `az login`, then inspect `az account show`. Generate an SSH key with `ssh-keygen -t ed25519`; only the `.pub` file is used by provisioning. Keep private keys off the repository and chat.

From PowerShell at the repository root (replace the example values):

```powershell
./infra/azure/provision.ps1 -SubscriptionId '<subscription-id>' -Region '<region>' -SshPublicKeyPath '<path-to-key.pub>' -AdminCidr '<your-public-ip>/32'
```

The default performs subscription-scope `what-if`; it does not create resources. Inspect the plan, quota, image/SKU availability and dated cost estimate. Once the account owner approves the cost, repeat with `-Apply -EstimatedMonthlyUsd <estimate> -ApprovedMonthlyUsd <approved-limit>`. These flags record the operator's decision, not an enforced Azure spending cap. The script never deletes resources. The Bicep template is reusable; the wrapper additionally rejects a broad SSH source.

NSG exposes only TCP 80/443 publicly and TCP 22 from the approved `/32`. Do not add a rule for 1234. The new VM contains no running app until the remaining steps are completed. Inspect bootstrap with `sudo cloud-init status --wait` and `/var/log/cloud-init-output.log`.

After creation, verify and hand off the **actual** IP:

```bash
az network public-ip show --resource-group rg-syncwrite --name pip-syncwrite --query '{ip:ipAddress,allocation:publicIPAllocationMethod,sku:sku.name}' --output table
az vm list-ip-addresses --resource-group rg-syncwrite --name vm-syncwrite --output table
```

The Public IP also receives an Azure DNS label with `SubscriptionReuse` protection. Read its actual `dnsSettings.fqdn` from Azure; this can be the initial HTTPS hostname without buying a domain or creating a paid DNS zone. A custom domain remains optional until its owner creates the agreed A record pointing to the actual IP. Do not send a private IP or an example IP. Record values in [the handoff checklist](oss-roadmap.md).

## Mount the managed data disk

Connect through SSH and inspect `lsblk -f`, `findmnt` and the Azure disk LUN mapping. Identify **the new, empty LUN 0 data disk**, not the OS or temporary resource disk. Device naming can differ by VM type; follow [Azure's disk preparation guide](https://learn.microsoft.com/azure/virtual-machines/linux/attach-disk-portal). No script in this repo formats a disk automatically.

Only after verifying the device is new and empty, partition/format it using the Azure guide. Mount it at `/var/lib/syncwrite` using its filesystem UUID in `/etc/fstab`; validate with `sudo mount -a` and `findmnt /var/lib/syncwrite`. Ensure boot does not start the service on an empty OS-directory fallback. The service declares `RequiresMountsFor`; the deploy script also requires this path to be a mount point.

```bash
sudo chown syncwrite:syncwrite /var/lib/syncwrite
sudo chmod 0700 /var/lib/syncwrite
```

Reboot once and verify the mounted disk and permissions before storing any documents.

## Install the backend and release

Work from a clone of the reviewed commit as the non-root administrator. Install the unit and environment configuration:

```bash
sudo install -m 0644 infra/linux/syncwrite.service /etc/systemd/system/syncwrite.service
sudo install -m 0600 -o root -g root infra/linux/server.env.example /etc/syncwrite/server.env
sudoedit /etc/syncwrite/server.env
sudo systemctl daemon-reload
sudo systemctl enable syncwrite
```

Set `CRDT_ALLOWED_ORIGINS` to the exact `https://<actual-hostname>` and confirm the separate demo-only data directory. Leave `CRDT_ADDRESS=127.0.0.1`. The environment file contains server-side configuration and stays outside release directories.

```bash
bash infra/linux/deploy.sh <full-verified-40-character-commit-sha> <actual-hostname> <trusted-artifact-directory>
```

Build and test on CI or a development machine, not the 1 GiB VM. The server is bundled into standalone `server/dist/server.mjs`; the VM needs Node 22, but no application `node_modules`, pnpm, TypeScript compiler or test browser. The systemd unit bounds Node old-space to 384 MiB and the service cgroup to 512 MiB; this is a small sample-data pilot, not a claim of 100 concurrent users.

The workflow's `SITE_URL` is the reviewed production origin, currently `https://crdt.ngocanh2005it.site`; update it deliberately with a hostname change. Both frontend metadata and the application build ID are embedded in the artifact. For the standalone fallback path, wait for all jobs to pass, then download **runtime-build** from that exact successful run and copy it over authenticated SSH. It contains `client/dist`, `server/dist` and `LICENSE`. Keep its original directory structure. The automated container path consumes the same tested artifacts; it does not build on the VM.

The deploy script rejects an incomplete artifact, symlinks, development metadata, a mismatched commit or a mismatched hostname before activation. The manifest binds an artifact to its intended source/origin; it is not a signature, so accept artifacts only from the trusted reviewed CI run. Only the prebuilt output is copied to a root-owned release directory. A symlink switch activates it; a failing loopback health check returns to the previous release when available. Do not redeploy an existing immutable release path.

The standalone deploy script does not replace the unit, environment or Nginx configuration on every release. The automated container path ships the operational tools from the exact checked-out main commit over Azure Run Command and installs them before invoking the image deployment. This prevents a VM provisioned before SQL authentication from silently using an older deploy script that skips configuration validation and migrations. It preserves `/etc/syncwrite/server.env`, `/etc/syncwrite/deployment.env` and Nginx configuration. Review infrastructure/config changes separately. Browser/PWA checks and `pnpm test:deployment` must pass on the release commit in CI before activation. The deployment smoke test runs a copied backend bundle outside the source tree without `node_modules`, verifies two-client convergence and restart persistence, then verifies production startup and hidden metrics with the low-memory Node setting.

The container path validates the production auth environment and applies additive SQL migrations before the cold backup stops the running service. Populate the root-owned, mode `0600` `/etc/syncwrite/server.env` with the values listed in `infra/linux/server.env.example`. Local `.env` files and GitHub variables are not copied to the VM. A VM used for the earlier anonymous release therefore needs its Neon, auth, OAuth and mail settings provisioned separately before activating this release. Keep secret values out of Run Command scripts and CI logs.

An Azure Run Command API success only confirms transport. CI also requires the exact guest completion marker, rejects explicit guest/platform failures, and reports the failed deployment stage and missing configuration field names. Raw VM logs remain private. On activation failure the host restores the previous release and service while retaining persistent data. Inspect the VM's Run Command output and `journalctl -u syncwrite` for startup failures rather than repeatedly retrying an unconfigured release.

For the optional Python chatbot service, see [chatbot deployment and remaining work](chatbot-deployment.md).
The current Node image does not include that service.

## TLS and reverse proxy

Verify the real DNS A record first, including any unwanted AAAA record. If using a DNS proxy/CDN, validate origin and WebSocket support with its operator.

Bootstrap a small port-80 Nginx site for the actual hostname with `location /.well-known/acme-challenge/ { root /var/www/html; }` and all other requests returning 503. Set `server_names_hash_bucket_size 128;` once at HTTP scope for long protected Azure hostnames (the supplied final site already includes it). Run `nginx -t` before reloading. Do not enable the supplied TLS config until a certificate exists. Then obtain the certificate:

```bash
sudo certbot certonly --webroot -w /var/www/html -d <actual-hostname>
```

Render `SYNCWRITE_HOST` in `infra/nginx/syncwrite.conf` and `security-headers.conf` using the verified hostname. Install the rendered site in `/etc/nginx/sites-available/syncwrite`, link it into `sites-enabled`, install the security snippet as `/etc/nginx/snippets/syncwrite-security.conf`, and install `log-format.conf` as `/etc/nginx/conf.d/syncwrite-log-format.conf`. Disable Ubuntu's default site. Do not copy the template's placeholder hostname into a live configuration.

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot renew --dry-run
```

Enable/verify the Certbot renewal timer. Add a successful-renewal deploy hook that runs `nginx -t` followed by `systemctl reload nginx`, then exercise it. Certificate creation is not evidence that renewals work.

The config redirects HTTP to HTTPS, proxies `/api` and `/collaboration`, disables public metrics and sends CSP, no-referrer and noindex headers where appropriate. API limits are 5 requests/s with a 20-request burst per IP; WebSocket upgrades are 2/s with a 10-request burst and at most 20 simultaneous sockets per IP. The app additionally limits raw connections globally (200), active documents (100), demo room reservations (100), messages (6,000/minute per logical socket) and demo HTTP requests (600/minute shared behind this proxy). Review these defaults against the actual classroom/demo workload.

`sw.js` and app navigation revalidate. Hashed assets are copied into `/srv/syncwrite/assets` and retained across releases. Font responses include CORS headers for preview frames. Keep stale assets while old tabs may still request them; monitor disk usage and define an operational retention window. Never cache API responses or route them into the PWA fallback.

## Acceptance checks before announcement

- Confirm the IP is Standard/Static, attached to the correct VM, and handed to the domain owner.
- Confirm DNS, certificate hostname/expiry, HTTP redirect, renewal dry-run and WSS on port 443.
- From outside the VM, confirm port 1234 is inaccessible; on the VM verify `ss -ltnp` shows a loopback backend.
- Verify `/healthz`, homepage metadata/canonical, sitemap, document URL `noindex`, CSP and hidden `/api/metrics`.
- Use two browser profiles: concurrent edits, disconnect one, edit both, reconnect and inspect actual content/format convergence.
- Test offline reload, PWA update without draft loss, snapshot preview/comparison, metadata conflicts and stale restore rejection.
- Restart backend and VM; confirm state, history and restore boundaries survive.
- Verify a cold backup **and restoration into a separate directory**; document the last successful off-host recovery test.
- Check disk/memory alerts, a private security-reporting channel and the sandbox data notice. Keep an IP allowlist/access gateway until abuse controls and residual risks are reviewed.
- Record actual domain, endpoint, SHA, cost estimate, operator and results. Only then advertise a demo URL in GitHub About/README.

## Backup and restore drill

`sudo bash infra/linux/backup.sh /absolute/protected-backup-directory` stops the service for a consistent cold archive of **all** state, contracts and history, verifies the tar, writes a SHA-256 sidecar and restarts the service even if archiving fails. Expect a brief maintenance interruption. Copy the archive and checksum to an approved off-host destination with restrictive permissions/encryption and a retention policy; do not serve them from Nginx.

For a drill, verify the checksum, extract into a new empty directory, and start the same application build against that directory on a different loopback port. Confirm known sample content, snapshots, metadata, preview and restore generation. Stop the drill instance before cleanup. Never point two server processes at the same data directory.

For live recovery, announce maintenance and stop the service first. Preserve the current data directory, restore a **previously verified** archive to a separate directory, check ownership and application/protocol compatibility, then deliberately switch the data directory and restart. Confirm two-client convergence and history before reopening traffic. A successful `tar -t` alone is not a successful recovery test.

## Rollback

Record the previous release path before deploying. For a code-only rollback, stop/restart around an atomic `current` symlink switch to a known compatible release, retain both releases' hashed assets and run the full smoke test again. Rebuild metadata for a new host instead of reusing an artifact with a stale canonical/origin.

Code rollback does **not** reverse persisted edits or restore generations. Do not downgrade a protocol/schema without the compatibility migration in [compatibility.md](compatibility.md). A data rollback needs the maintenance/backup process above and a plan for clients holding newer offline drafts; quarantine those drafts rather than blindly remerging them.

No resource deletion, Git-history rewriting, automatic data cleanup or automatic merge is included. The [GHCR/OIDC workflow](ci-cd.md) can deploy only reviewed main commits after required checks and explicit activation. It uses a VM-scoped identity with a main-branch OIDC subject. Adding an environment name alone does not configure approval rules and also changes that subject; coordinate branch/environment protection and federation deliberately.
