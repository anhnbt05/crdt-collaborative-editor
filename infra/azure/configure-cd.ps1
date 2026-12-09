[CmdletBinding()]
param(
    [Parameter(Mandatory)][guid]$SubscriptionId,
    [string]$ResourceGroup = 'rg-syncwrite',
    [string]$VmName = 'vm-syncwrite',
    [string]$Repository = 'anhnbt05/crdt-collaborative-editor',
    [string]$GithubCli = 'gh',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'azure-cli.ps1')
$azureCli = Get-SyncWriteAzureCli
if ($Repository -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw 'Supply owner/repository.' }
foreach ($name in @($ResourceGroup, $VmName)) {
    if ($name -notmatch '^[A-Za-z0-9_-]+$') { throw 'Invalid Azure resource name.' }
}
$oidc = & $GithubCli api "repos/$Repository/actions/oidc/customization/sub" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect GitHub OIDC settings.' }
if (-not $oidc.use_default) { throw 'Custom GitHub OIDC subjects require an explicit trust review; refusing to guess a subject.' }
$prefix = if ($oidc.use_immutable_subject) {
    if (-not $oidc.sub_claim_prefix) { throw 'GitHub did not return the immutable subject prefix.' }
    $oidc.sub_claim_prefix
} else { "repo:$Repository" }
$subject = "${prefix}:ref:refs/heads/main"
$identityName = 'id-syncwrite-github'
$vmScope = "/subscriptions/$SubscriptionId/resourceGroups/$ResourceGroup/providers/Microsoft.Compute/virtualMachines/$VmName"
$groupScope = "/subscriptions/$SubscriptionId/resourceGroups/$ResourceGroup"
$roleName = "SyncWrite deploy ($ResourceGroup/$VmName)"
$actions = @('Microsoft.Compute/virtualMachines/read', 'Microsoft.Compute/virtualMachines/runCommand/action')
if (-not $Apply) {
    [PSCustomObject]@{mode='Preview only';identity=$identityName;subject=$subject;role=$roleName;assignmentScope=$vmScope;actions=$actions;enablesDeployment=$false}
    return
}
& $azureCli account set --subscription $SubscriptionId
if ($LASTEXITCODE -ne 0) { throw 'Cannot select the approved subscription.' }
& $azureCli vm show --resource-group $ResourceGroup --name $VmName --output none
if ($LASTEXITCODE -ne 0) { throw 'Target VM does not exist.' }
& $azureCli provider register --namespace Microsoft.ManagedIdentity --wait --output none
if ($LASTEXITCODE -ne 0) { throw 'Managed Identity provider registration failed.' }
$identity = & $azureCli identity create --resource-group $ResourceGroup --name $identityName --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Managed identity creation failed.' }
& $azureCli identity federated-credential create --resource-group $ResourceGroup --identity-name $identityName `
    --name github-main --issuer https://token.actions.githubusercontent.com --subject $subject `
    --audiences api://AzureADTokenExchange --output none
if ($LASTEXITCODE -ne 0) { throw 'GitHub main-branch trust creation failed.' }

$roles = @(& $azureCli role definition list --name $roleName --output json | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect existing role definitions.' }
$role = $roles | Select-Object -First 1
if ($role) {
    $permission = @($role.permissions)[0]
    if (@($role.assignableScopes).Count -ne 1 -or $role.assignableScopes[0] -ne $groupScope -or
        @($role.permissions).Count -ne 1 -or @($permission.dataActions).Count -ne 0 -or
        @(Compare-Object $actions @($permission.actions)).Count -ne 0) {
        throw 'An existing role with this name has unexpected permissions; refusing to reuse or overwrite it.'
    }
} else {
    $roleFile = [IO.Path]::GetTempFileName()
    try {
        @{Name=$roleName;IsCustom=$true;Description='Run deployment commands only on the assigned SyncWrite VM.';
          Actions=$actions;NotActions=@();DataActions=@();NotDataActions=@();AssignableScopes=@($groupScope)} |
            ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $roleFile -Encoding utf8
        $role = & $azureCli role definition create --role-definition "@$roleFile" --output json | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw 'Custom deployment role creation failed.' }
    } finally { Remove-Item -LiteralPath $roleFile -Force }
}
& $azureCli role assignment create --assignee-object-id $identity.principalId --assignee-principal-type ServicePrincipal `
    --role $role.name --scope $vmScope --output none
if ($LASTEXITCODE -ne 0) { throw 'VM-scoped role assignment failed.' }
$account = & $azureCli account show --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Cannot read tenant settings.' }
$settings = @{
    AZURE_CLIENT_ID=$identity.clientId;AZURE_TENANT_ID=$account.tenantId;AZURE_SUBSCRIPTION_ID="$SubscriptionId"
    AZURE_RESOURCE_GROUP=$ResourceGroup;AZURE_VM_NAME=$VmName
}
foreach ($setting in $settings.GetEnumerator()) {
    & $GithubCli variable set $setting.Key --repo $Repository --body $setting.Value
    if ($LASTEXITCODE -ne 0) { throw "Cannot set repository variable $($setting.Key)." }
}
$variables = & $GithubCli api "repos/$Repository/actions/variables" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect the deployment activation switch.' }
if (-not ($variables.variables | Where-Object name -EQ 'DEPLOY_ENABLED')) {
    & $GithubCli variable set DEPLOY_ENABLED --repo $Repository --body false
    if ($LASTEXITCODE -ne 0) { throw 'Cannot initialize the disabled deployment switch.' }
}
[PSCustomObject]@{status='OIDC trust and VM-scoped permissions configured';subject=$subject;deploymentAutomaticallyEnabled=$false;registryCredentialStored=$false}
