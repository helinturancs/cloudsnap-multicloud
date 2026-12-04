import { createApp } from './app.js';
import { createEntraTokenVerifier } from './auth/entra.js';
import { loadConfig } from './config.js';
import { CosmosPhotoRepository } from './db/cosmos.js';
import { AwsS3Storage } from './storage/s3.js';

async function main() {
  const config = await loadConfig();

  const app = createApp({
    corsOrigins: config.corsOrigins,
    verifyToken: createEntraTokenVerifier(
      config.entraTenantId,
      config.entraClientId
    ),
    photoRepo: new CosmosPhotoRepository({
      endpoint: config.cosmosEndpoint,
      databaseId: config.cosmosDatabase,
      containerId: config.cosmosContainer,
      key: config.cosmosKey,
    }),
    storage: new AwsS3Storage({
      region: config.awsRegion,
      bucket: config.awsS3Bucket,
      accessKeyId: config.awsAccessKeyId,
      secretAccessKey: config.awsSecretAccessKey,
    }),
    webhookHmacSecret: config.webhookHmacSecret,
    s3BucketName: config.awsS3Bucket,
    awsRegion: config.awsRegion,
  });

  app.listen(config.port, () => {
    console.log(
      `CloudSnap API listening on port ${config.port} (${config.nodeEnv})`
    );
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
