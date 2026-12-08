# Azure for Students: small demo cost plan

Checked on **2026-12-08**. The user reports a **$100 total Students credit balance** and prefers basic infrastructure for a small audience. The user explicitly approved **East Asia with a $20/month monitoring budget** after reviewing the $15.913/month baseline. Infrastructure has been created in the separate `rg-syncwrite`; this is not approval to spend the whole credit balance.

## Subscription checks

- Azure login works and the subscription is Enabled, with spending limit **On**. The subscription ID and SSH settings stay in ignored `deployment.local.json`, not this document.
- The actual allowed-location policy lists `eastasia`, `centralindia`, `koreacentral`, `indonesiacentral`, and `japaneast`. **Southeast Asia is prohibited for new resources** despite an existing resource group there; do not disable the policy.
- Before deployment, `Standard_B2ats_v2` was listed without restrictions in East Asia. Regional total vCPU quota was 6 with 0 used; Basv2-family quota was 10 with 0 used. The deployed VM uses 2 vCPUs.
- Compute and Network resource-provider registration was requested to enable the deployment APIs. Existing application resources remain untouched. No Defender paid plan, NAT Gateway, load balancer, database service or paid DNS zone is included.
- A subscription-level **what-if succeeded** before the approved deployment. `rg-syncwrite` now contains one VM, NIC, NSG, VNet, Standard Static IPv4 and two managed disks. Existing `rg-vixray` resources were left untouched. Azure also created its regional Network Watcher; no paid flow logging was configured.

## Proposed basic configuration

The approved deployment uses **East Asia (Hong Kong)** to prioritize proximity to users in Vietnam: one Ubuntu 24.04 VM, `Standard_B2ats_v2` (AMD x64, 2 vCPU/1 GiB RAM), 32 GiB Standard SSD OS disk, 4 GiB Standard SSD persistent data disk, and one Standard Static IPv4. Geographic proximity is a selection rationale, not a measured latency comparison against India. Start with a few test collaborators and measure actual memory/latency before widening the audience. Total registered users does not imply the same number of concurrent editors.

Build/test happens on local/CI. The backend is a standalone Node bundle; the service uses a 384 MiB old-space limit and 512 MiB cgroup limit. Deployment verifies the artifact's source SHA and hostname rather than compiling or running the test suite on the small VM. Use the Public IP's built-in Azure hostname first if a custom domain is unavailable; obtain its actual FQDN after provisioning and configure HTTPS/WSS for it. A later custom domain needs a rebuilt matching artifact.

## Retail estimate, before any free allowance

Prices were read from Microsoft's [Retail Prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices), USD consumption rates. Arithmetic assumes **730 VM/IP hours per month** and ordinary, single-attached LRS disks. See the [captured meter records](reports/2026-12-08-student-prices.json).

| Item | Rate | Approximate monthly base |
| --- | --- | --- |
| East Asia B2ats v2 Linux VM | $0.0131/hour | $9.563 |
| E4 LRS Standard SSD OS disk, 32 GiB | $2.40/month | $2.40 |
| E1 LRS Standard SSD data disk, 4 GiB | $0.30/month | $0.30 |
| Standard IPv4 Static Public IP | $0.005/hour | $3.65 |
| **Base total without VM free benefit** | | **$15.913/month** |
| **Base total if VM hours are eligible/free** | | **$6.35/month** |

For comparison, the same non-discounted configuration is approximately $11.11/month in Central India and $14.16/month in Indonesia Central. The user chose East Asia after considering latency. Southeast Asia is unavailable under the current subscription policy.

These totals exclude variable disk transactions, outbound traffic beyond available allowances, backup storage, tax and any unrelated subscription usage. Disk-mount meters refer to shared-disk scenarios; this template uses ordinary single attachment. Retain the raw meter records and review Azure's actual billing after activation. The estimate is not a guaranteed bill or hard cap.

Microsoft currently advertises [750 monthly VM hours for qualifying Students accounts](https://azure.microsoft.com/free/students/) during the applicable free-service period. The specific subscription's remaining eligibility/expiry has **not** been verified; approval must use the paid baseline rather than assume free compute. Credit expiry and the spending limit apply to the subscription, not a monthly SyncWrite cap.

Monitoring budget **`syncwrite-monthly`: $20/month** was created and read back successfully, filtered to `rg-syncwrite`, with actual-spend alerts at 50/80/100%. All three notifications match the selected current Azure account email; its actual value stays local. `infra/azure/budget.ps1` previews by default and only applies with `-Apply`; it retains an existing period and uses its eTag on updates. Azure billing/notification delivery can lag; creating an alert is not proof that an email has already been delivered. **A budget alert does not stop resources.** Review actual billed usage after activation; free VM eligibility has not been verified. When the demo is no longer needed, deallocate compute deliberately and plan retained disk/IP/backup costs; do not delete persistent data to save money without a recovery plan.

## Approval boundary

The user approved East Asia and $20/month budget alerts in this session before paid creation. The deployment uses a separate resource group and dedicated local SSH keys, with SSH limited to approved public `/32` addresses. The actual Standard Static IPv4 is **52.229.154.6**. Its working Azure hostname is **syncwrite-demo-nxxg3kyzsvzv2.eastasia.cloudapp.azure.com**; retain `publicDnsLabel=syncwrite-demo-nxxg3kyzsvzv2` in future provisioning inputs. The initial scope-generated hostname did not resolve; updating only the DNS label repaired resolution while preserving the IP. The teammate subsequently configured **crdt.ngocanh2005it.site**, and real WSS/offline browser checks passed there. The prepared [GHCR/OIDC workflow](ci-cd.md) reuses this VM; its managed identity has no separate compute allocation. See the deployment acceptance records before making production/security claims.
