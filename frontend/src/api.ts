export type PhotoStatus = 'pending' | 'processed' | 'failed';

export interface PhotoItem {
  id: string;
  userId: string;
  userName: string;
  title: string;
  category: string;
  fileName: string;
  contentType: string;
  s3Key: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  status: PhotoStatus;
  lambdaRequestId?: string;
  createdAt: string;
  processedAt?: string;
  viewUrl: string;
  thumbnailUrl?: string;
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  'http://localhost:8080'
).replace(/\/$/, '');

export async function fetchPhotos(accessToken: string): Promise<PhotoItem[]> {
  const res = await fetch(`${API_BASE_URL}/api/photos`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to load photos (${res.status})`);
  }
  const data = (await res.json()) as { photos: PhotoItem[] };
  return data.photos;
}

export async function requestUploadUrl(
  accessToken: string,
  payload: {
    title: string;
    category: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }
): Promise<{ photo: PhotoItem; uploadUrl: string }> {
  const res = await fetch(`${API_BASE_URL}/api/photos/upload-url`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      (err as { error?: string }).error || `Upload prep failed (${res.status})`
    );
  }
  return (await res.json()) as { photo: PhotoItem; uploadUrl: string };
}

export async function uploadFileToS3(
  presignedUrl: string,
  file: File
): Promise<void> {
  const res = await fetch(presignedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
    },
    body: file,
  });
  if (!res.ok) {
    throw new Error(`Direct S3 upload failed (${res.status})`);
  }
}

export async function deletePhoto(
  accessToken: string,
  id: string
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/photos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Delete failed (${res.status})`);
  }
}

export async function fetchApiHealth(): Promise<{
  status: string;
  cloud: string;
  storageCloud: string;
}> {
  const res = await fetch(`${API_BASE_URL}/health`);
  if (!res.ok) throw new Error('API unreachable');
  return (await res.json()) as {
    status: string;
    cloud: string;
    storageCloud: string;
  };
}
