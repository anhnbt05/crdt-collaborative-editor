# Getting started with SyncWrite on Azure

SyncWrite is deployed in **East Asia** with an estimated base cost of **USD 15.91/month** and approved budget alerts at **USD 20/month**. Its static IP is **52.229.154.6**. The [sample-data demo](https://crdt.ngocanh2005it.site/) has a custom domain. The Azure hostname remains available for old drafts. See the [Azure acceptance record](reports/2026-12-08-azure.md) and [GHCR CI/CD runbook](ci-cd.md). The steps below describe redeployment. Viewing the existing demo does not require creating resources again.

## 1. Find the subscription and set a budget

1. Open [Azure Portal](https://portal.azure.com) and sign in to your account.
2. Search for **Subscriptions**. If you have several, select the subscription you want to use for the project.
3. Record the **Subscription name**, **Subscription ID**, plan type (Students, Free or Pay-as-you-go) and status. A Subscription ID is an identifier. Keep passwords and access tokens private.
4. If you do not have a subscription, check [Azure for Students](https://azure.microsoft.com/free/students/) if you have a student email address, or review current Azure plans. Eligibility and credit depend on your account. Verify the price before assuming a VM is free.
5. Choose a maximum monthly budget in VND or USD. Give the deployment operator the subscription name, plan type and budget. You can keep the Subscription ID in local configuration instead of a public chat.

To keep costs within the available USD 100 credit, the current basic configuration uses Ubuntu 24.04, `Standard_B2ats_v2` (2 vCPU and 1 GiB RAM), a 32 GiB OS disk, a 4 GiB data disk and one Static Public IPv4 address. Builds and tests run locally or in CI. The VM runs built artifacts only. See the [Students estimate and region and quota checks](azure-student-budget.md). The USD 100 total credit does not authorize spending the full amount or define a monthly budget.

In **Cost Management → Budgets**, create a monthly budget and email alerts, for example at 50%, 80% and 100%. Budget alerts send notifications and **do not stop spending automatically**. Include the VM, both disks, Public IP, backup and traffic in the estimate. Stopping the VM may leave costs for retained disks and IP addresses.

## 2. Sign in to the tools

On Windows, install Azure CLI using [Microsoft's instructions](https://learn.microsoft.com/cli/azure/install-azure-cli-windows). Reopen PowerShell and run the following commands.

```powershell
az login
az account show --output table
```

Complete sign-in in the browser. Keep tokens out of chat. If you prefer to avoid a local installation, open Azure Cloud Shell in the Portal and use PowerShell. Review storage options and costs before enabling Cloud Shell storage.

Create an SSH key if you do not have one.

```powershell
ssh-keygen -t ed25519
```

Set a passphrase and keep the private key on your device. Only the file ending in `.pub` belongs in the deployment plan.

## 3. Provide the required information

You can send this form with unknown fields left blank.

```text
Subscription name / plan type:
Completed az login: yes / no
Maximum monthly budget:
Preferred region (or leave for investigation):
Local path to SSH public key .pub:
Planned hostname / domain owner:
```

The management address used to restrict SSH must be **your current public IPv4 address plus /32**. A Wi-Fi address such as `192.168.x.x` cannot serve this purpose. Your public IP may change when you switch networks. Update the SSH rule only for an approved IP. Keep SSH restricted while troubleshooting connection problems.

The deployment operator checks quota and estimated costs, runs `what-if` through [provision.ps1](../infra/azure/provision.ps1), and presents the exact configuration and price for approval **before** creating billable resources. The script's default mode plans only. The technical deployment procedure is in [deployment.md](deployment.md).

## 4. After the VM receives an IP

The operator retrieves the actual IP, verifies `Standard` and `Static`, and sends the following message to you or the domain owner.

```text
The SyncWrite Azure VM is ready.
Static Public IPv4: <VERIFIED_ACTUAL_IP>
Create a DNS A record for the agreed hostname pointing to this IP.
Then send back the hostname so HTTPS and WSS can be configured.
```

Change only the DNS record for SyncWrite. Use the verified IP and leave other services' DNS records intact. After DNS resolves correctly, the operator configures the certificate, Nginx and WSS. Verify persistence across restart, backup and recovery, and two-client collaboration before publishing the URL.

For the current deployment, create an **A record for the SyncWrite subdomain pointing to `52.229.154.6`**, then return the full hostname. An Azure DNS zone purchase is unnecessary. Each hostname is a separate origin. IndexedDB and PWA drafts at the Azure URL do not move automatically to a custom domain. Keep the old URL during the transition and export important drafts as Markdown.

When the demo does not need to run continuously, open **Azure Portal → Virtual machines → vm-syncwrite → Stop** and wait for **Stopped (deallocated)**. The demo becomes unavailable. Retained disks and the Static IP can still incur charges. Choose **Start** to run it again. Keep the resource group and disks until a recovery plan is ready. Review costs in **Cost Management → Cost analysis**, filtered to `rg-syncwrite`. The USD 20 monthly alert does not stop the VM automatically.

## 5. Repository owner actions

The account `wangming1389` currently has **Write** permission, which allows code and PR preparation. GitHub rejected its attempts to update About and enable private vulnerability reporting. The owner `anhnbt05` needs to complete these actions.

- Open the repository's **About** settings and set the description and topics from the [roadmap](oss-roadmap.md). Add the website after the demo is verified.
- In **Settings → Code security** (the section name may vary), enable **Private vulnerability reporting**. Check that **Security → Advisories** provides a private reporting option.
- After the first successful CI run, configure a ruleset or branch protection that requires the CI jobs, review before merging and least-privilege access. Enable automatic deployment only after the environment is protected.

Local implementation does not require sharing more tokens or granting account-wide elevated permissions. Authentication for private documents is tracked in [issue #12](https://github.com/anhnbt05/crdt-collaborative-editor/issues/12). The sample-data sandbox does not meet that issue's acceptance criteria.
