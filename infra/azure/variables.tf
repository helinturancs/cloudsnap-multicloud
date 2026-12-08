variable "project_name" {
  type        = string
  default     = "cloudsnap"
  description = "Short project prefix for Azure resources"
}

variable "environment" {
  type        = string
  default     = "prod"
  description = "Deployment environment"
}

variable "location" {
  type        = string
  default     = "swedencentral"
  description = "Azure region for Resource Group, Key Vault, Cosmos DB, and Container Apps"
}

variable "static_web_app_location" {
  type        = string
  default     = "eastus2"
  description = "Azure Static Web Apps supported region (e.g., eastus2, westus2, westeurope)"
}

variable "container_image" {
  type        = string
  default     = "ghcr.io/your-org/cloudsnap-backend:latest"
  description = "Container image URI for the backend API (hosted on free GitHub Container Registry)"
}

variable "entra_tenant_id" {
  type        = string
  description = "Microsoft Entra ID Tenant ID"
}

variable "entra_client_id" {
  type        = string
  description = "Microsoft Entra ID API App Registration Client ID"
}

variable "enable_cosmos_free_tier" {
  type        = bool
  default     = true
  description = "Enable Cosmos DB Free Tier (1000 RU/s, 25 GB free per subscription)"
}

variable "aws_region" {
  type        = string
  default     = "eu-central-1"
  description = "AWS region hosting the private S3 bucket"
}

variable "aws_s3_bucket" {
  type        = string
  description = "Private AWS S3 bucket name from infra/aws output"
}

variable "aws_s3_access_key_id" {
  type        = string
  sensitive   = true
  description = "AWS IAM Access Key ID for S3 presigning (stored in Azure Key Vault)"
}

variable "aws_s3_secret_access_key" {
  type        = string
  sensitive   = true
  description = "AWS IAM Secret Access Key for S3 presigning (stored in Azure Key Vault)"
}

variable "webhook_hmac_secret" {
  type        = string
  sensitive   = true
  description = "Shared HMAC secret between AWS Lambda and Azure API (stored in Azure Key Vault)"
}

variable "budget_limit_usd" {
  type        = number
  default     = 5
  description = "Monthly Azure Resource Group budget threshold in USD"
}

variable "budget_start_date" {
  type        = string
  default     = "2026-12-01T00:00:00Z"
  description = "First day of the current month in RFC3339 format"
}

variable "budget_alert_email" {
  type        = string
  description = "Email address for Azure Cost Management alerts"
}
