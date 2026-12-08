targetScope = 'subscription'

@description('Azure region chosen after quota and price review.')
param location string
param resourceGroupName string = 'rg-syncwrite'
param vmName string = 'vm-syncwrite'
@description('Built-in Azure hostname, avoiding a paid DNS zone while waiting for a custom domain.')
param publicDnsLabel string = 'syncwrite-${uniqueString(subscription().subscriptionId, resourceGroupName)}'
param vmSize string = 'Standard_B2ats_v2'
@description('Persistent data disk size. Use 4 GiB for a small sample-data demo; review retention and backup needs.')
@minValue(4)
param dataDiskSizeGiB int = 4
param adminUsername string = 'azureuser'
@description('SSH public key only. Never supply a private key.')
param sshPublicKey string
@description('Approved administrator public IPv4 with /32 prefix; never 0.0.0.0/0.')
param adminCidr string

resource group 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
  tags: { application: 'SyncWrite', environment: 'demo' }
}

module infrastructure './vm.bicep' = {
  scope: group
  name: 'syncwrite-vm'
  params: {
    location: location
    vmName: vmName
    publicDnsLabel: publicDnsLabel
    vmSize: vmSize
    dataDiskSizeGiB: dataDiskSizeGiB
    adminUsername: adminUsername
    sshPublicKey: sshPublicKey
    adminCidr: adminCidr
  }
}

output publicIp string = infrastructure.outputs.publicIp
output publicIpName string = infrastructure.outputs.publicIpName
output publicHostname string = infrastructure.outputs.publicHostname
output virtualMachine string = vmName
output resourceGroup string = group.name
