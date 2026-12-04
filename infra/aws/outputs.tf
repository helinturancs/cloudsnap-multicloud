output "s3_bucket_name" {
  value       = aws_s3_bucket.photos.bucket
  description = "Private AWS S3 bucket name for photo storage"
}

output "aws_region" {
  value       = var.aws_region
  description = "AWS deployment region"
}

output "lambda_function_name" {
  value       = aws_lambda_function.image_processor.function_name
  description = "Event-driven AWS Lambda function name"
}

output "secrets_manager_arn" {
  value       = aws_secretsmanager_secret.webhook_hmac.arn
  description = "ARN of the AWS Secrets Manager secret storing webhook HMAC key"
}

output "azure_signer_access_key_id" {
  value       = aws_iam_access_key.azure_s3_signer.id
  sensitive   = true
  description = "IAM Access Key ID stored in Azure Key Vault"
}

output "azure_signer_secret_access_key" {
  value       = aws_iam_access_key.azure_s3_signer.secret
  sensitive   = true
  description = "IAM Secret Access Key stored in Azure Key Vault"
}

output "webhook_hmac_secret" {
  value       = random_password.webhook_hmac_secret.result
  sensitive   = true
  description = "Shared HMAC secret stored in both AWS Secrets Manager and Azure Key Vault"
}
