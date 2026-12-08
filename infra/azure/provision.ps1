[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$SubscriptionId,
    [Parameter(Mandatory)][string]$Region,
    [Parameter(Mandatory)][string]$SshPublicKeyPath,
    [Parameter(Mandatory)][string]$AdminCidr,
    [string]$ResourceGroup = 'rg-syncwrite',
    [string]$VmSize = 'Standard_B2ats_v2',
    [string]$PublicDnsLabel,
    [ValidateRange(4, 32767)][int]$DataDiskSizeGiB = 4,
    [decimal]$EstimatedMonthlyUsd,
    [decimal]$ApprovedMonthlyUsd,
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'azure-cli.ps1')
$azureCli = Get-SyncWriteAzureCli
if ($AdminCidr -notmatch '^(\d{1,3}\.){3}\d{1,3}/32$') { throw 'AdminCidr must be your public IPv4 followed by /32.' }
$parsedIp = $null
if (-not [System.Net.IPAddress]::TryParse($AdminCidr.Split('/')[0], [ref]$parsedIp)) { throw 'Invalid administrator IP.' }
$publicKey = (Get-Content -LiteralPath $SshPublicKeyPath -Raw).Trim()
if ($publicKey -notmatch '^ssh-(ed25519|rsa) [A-Za-z0-9+/=]+(?: .*)?$') { throw 'Supply an OpenSSH public key (.pub), never a private key.' }
if ($Apply -and ($EstimatedMonthlyUsd -le 0 -or $ApprovedMonthlyUsd -le 0 -or $EstimatedMonthlyUsd -gt $ApprovedMonthlyUsd)) {
    throw 'Apply requires a reviewed, positive EstimatedMonthlyUsd no larger than ApprovedMonthlyUsd. Include VM, both disks, IP and network costs.'
}
& $azureCli account set --subscription $SubscriptionId
if ($LASTEXITCODE -ne 0) { throw 'Cannot select subscription.' }
$operation = if ($Apply) { 'create' } else { 'what-if' }
$deploymentParameters = @("location=$Region", "resourceGroupName=$ResourceGroup", "vmSize=$VmSize", "dataDiskSizeGiB=$DataDiskSizeGiB", "sshPublicKey=$publicKey", "adminCidr=$AdminCidr")
if ($PublicDnsLabel) {
    if ($PublicDnsLabel -notmatch '^[a-z][a-z0-9-]{1,61}[a-z0-9]$') { throw 'PublicDnsLabel must be a lowercase DNS label (3-63 characters).' }
    $deploymentParameters += "publicDnsLabel=$PublicDnsLabel"
}
& $azureCli deployment sub $operation --name syncwrite-demo --location $Region --template-file (Join-Path $PSScriptRoot 'main.bicep') --parameters @deploymentParameters
if ($LASTEXITCODE -ne 0) { throw "Azure deployment $operation failed." }
if ($Apply) {
    & $azureCli network public-ip show --resource-group $ResourceGroup --name pip-syncwrite --query '{ip:ipAddress,allocation:publicIPAllocationMethod,sku:sku.name,hostname:dnsSettings.fqdn}' --output table
    if ($LASTEXITCODE -ne 0) { throw 'Deployment completed, but public IP verification failed.' }
    Write-Host 'Send the actual Static Public IPv4 above to the domain owner; record the hostname before configuring TLS.'
}
