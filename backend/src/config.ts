import { DefaultAzureCredential } from '@azure/identity';
import { SecretClient } from '@azure/keyvault-secrets';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  corsOrigins: string[];
  entraTenantId: string;
  entraClientId: string;
  cosmosEndpoint: string;
  cosmosDatabase: string;
  cosmosContainer: string;
  cosmosKey?: string;
  awsRegion: string;
  awsS3Bucket: string;
  awsAccessKeyId: string;
  awsSecretAccessKey: string;
  webhookHmacSecret: string;
}

function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return ['http://localhost:5173'];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

async function readSecretIfMissing(
  client: SecretClient | null,
  envValue: string | undefined,
  secretName: string
): Promise<string | undefined> {
  if (envValue && envValue.trim().length > 0) {
    return envValue;
  }
  if (!client) {
    return undefined;
  }
  const secret = await client.getSecret(secretName);
  return secret.value;
}

/**
 * Loads non-secret configuration from environment variables and resolves
 * sensitive credentials either from Azure Container Apps Key Vault secret
 * references or directly via Azure Key Vault SDK + Managed Identity.
 */
export async function loadConfig(): Promise<AppConfig> {
  const keyVaultUri = process.env.AZURE_KEY_VAULT_URI;
  const secretClient = keyVaultUri
    ? new SecretClient(keyVaultUri, new DefaultAzureCredential())
    : null;

  const [awsAccessKeyId, awsSecretAccessKey, webhookHmacSecret, cosmosKey] =
    await Promise.all([
      readSecretIfMissing(
        secretClient,
        process.env.AWS_ACCESS_KEY_ID,
        'aws-s3-access-key-id'
      ),
      readSecretIfMissing(
        secretClient,
        process.env.AWS_SECRET_ACCESS_KEY,
        'aws-s3-secret-access-key'
      ),
      readSecretIfMissing(
        secretClient,
        process.env.WEBHOOK_HMAC_SECRET,
        'lambda-webhook-hmac-secret'
      ),
      readSecretIfMissing(
        secretClient,
        process.env.COSMOS_KEY,
        'cosmos-primary-key'
      ),
    ]);

  const missing: string[] = [];
  if (!process.env.ENTRA_TENANT_ID) missing.push('ENTRA_TENANT_ID');
  if (!process.env.ENTRA_CLIENT_ID) missing.push('ENTRA_CLIENT_ID');
  if (!process.env.COSMOS_ENDPOINT) missing.push('COSMOS_ENDPOINT');
  if (!process.env.AWS_S3_BUCKET) missing.push('AWS_S3_BUCKET');
  if (!awsAccessKeyId) missing.push('aws-s3-access-key-id (Key Vault)');
  if (!awsSecretAccessKey) missing.push('aws-s3-secret-access-key (Key Vault)');
  if (!webhookHmacSecret) missing.push('lambda-webhook-hmac-secret (Key Vault)');

  if (missing.length > 0) {
    throw new Error(`Missing required configuration/secrets: ${missing.join(', ')}`);
  }

  return {
    port: Number(process.env.PORT ?? 8080),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
    entraTenantId: process.env.ENTRA_TENANT_ID!,
    entraClientId: process.env.ENTRA_CLIENT_ID!,
    cosmosEndpoint: process.env.COSMOS_ENDPOINT!,
    cosmosDatabase: process.env.COSMOS_DATABASE ?? 'cloudsnap',
    cosmosContainer: process.env.COSMOS_CONTAINER ?? 'photos',
    cosmosKey,
    awsRegion: process.env.AWS_REGION ?? 'eu-central-1',
    awsS3Bucket: process.env.AWS_S3_BUCKET!,
    awsAccessKeyId: awsAccessKeyId!,
    awsSecretAccessKey: awsSecretAccessKey!,
    webhookHmacSecret: webhookHmacSecret!,
  };
}
