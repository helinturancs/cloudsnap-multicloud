import { CosmosClient, type Container } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import type { PhotoRecord } from '../types.js';

export interface PhotoProcessedPatch {
  status: 'processed' | 'failed';
  sizeBytes?: number;
  width?: number;
  height?: number;
  thumbnailKey?: string;
  lambdaRequestId?: string;
  processedAt: string;
}

export interface PhotoRepository {
  create(record: PhotoRecord): Promise<PhotoRecord>;
  listByUser(userId: string): Promise<PhotoRecord[]>;
  getById(id: string, userId: string): Promise<PhotoRecord | null>;
  findByS3Key(s3Key: string): Promise<PhotoRecord | null>;
  markProcessed(
    id: string,
    userId: string,
    patch: PhotoProcessedPatch
  ): Promise<PhotoRecord | null>;
  delete(id: string, userId: string): Promise<boolean>;
}

export class CosmosPhotoRepository implements PhotoRepository {
  private readonly container: Container;

  constructor(params: {
    endpoint: string;
    databaseId: string;
    containerId: string;
    key?: string;
  }) {
    const client = params.key
      ? new CosmosClient({ endpoint: params.endpoint, key: params.key })
      : new CosmosClient({
          endpoint: params.endpoint,
          aadCredentials: new DefaultAzureCredential(),
        });

    this.container = client
      .database(params.databaseId)
      .container(params.containerId);
  }

  async create(record: PhotoRecord): Promise<PhotoRecord> {
    const { resource } = await this.container.items.create<PhotoRecord>(record);
    return resource ?? record;
  }

  async listByUser(userId: string): Promise<PhotoRecord[]> {
    const { resources } = await this.container.items
      .query<PhotoRecord>({
        query:
          'SELECT * FROM c WHERE c.userId = @userId ORDER BY c.createdAt DESC',
        parameters: [{ name: '@userId', value: userId }],
      })
      .fetchAll();
    return resources;
  }

  async getById(id: string, userId: string): Promise<PhotoRecord | null> {
    try {
      const { resource } = await this.container
        .item(id, userId)
        .read<PhotoRecord>();
      return resource ?? null;
    } catch (err: unknown) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: number }).code === 404
      ) {
        return null;
      }
      throw err;
    }
  }

  async findByS3Key(s3Key: string): Promise<PhotoRecord | null> {
    const { resources } = await this.container.items
      .query<PhotoRecord>({
        query: 'SELECT * FROM c WHERE c.s3Key = @s3Key',
        parameters: [{ name: '@s3Key', value: s3Key }],
      })
      .fetchAll();
    return resources[0] ?? null;
  }

  async markProcessed(
    id: string,
    userId: string,
    patch: PhotoProcessedPatch
  ): Promise<PhotoRecord | null> {
    const existing = await this.getById(id, userId);
    if (!existing) return null;

    const updated: PhotoRecord = {
      ...existing,
      status: patch.status,
      sizeBytes: patch.sizeBytes ?? existing.sizeBytes,
      width: patch.width ?? existing.width,
      height: patch.height ?? existing.height,
      thumbnailKey: patch.thumbnailKey ?? existing.thumbnailKey,
      lambdaRequestId: patch.lambdaRequestId ?? existing.lambdaRequestId,
      processedAt: patch.processedAt,
    };

    const { resource } = await this.container
      .item(id, userId)
      .replace<PhotoRecord>(updated);
    return resource ?? updated;
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const existing = await this.getById(id, userId);
    if (!existing) return false;
    await this.container.item(id, userId).delete();
    return true;
  }
}

export class InMemoryPhotoRepository implements PhotoRepository {
  private readonly items = new Map<string, PhotoRecord>();

  private key(id: string, userId: string): string {
    return `${userId}::${id}`;
  }

  async create(record: PhotoRecord): Promise<PhotoRecord> {
    this.items.set(this.key(record.id, record.userId), { ...record });
    return { ...record };
  }

  async listByUser(userId: string): Promise<PhotoRecord[]> {
    return [...this.items.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(id: string, userId: string): Promise<PhotoRecord | null> {
    return this.items.get(this.key(id, userId)) ?? null;
  }

  async findByS3Key(s3Key: string): Promise<PhotoRecord | null> {
    for (const item of this.items.values()) {
      if (item.s3Key === s3Key) return { ...item };
    }
    return null;
  }

  async markProcessed(
    id: string,
    userId: string,
    patch: PhotoProcessedPatch
  ): Promise<PhotoRecord | null> {
    const existing = await this.getById(id, userId);
    if (!existing) return null;

    const updated: PhotoRecord = {
      ...existing,
      status: patch.status,
      sizeBytes: patch.sizeBytes ?? existing.sizeBytes,
      width: patch.width ?? existing.width,
      height: patch.height ?? existing.height,
      thumbnailKey: patch.thumbnailKey ?? existing.thumbnailKey,
      lambdaRequestId: patch.lambdaRequestId ?? existing.lambdaRequestId,
      processedAt: patch.processedAt,
    };
    this.items.set(this.key(id, userId), updated);
    return { ...updated };
  }

  async delete(id: string, userId: string): Promise<boolean> {
    return this.items.delete(this.key(id, userId));
  }
}
