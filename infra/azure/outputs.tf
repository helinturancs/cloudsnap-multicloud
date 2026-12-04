output "resource_group_name" {
  value       = azurerm_resource_group.main.name
  description = "Azure Resource Group name"
}

output "static_web_app_name" {
  value       = azurerm_static_web_app.frontend.name
  description = "Azure Static Web App resource name"
}

output "static_web_app_url" {
  value       = "https://${azurerm_static_web_app.frontend.default_host_name}"
  description = "Public HTTPS URL of the web interface"
}

output "static_web_app_api_key" {
  value       = azurerm_static_web_app.frontend.api_key
  sensitive   = true
  description = "Deployment token used by GitHub Actions to upload static assets"
}

output "container_app_name" {
  value       = azurerm_container_app.api.name
  description = "Azure Container App name"
}

output "api_base_url" {
  value       = "https://${azurerm_container_app.api.ingress[0].fqdn}"
  description = "Public HTTPS URL of the backend API"
}

output "key_vault_uri" {
  value       = azurerm_key_vault.main.vault_uri
  description = "Azure Key Vault URI"
}

output "cosmos_endpoint" {
  value       = azurerm_cosmosdb_account.main.endpoint
  description = "Azure Cosmos DB endpoint"
}
