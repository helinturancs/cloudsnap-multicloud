terraform {
  # Remote state stored in an Azure Storage Blob container (bootstrapped once).
  # Supply resource_group_name, storage_account_name, container_name, key via -backend-config=backend.hcl
  backend "azurerm" {}
}
