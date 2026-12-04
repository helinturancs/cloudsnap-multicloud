variable "project_name" {
  type        = string
  default     = "cloudsnap"
  description = "Short project prefix for AWS resources"
}

variable "environment" {
  type        = string
  default     = "prod"
  description = "Deployment environment name"
}

variable "aws_region" {
  type        = string
  default     = "eu-central-1"
  description = "AWS region"
}

variable "azure_api_webhook_url" {
  type        = string
  description = "Full HTTPS URL of Azure Container Apps /api/internal/photo-processed endpoint"
}

variable "allowed_cors_origins" {
  type        = list(string)
  default     = ["http://localhost:5173"]
  description = "Frontend origins allowed to upload/view via S3 presigned URLs"
}

variable "budget_limit_usd" {
  type        = string
  default     = "5"
  description = "Monthly AWS budget threshold in USD"
}

variable "budget_alert_email" {
  type        = string
  description = "Email address for AWS Budget alert notifications"
}
