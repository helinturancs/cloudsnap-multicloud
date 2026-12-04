resource "random_id" "suffix" {
  byte_length = 4
}

# Cryptographically random shared HMAC secret between AWS Lambda and Azure API
resource "random_password" "webhook_hmac_secret" {
  length  = 48
  special = false
}

# 1. Private Object Storage (AWS S3)
resource "aws_s3_bucket" "photos" {
  bucket        = "${var.project_name}-photos-${var.environment}-${random_id.suffix.hex}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = var.allowed_cors_origins
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }
}

# 2. AWS Secrets Manager (holds shared HMAC secret for Lambda)
resource "aws_secretsmanager_secret" "webhook_hmac" {
  name                    = "${var.project_name}-${var.environment}-webhook-hmac-${random_id.suffix.hex}"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "webhook_hmac" {
  secret_id     = aws_secretsmanager_secret.webhook_hmac.id
  secret_string = random_password.webhook_hmac_secret.result
}

# 3. Cross-cloud least-privilege IAM user for Azure API to sign S3 URLs
resource "aws_iam_user" "azure_s3_signer" {
  name = "${var.project_name}-azure-s3-signer-${var.environment}"
}

resource "aws_iam_user_policy" "azure_s3_signer" {
  name = "${var.project_name}-s3-presigner-policy"
  user = aws_iam_user.azure_s3_signer.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "s3:PutObject",
          "s3:GetObject",
          "s3:DeleteObject"
        ]
        Resource = "${aws_s3_bucket.photos.arn}/*"
      }
    ]
  })
}

resource "aws_iam_access_key" "azure_s3_signer" {
  user = aws_iam_user.azure_s3_signer.name
}

# 4. Event-Driven Serverless Function (AWS Lambda triggered by S3 ObjectCreated)
data "archive_file" "image_processor" {
  type        = "zip"
  source_file = "${path.module}/../../lambda/image-processor/dist/index.mjs"
  output_path = "${path.module}/.build/image-processor.zip"
}

resource "aws_iam_role" "lambda_exec" {
  name = "${var.project_name}-lambda-role-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_basic_logs" {
  role       = aws_iam_role.lambda_exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "lambda_s3_and_secrets" {
  name = "${var.project_name}-lambda-s3-secrets"
  role = aws_iam_role.lambda_exec.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = "${aws_s3_bucket.photos.arn}/uploads/*"
      },
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = aws_secretsmanager_secret.webhook_hmac.arn
      }
    ]
  })
}

resource "aws_cloudwatch_log_group" "lambda_logs" {
  name              = "/aws/lambda/${var.project_name}-image-processor-${var.environment}"
  retention_in_days = 7
}

resource "aws_lambda_function" "image_processor" {
  function_name    = "${var.project_name}-image-processor-${var.environment}"
  role             = aws_iam_role.lambda_exec.arn
  handler          = "index.handler"
  runtime          = "nodejs22.x"
  filename         = data.archive_file.image_processor.output_path
  source_code_hash = data.archive_file.image_processor.output_base64sha256
  timeout          = 15
  memory_size      = 128

  environment {
    variables = {
      AZURE_WEBHOOK_URL  = var.azure_api_webhook_url
      WEBHOOK_SECRET_ARN = aws_secretsmanager_secret.webhook_hmac.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.lambda_logs]
}

resource "aws_lambda_permission" "allow_s3_invoke" {
  statement_id  = "AllowExecutionFromS3Bucket"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.image_processor.function_name
  principal     = "s3.amazonaws.com"
  source_arn    = aws_s3_bucket.photos.arn
}

resource "aws_s3_bucket_notification" "photo_uploads" {
  bucket = aws_s3_bucket.photos.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.image_processor.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "uploads/"
  }

  depends_on = [aws_lambda_permission.allow_s3_invoke]
}

# 5. Cost Control: USD 5 Monthly Budget Alert
resource "aws_budgets_budget" "monthly_alert" {
  name         = "${var.project_name}-${var.environment}-monthly-budget"
  budget_type  = "COST"
  limit_amount = var.budget_limit_usd
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_alert_email]
  }
}
