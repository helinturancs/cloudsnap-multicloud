param(
  [Parameter(Mandatory=$true)] [string]$GitHubOwner,
  [Parameter(Mandatory=$true)] [string]$GitHubRepo,
  [Parameter(Mandatory=$true)] [string]$StorageAccountName,
  [string]$ResourceGroup = "cloudsnap-tfstate-rg",
  [string]$Location = "westeurope"
)

$ErrorActionPreference = "Stop"

$subId = az account show --query id -o tsv
$tenantId = az account show --query tenantId -o tsv

Write-Host "1. Creating Azure Resource Group and Storage Account for Terraform remote state..."
az group create --name $ResourceGroup --location $Location | Out-Null
az storage account create `
  --name $StorageAccountName `
  --resource-group $ResourceGroup `
  --location $Location `
  --sku Standard_LRS `
  --min-tls-version TLS1_2 `
  --allow-blob-public-access false | Out-Null

az storage container create `
  --name tfstate `
  --account-name $StorageAccountName `
  --auth-mode login | Out-Null

Write-Host "2. Creating Azure AD Application & Service Principal for GitHub OIDC..."
$appId = az ad app create --display-name "cloudsnap-github-oidc" --query appId -o tsv
az ad sp create --id $appId | Out-Null

$spObjectId = az ad sp show --id $appId --query id -o tsv
az role assignment create `
  --assignee-object-id $spObjectId `
  --assignee-principal-type ServicePrincipal `
  --role Owner `
  --scope "/subscriptions/$subId" | Out-Null

$appObjectId = az ad app show --id $appId --query id -o tsv

foreach ($branch in @("main", "pull_request")) {
  $subject = if ($branch -eq "pull_request") {
    "repo:${GitHubOwner}/${GitHubRepo}:pull_request"
  } else {
    "repo:${GitHubOwner}/${GitHubRepo}:ref:refs/heads/main"
  }

  $credJson = @{
    name      = "github-$branch"
    issuer    = "https://token.actions.githubusercontent.com"
    subject   = $subject
    audiences = @("api://AzureADTokenExchange")
  } | ConvertTo-Json -Compress

  az ad app federated-credential create --id $appObjectId --parameters $credJson | Out-Null
}

Write-Host ""
Write-Host "Bootstrap complete! Add these GitHub Repository Variables:"
Write-Host "  AZURE_SUBSCRIPTION_ID = $subId"
Write-Host "  AZURE_TENANT_ID       = $tenantId"
Write-Host "  AZURE_CLIENT_ID       = $appId"
Write-Host "  AZURE_TFSTATE_RG      = $ResourceGroup"
Write-Host "  AZURE_TFSTATE_SA      = $StorageAccountName"
