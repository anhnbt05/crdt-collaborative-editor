targetScope = 'subscription'

@description('Azure region chosen after quota and price review.')
param location string
param resourceGroupName string = 'rg-syncwrite'
param vmName string = 'vm-syncwrite'
param vmSize string = 'Standard_B2s'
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
    vmSize: vmSize
    adminUsername: adminUsername
    sshPublicKey: sshPublicKey
    adminCidr: adminCidr
  }
}

output publicIp string = infrastructure.outputs.publicIp
output publicIpName string = infrastructure.outputs.publicIpName
output virtualMachine string = vmName
output resourceGroup string = group.name
