import crypto from 'node:crypto';
import type { S3Event, Context } from 'aws-lambda';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import { parseImageDimensions } from './imageMetadata.js';

const s3Client = new S3Client({});
const secretsClient = new SecretsManagerClient({});

let cachedWebhookSecret: string | null = null;

async function getWebhookSecret(secretArn: string): Promise<string> {
  if (cachedWebhookSecret) return cachedWebhookSecret;
  const response = await secretsClient.send(
    new GetSecretValueCommand({ SecretId: secretArn })
  );
  if (!response.SecretString) {
    throw new Error('Secrets Manager returned empty webhook secret');
  }
  cachedWebhookSecret = response.SecretString;
  return cachedWebhookSecret;
}

export function signPayload(rawBody: string, secret: string): string {
  const ts = Math.floor(Date.now() / 1000);
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');
  return `t=${ts},v1=${digest}`;
}

async function readStreamToBytes(body: unknown): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const stream = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof stream.transformToByteArray === 'function') {
    return stream.transformToByteArray();
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function handler(event: S3Event, context: Context): Promise<void> {
  const webhookUrl = process.env.AZURE_WEBHOOK_URL;
  const secretArn = process.env.WEBHOOK_SECRET_ARN;

  if (!webhookUrl || !secretArn) {
    throw new Error(
      'Missing AZURE_WEBHOOK_URL or WEBHOOK_SECRET_ARN environment variable'
    );
  }

  const secret = await getWebhookSecret(secretArn);

  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));
    const reportedSize = record.s3.object.size;

    let status: 'processed' | 'failed' = 'processed';
    let width: number | undefined;
    let height: number | undefined;
    let actualSize = reportedSize;

    try {
      const obj = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key })
      );
      const bytes = await readStreamToBytes(obj.Body);
      actualSize = bytes.byteLength || reportedSize;

      const dims = parseImageDimensions(bytes);
      if (dims) {
        width = dims.width;
        height = dims.height;
      }
    } catch (err) {
      console.error(`Failed inspecting S3 object s3://${bucket}/${key}:`, err);
      status = 'failed';
    }

    const payload = JSON.stringify({
      s3Key: key,
      status,
      sizeBytes: actualSize,
      width,
      height,
      lambdaRequestId: context.awsRequestId,
    });

    const signature = signPayload(payload, secret);

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cloudsnap-signature': signature,
      },
      body: payload,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(
        `Azure webhook returned ${response.status}: ${errText}`
      );
    }

    console.log(
      `Processed ${key} (${actualSize} bytes, ${width ?? '?'}x${height ?? '?'}) -> Azure notified`
    );
  }
}
