function Get-SyncWriteAzureCli {
    $command = Get-Command az -CommandType Application -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    if ($env:LOCALAPPDATA) {
        $portableCli = Join-Path $env:LOCALAPPDATA 'Programs\SyncWriteTools\AzureCLI\bin\az.cmd'
        if (Test-Path -LiteralPath $portableCli) { return $portableCli }
    }
    throw 'Install Azure CLI and run az login, or use Azure Cloud Shell PowerShell.'
}
