[CmdletBinding()]
param(
    [Parameter(Mandatory)][guid]$SubscriptionId,
    [Parameter(Mandatory)][string]$ContactEmail,
    [string]$ResourceGroup = 'rg-syncwrite',
    [ValidateRange(1, 100000)][decimal]$MonthlyAmount = 15,
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'azure-cli.ps1')
$azureCli = Get-SyncWriteAzureCli
if ([System.Net.Mail.MailAddress]::new($ContactEmail).Address -ne $ContactEmail) { throw 'Supply one plain notification email address.' }
$scope = "https://management.azure.com/subscriptions/$SubscriptionId/providers/Microsoft.Consumption/budgets"
$budgets = & $azureCli rest --method get --url "${scope}?api-version=2024-08-01" --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect existing budgets; refusing to replace an unknown configuration.' }
$existing = $budgets.value | Where-Object name -EQ 'syncwrite-monthly'
if ($existing -and ($existing.properties.filter.dimensions.name -ne 'ResourceGroupName' -or
    @($existing.properties.filter.dimensions.values).Count -ne 1 -or
    $existing.properties.filter.dimensions.values[0] -ne $ResourceGroup)) { throw 'Refusing to replace a budget for a different scope.' }
$start = [DateTime]::UtcNow.Date.AddDays(1 - [DateTime]::UtcNow.Day)
$period = if ($existing) { $existing.properties.timePeriod } else {
    @{startDate=$start.ToString('yyyy-MM-ddTHH:mm:ssZ');endDate=$start.AddYears(1).ToString('yyyy-MM-ddTHH:mm:ssZ')}
}
$notifications = @{}
foreach ($threshold in @(50, 80, 100)) {
    $notifications["Actual$threshold"] = @{
        enabled=$true;operator='GreaterThan';threshold=$threshold;thresholdType='Actual'
        contactEmails=@($ContactEmail);contactRoles=@();contactGroups=@();locale='en-us'
    }
}
$body = @{properties=@{
    category='Cost';amount=$MonthlyAmount;timeGrain='Monthly';timePeriod=$period
    filter=@{dimensions=@{name='ResourceGroupName';operator='In';values=@($ResourceGroup)}}
    notifications=$notifications
}}
if ($existing) { $body.eTag = $existing.eTag }
if (-not $Apply) {
    [PSCustomObject]@{mode='Preview only';resourceGroup=$ResourceGroup;monthlyAmount=$MonthlyAmount;thresholds='50%, 80%, 100%';notificationEmail='Configured privately';stopsResources=$false}
    return
}
$bodyFile = [IO.Path]::GetTempFileName()
try {
    $body | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $bodyFile -Encoding utf8
    & $azureCli rest --method put --url "$scope/syncwrite-monthly?api-version=2024-08-01" --body "@$bodyFile" --output none
    if ($LASTEXITCODE -ne 0) { throw 'Budget update failed; do not claim alerts are active.' }
    & $azureCli rest --method get --url "$scope/syncwrite-monthly?api-version=2024-08-01" --query '{name:name,amount:properties.amount,scope:properties.filter.dimensions.values}' --output json
    if ($LASTEXITCODE -ne 0) { throw 'Budget update returned, but read-back verification failed.' }
} finally { Remove-Item -LiteralPath $bodyFile -Force }
