param(
  [Parameter(Mandatory=$true)] [string]$GitHubOwner,
  [Parameter(Mandatory=$true)] [string]$GitHubRepo,
  [Parameter(Mandatory=$true)] [string]$TfStateBucketName,
  [string]$Region = "eu-central-1",
  [string]$RoleName = "cloudsnap-github-oidc-role"
)

$ErrorActionPreference = "Stop"

Write-Host "1. Creating encrypted S3 bucket for Terraform remote state..."
aws s3api create-bucket `
  --bucket $TfStateBucketName `
  --region $Region `
  --create-bucket-configuration LocationConstraint=$Region

aws s3api put-bucket-versioning `
  --bucket $TfStateBucketName `
  --versioning-configuration Status=Enabled

aws s3api put-public-access-block `
  --bucket $TfStateBucketName `
  --public-access-block-configuration "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

Write-Host "2. Creating GitHub OIDC identity provider (if not already present)..."
$accountId = aws sts get-caller-identity --query Account --output text
$oidcArn = "arn:aws:iam::${accountId}:oidc-provider/token.actions.githubusercontent.com"

$existing = aws iam list-open-id-connect-providers --query "OpenIDConnectProviderList[?Arn=='$oidcArn'].Arn" --output text
if (-not $existing) {
  aws iam create-open-id-connect-provider `
    --url "https://token.actions.githubusercontent.com" `
    --client-id-list "sts.amazonaws.com"
}

Write-Host "3. Creating IAM Role for GitHub Actions OIDC..."
$trustPolicy = @"
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Federated": "$oidcArn" },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        "StringLike": { "token.actions.githubusercontent.com:sub": "repo:${GitHubOwner}/${GitHubRepo}:*" }
      }
    }
  ]
}
"@

$trustFile = New-TemporaryFile
$trustPolicy | Out-File -FilePath $trustFile.FullName -Encoding ascii

aws iam create-role --role-name $RoleName --assume-role-policy-document "file://$($trustFile.FullName)"
Remove-Item $trustFile.FullName

# Scope down further after initial setup if desired
aws iam attach-role-policy --role-name $RoleName --policy-arn "arn:aws:iam::aws:policy/AdministratorAccess"

Write-Host ""
Write-Host "Bootstrap complete! Add these GitHub Repository Variables:"
Write-Host "  AWS_REGION          = $Region"
Write-Host "  AWS_TFSTATE_BUCKET  = $TfStateBucketName"
Write-Host "  AWS_OIDC_ROLE_ARN   = arn:aws:iam::${accountId}:role/${RoleName}"
