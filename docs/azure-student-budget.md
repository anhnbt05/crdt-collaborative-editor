# Azure for Students: small demo cost plan

Checked on **2026-12-08**. The user reports a **$100 total Students credit balance** and prefers basic infrastructure for a small audience. This is not approval to spend the balance or a $100/month budget. No VM, disk, Public IP or SyncWrite resource group has been created.

## Subscription checks

- Azure login works and the subscription is Enabled, with spending limit **On**. The subscription ID and SSH settings stay in ignored `deployment.local.json`, not this document.
- The actual allowed-location policy lists `eastasia`, `centralindia`, `koreacentral`, `indonesiacentral`, and `japaneast`. **Southeast Asia is prohibited for new resources** despite an existing resource group there; do not disable the policy.
- `Standard_B2ats_v2` is listed without restrictions in Central India. Regional total vCPU quota is 6 with 0 used; Basv2-family quota is 10 with 0 used. The plan uses 2 vCPUs. Quota and SKU listing are not a capacity reservation.
- Compute and Network resource-provider registration was requested to enable the deployment APIs. Existing application resources remain untouched. No Defender paid plan, NAT Gateway, load balancer, database service or paid DNS zone is included.
- A subscription-level **what-if succeeded**, proposing only the new `rg-syncwrite`, one VM, NIC, NSG, VNet and Static Public IPv4 (with VM-managed OS/data disks). The resource group still does not exist. This is a preview, not an applied deployment.

## Proposed basic configuration

Use **Central India** to minimize the checked retail baseline: one Ubuntu 24.04 VM, `Standard_B2ats_v2` (AMD x64, 2 vCPU/1 GiB RAM), 32 GiB Standard SSD OS disk, 4 GiB Standard SSD persistent data disk, and one Standard Static IPv4. Start with a few test collaborators and measure actual memory/latency before widening the audience. Total registered users does not imply the same number of concurrent editors.

Build/test happens on local/CI. The backend is a standalone Node bundle; the service uses a 384 MiB old-space limit and 512 MiB cgroup limit. Deployment verifies the artifact's source SHA and hostname rather than compiling or running the test suite on the small VM. Use the Public IP's built-in Azure hostname first if a custom domain is unavailable; obtain its actual FQDN after provisioning and configure HTTPS/WSS for it. A later custom domain needs a rebuilt matching artifact.

## Retail estimate, before any free allowance

Prices were read from Microsoft's [Retail Prices API](https://learn.microsoft.com/rest/api/cost-management/retail-prices/azure-retail-prices), USD consumption rates. Arithmetic assumes **730 VM/IP hours per month** and ordinary, single-attached LRS disks. See the [captured meter records](reports/2026-12-08-student-prices.json).

| Item | Rate | Approximate monthly base |
| --- | --- | --- |
| Central India B2ats v2 Linux VM | $0.00615/hour | $4.4895 |
| E4 LRS Standard SSD OS disk, 32 GiB | $2.64/month | $2.64 |
| E1 LRS Standard SSD data disk, 4 GiB | $0.33/month | $0.33 |
| Standard IPv4 Static Public IP | $0.005/hour | $3.65 |
| **Base total without VM free benefit** | | **$11.1095/month** |
| **Base total if VM hours are eligible/free** | | **$6.62/month** |

For comparison, the same non-discounted configuration is approximately $14.16/month in Indonesia Central and $15.91/month in East Asia. Southeast Asia's lower VM price is irrelevant because this subscription policy prohibits it.

These totals exclude variable disk transactions, outbound traffic beyond available allowances, backup storage, tax and any unrelated subscription usage. Disk-mount meters refer to shared-disk scenarios; this template uses ordinary single attachment. Retain the raw meter records and review Azure's actual billing after activation. The estimate is not a guaranteed bill or hard cap.

Microsoft currently advertises [750 monthly VM hours for qualifying Students accounts](https://azure.microsoft.com/free/students/) during the applicable free-service period. The specific subscription's remaining eligibility/expiry has **not** been verified; approval must use the paid baseline rather than assume free compute. Credit expiry and the spending limit apply to the subscription, not a monthly SyncWrite cap.

Proposed monitoring budget: **$15/month**, with alerts at 50/80/100% and the first billing review after deployment. The user selected the current Azure account email for notifications; its actual value stays local. `infra/azure/budget.ps1` previews by default and only applies with `-Apply`; it filters the subscription budget to `rg-syncwrite`, retains an existing period and uses its eTag on updates. The Consumption budget list API is accessible and currently returns no budgets. Alert creation/read-back remains pending approval. A budget alert does not stop resources. Do not infer spending approval from the $100 balance. When the demo is no longer needed, deallocate compute deliberately and plan retained disk/IP/backup costs; do not delete persistent data to save money without a recovery plan.

## Approval boundary

The reviewed plan uses a separate resource group and a dedicated local SSH key, with SSH limited to the administrator's public `/32`. Paid creation still requires the user's confirmation of this configuration and estimate. Preserve existing storage and other projects. Then retrieve the **actual** Static IPv4/FQDN, configure TLS/WSS and run the deployment acceptance/security checks before announcing the demo.
