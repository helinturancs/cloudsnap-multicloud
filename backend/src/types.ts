export type PhotoStatus = 'pending' | 'processed' | 'failed';

export interface PhotoRecord {
  id: string;
  userId: string;
  userName: string;
  title: string;
  category: string;
  fileName: string;
  contentType: string;
  s3Key: string;
  thumbnailKey?: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  status: PhotoStatus;
  lambdaRequestId?: string;
  createdAt: string;
  processedAt?: string;
}

export interface PhotoWithUrls extends PhotoRecord {
  viewUrl: string;
  thumbnailUrl?: string;
}

export interface AuthenticatedUser {
  userId: string;
  name: string;
  email?: string;
}
