import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { z } from 'zod';
import {
  requireEntraAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from './auth/entra.js';
import type { PhotoRepository } from './db/cosmos.js';
import type { ObjectStorage } from './storage/s3.js';
import { verifyWebhookSignature } from './security/hmac.js';
import type { PhotoWithUrls } from './types.js';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const uploadUrlRequestSchema = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(40).default('General'),
  fileName: z.string().trim().min(1).max(180),
  contentType: z
    .string()
    .refine((val) => ALLOWED_IMAGE_TYPES.has(val), {
      message: 'Only JPEG, PNG, WebP, and GIF images are supported',
    }),
  sizeBytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
});

const webhookProcessedSchema = z.object({
  s3Key: z.string().min(1),
  status: z.enum(['processed', 'failed']),
  sizeBytes: z.number().int().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  thumbnailKey: z.string().min(1).optional(),
  lambdaRequestId: z.string().min(1).optional(),
});

interface RawBodyRequest extends Request {
  rawBody?: string;
}

export interface AppDependencies {
  corsOrigins: string[];
  verifyToken: TokenVerifier;
  photoRepo: PhotoRepository;
  storage: ObjectStorage;
  webhookHmacSecret: string;
  s3BucketName: string;
  awsRegion: string;
}

function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? 'photo';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.slice(0, 100) || 'photo';
}

export function createApp(deps: AppDependencies) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: deps.corsOrigins,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(morgan('combined'));
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf.toString('utf8');
      },
    })
  );

  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'cloudsnap-api',
      cloud: 'azure-container-apps',
      storageCloud: 'aws-s3',
      region: deps.awsRegion,
      bucketConfigured: Boolean(deps.s3BucketName),
      timestamp: new Date().toISOString(),
    });
  });

  const authMiddleware = requireEntraAuth(deps.verifyToken);

  app.get(
    '/api/me',
    authMiddleware,
    (req: AuthenticatedRequest, res: Response) => {
      res.json({ user: req.user });
    }
  );

  app.get(
    '/api/photos',
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const records = await deps.photoRepo.listByUser(req.user!.userId);
        const photos: PhotoWithUrls[] = await Promise.all(
          records.map(async (record) => {
            const viewUrl = await deps.storage.createPresignedViewUrl(
              record.s3Key,
              900
            );
            const thumbnailUrl = record.thumbnailKey
              ? await deps.storage.createPresignedViewUrl(
                  record.thumbnailKey,
                  900
                )
              : undefined;
            return { ...record, viewUrl, thumbnailUrl };
          })
        );
        res.json({ photos });
      } catch (err) {
        console.error('Failed to list photos:', err);
        res.status(500).json({ error: 'Failed to load photos' });
      }
    }
  );

  app.post(
    '/api/photos/upload-url',
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = uploadUrlRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid upload request',
          issues: parsed.error.flatten(),
        });
        return;
      }

      const user = req.user!;
      const photoId = crypto.randomUUID();
      const safeName = sanitizeFileName(parsed.data.fileName);
      const s3Key = `uploads/${user.userId}/${photoId}-${safeName}`;
      const expiresInSeconds = 300;

      try {
        const uploadUrl = await deps.storage.createPresignedUploadUrl(
          s3Key,
          parsed.data.contentType,
          expiresInSeconds
        );

        const record = await deps.photoRepo.create({
          id: photoId,
          userId: user.userId,
          userName: user.name,
          title: parsed.data.title,
          category: parsed.data.category,
          fileName: safeName,
          contentType: parsed.data.contentType,
          s3Key,
          sizeBytes: parsed.data.sizeBytes,
          status: 'pending',
          createdAt: new Date().toISOString(),
        });

        res.status(201).json({
          photo: record,
          uploadUrl,
          expiresInSeconds,
        });
      } catch (err) {
        console.error('Failed to create presigned upload URL:', err);
        res.status(500).json({ error: 'Failed to prepare upload' });
      }
    }
  );

  app.delete(
    '/api/photos/:id',
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.userId;
      const photoId = String(req.params.id);

      try {
        const existing = await deps.photoRepo.getById(photoId, userId);
        if (!existing) {
          res.status(404).json({ error: 'Photo not found' });
          return;
        }

        await deps.storage.deleteObject(existing.s3Key);
        if (existing.thumbnailKey) {
          await deps.storage.deleteObject(existing.thumbnailKey);
        }
        await deps.photoRepo.delete(photoId, userId);
        res.json({ deleted: true, id: photoId });
      } catch (err) {
        console.error('Failed to delete photo:', err);
        res.status(500).json({ error: 'Failed to delete photo' });
      }
    }
  );

  /**
   * Cross-cloud webhook called by AWS Lambda when an S3 ObjectCreated event
   * finishes processing an uploaded photo. Authenticated via HMAC-SHA256.
   */
  app.post(
    '/api/internal/photo-processed',
    async (req: RawBodyRequest, res: Response) => {
      const signature = req.header('x-cloudsnap-signature');
      const rawBody = req.rawBody ?? JSON.stringify(req.body);

      if (
        !verifyWebhookSignature(rawBody, signature, deps.webhookHmacSecret)
      ) {
        res.status(401).json({ error: 'Invalid webhook signature' });
        return;
      }

      const parsed = webhookProcessedSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid webhook payload',
          issues: parsed.error.flatten(),
        });
        return;
      }

      try {
        const record = await deps.photoRepo.findByS3Key(parsed.data.s3Key);
        if (!record) {
          res.status(404).json({ error: 'Photo record not found for key' });
          return;
        }

        const updated = await deps.photoRepo.markProcessed(
          record.id,
          record.userId,
          {
            status: parsed.data.status,
            sizeBytes: parsed.data.sizeBytes,
            width: parsed.data.width,
            height: parsed.data.height,
            thumbnailKey: parsed.data.thumbnailKey,
            lambdaRequestId: parsed.data.lambdaRequestId,
            processedAt: new Date().toISOString(),
          }
        );

        res.json({ updated: true, photo: updated });
      } catch (err) {
        console.error('Failed to process Lambda webhook:', err);
        res.status(500).json({ error: 'Failed to update photo metadata' });
      }
    }
  );

  return app;
}
