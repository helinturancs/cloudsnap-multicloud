import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { InMemoryPhotoRepository } from '../src/db/cosmos.js';
import type { ObjectStorage } from '../src/storage/s3.js';
import { signWebhookPayload } from '../src/security/hmac.js';

class MockObjectStorage implements ObjectStorage {
  public deletedKeys: string[] = [];

  async createPresignedUploadUrl(key: string): Promise<string> {
    return `https://mock-s3.example.com/put/${encodeURIComponent(key)}?sig=test`;
  }

  async createPresignedViewUrl(key: string): Promise<string> {
    return `https://mock-s3.example.com/get/${encodeURIComponent(key)}?sig=test`;
  }

  async deleteObject(key: string): Promise<void> {
    this.deletedKeys.push(key);
  }
}

describe('CloudSnap Backend API', () => {
  let server: Server;
  let baseUrl: string;
  let repo: InMemoryPhotoRepository;
  let storage: MockObjectStorage;
  const webhookSecret = 'test-webhook-secret-value';

  beforeEach(async () => {
    repo = new InMemoryPhotoRepository();
    storage = new MockObjectStorage();

    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      verifyToken: async (token: string) => {
        if (token === 'valid-alice-token') {
          return {
            userId: 'entra-oid-alice',
            name: 'Alice Student',
            email: 'alice@university.edu',
          };
        }
        if (token === 'valid-bob-token') {
          return {
            userId: 'entra-oid-bob',
            name: 'Bob Student',
            email: 'bob@university.edu',
          };
        }
        throw new Error('Invalid token');
      },
      photoRepo: repo,
      storage,
      webhookHmacSecret: webhookSecret,
      s3BucketName: 'cloudsnap-private-bucket',
      awsRegion: 'eu-central-1',
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('returns multi-cloud health metadata without auth', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.status, 'ok');
    assert.equal(body.cloud, 'azure-container-apps');
    assert.equal(body.storageCloud, 'aws-s3');
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await fetch(`${baseUrl}/api/photos`);
    assert.equal(res.status, 401);

    const badRes = await fetch(`${baseUrl}/api/photos`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });
    assert.equal(badRes.status, 401);
  });

  it('creates pending record, returns S3 presigned URL, and completes via signed Lambda webhook', async () => {
    const uploadRes = await fetch(`${baseUrl}/api/photos/upload-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-alice-token',
      },
      body: JSON.stringify({
        title: 'Cloud Architecture Diagram',
        category: 'Lecture Notes',
        fileName: 'diagram.png',
        contentType: 'image/png',
        sizeBytes: 24576,
      }),
    });

    assert.equal(uploadRes.status, 201);
    const uploadData = (await uploadRes.json()) as {
      photo: { id: string; s3Key: string; status: string };
      uploadUrl: string;
    };
    assert.equal(uploadData.photo.status, 'pending');
    assert.ok(uploadData.photo.s3Key.startsWith('uploads/entra-oid-alice/'));
    assert.ok(uploadData.uploadUrl.includes('https://mock-s3.example.com/put/'));

    // Reject webhook without valid HMAC
    const badWebhookRes = await fetch(
      `${baseUrl}/api/internal/photo-processed`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-cloudsnap-signature': 't=123,v1=deadbeef',
        },
        body: JSON.stringify({
          s3Key: uploadData.photo.s3Key,
          status: 'processed',
        }),
      }
    );
    assert.equal(badWebhookRes.status, 401);

    // Send valid HMAC-signed callback simulating AWS Lambda
    const webhookBody = JSON.stringify({
      s3Key: uploadData.photo.s3Key,
      status: 'processed',
      sizeBytes: 24576,
      width: 1280,
      height: 720,
      lambdaRequestId: 'aws-req-12345',
    });
    const sig = signWebhookPayload(webhookBody, webhookSecret);

    const okWebhookRes = await fetch(
      `${baseUrl}/api/internal/photo-processed`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-cloudsnap-signature': sig,
        },
        body: webhookBody,
      }
    );
    assert.equal(okWebhookRes.status, 200);

    // Verify Alice sees processed photo with dimensions and presigned GET URL
    const listRes = await fetch(`${baseUrl}/api/photos`, {
      headers: { Authorization: 'Bearer valid-alice-token' },
    });
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      photos: Array<{
        id: string;
        status: string;
        width: number;
        height: number;
        viewUrl: string;
      }>;
    };
    assert.equal(listData.photos.length, 1);
    assert.equal(listData.photos[0].status, 'processed');
    assert.equal(listData.photos[0].width, 1280);
    assert.equal(listData.photos[0].height, 720);
    assert.ok(listData.photos[0].viewUrl.includes('https://mock-s3.example.com/get/'));

    // Verify Bob cannot delete Alice's photo
    const bobDelete = await fetch(
      `${baseUrl}/api/photos/${uploadData.photo.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-bob-token' },
      }
    );
    assert.equal(bobDelete.status, 404);

    // Verify Alice can delete her own photo (cleans up S3 + DB)
    const aliceDelete = await fetch(
      `${baseUrl}/api/photos/${uploadData.photo.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-alice-token' },
      }
    );
    assert.equal(aliceDelete.status, 200);
    assert.deepEqual(storage.deletedKeys, [uploadData.photo.s3Key]);
  });
});
