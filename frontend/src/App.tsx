import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AccountInfo } from '@azure/msal-browser';
import {
  ensureMsalReady,
  getApiAccessToken,
  isEntraConfigured,
  msalInstance,
  signInWithEntra,
  signOutFromEntra,
} from './auth';
import {
  deletePhoto,
  fetchApiHealth,
  fetchPhotos,
  requestUploadUrl,
  uploadFileToS3,
  type PhotoItem,
} from './api';
import { initAnalytics, trackEvent } from './analytics';

const CATEGORIES = ['Lecture Notes', 'Architecture', 'Lab Snapshot', 'General'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function App() {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [apiHealth, setApiHealth] = useState<string>('Checking...');

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  useEffect(() => {
    initAnalytics();
    fetchApiHealth()
      .then((h) => setApiHealth(`${h.status.toUpperCase()} (${h.cloud} <-> ${h.storageCloud})`))
      .catch(() => setApiHealth('API Offline (configure VITE_API_BASE_URL)'));

    if (!isEntraConfigured) return;

    ensureMsalReady().then(() => {
      const existing =
        msalInstance.getActiveAccount() ?? msalInstance.getAllAccounts()[0] ?? null;
      if (existing) {
        msalInstance.setActiveAccount(existing);
        setAccount(existing);
      }
    });
  }, []);

  const loadGallery = useCallback(async () => {
    if (!account) return;
    setLoading(true);
    try {
      const token = await getApiAccessToken();
      const items = await fetchPhotos(token);
      setPhotos(items);
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load gallery');
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  // Poll briefly while any photo is awaiting AWS Lambda S3 event processing
  useEffect(() => {
    if (!account) return;
    const hasPending = photos.some((p) => p.status === 'pending');
    if (!hasPending) return;

    const timer = window.setInterval(() => {
      loadGallery();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [account, photos, loadGallery]);

  async function handleSignIn() {
    setErrorMessage(null);
    try {
      const signedInAccount = await signInWithEntra();
      setAccount(signedInAccount);
      trackEvent('sign_in_entra', { method: 'microsoft_entra_id' });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Entra sign-in failed');
    }
  }

  async function handleSignOut() {
    await signOutFromEntra();
    setAccount(null);
    setPhotos([]);
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || !title.trim()) return;

    setUploading(true);
    setErrorMessage(null);
    setStatusMessage('1/3 Requesting AWS S3 presigned URL from Azure API...');

    try {
      const token = await getApiAccessToken();
      const { uploadUrl } = await requestUploadUrl(token, {
        title: title.trim(),
        category,
        fileName: selectedFile.name,
        contentType: selectedFile.type,
        sizeBytes: selectedFile.size,
      });

      setStatusMessage('2/3 Uploading directly to private AWS S3 bucket...');
      await uploadFileToS3(uploadUrl, selectedFile);

      trackEvent('upload_photo', {
        category,
        content_type: selectedFile.type,
        size_bytes: selectedFile.size,
      });

      setTitle('');
      setSelectedFile(null);
      setStatusMessage(
        '3/3 Uploaded to S3! AWS Lambda event processor is inspecting metadata...'
      );
      await loadGallery();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed');
      setStatusMessage(null);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(photo: PhotoItem) {
    try {
      const token = await getApiAccessToken();
      await deletePhoto(token, photo.id);
      trackEvent('delete_photo', { category: photo.category });
      setPhotos((prev) => prev.filter((item) => item.id !== photo.id));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div className="brand">
          <h1>CloudSnap Gallery</h1>
          <p>Multi-Cloud Study & Photo Vault — API Status: {apiHealth}</p>
        </div>

        {account ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
              {account.name || account.username}
            </span>
            <button className="btn btn-secondary" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        ) : (
          <button
            className="btn btn-primary"
            onClick={handleSignIn}
            disabled={!isEntraConfigured}
          >
            Sign in with Microsoft Entra ID
          </button>
        )}
      </header>

      <div className="cloud-strip">
        <span className="chip azure">Azure Static Web Apps (UI)</span>
        <span className="chip azure">Microsoft Entra ID (Auth)</span>
        <span className="chip azure">Azure Container Apps (API)</span>
        <span className="chip azure">Azure Cosmos DB (Metadata)</span>
        <span className="chip azure">Azure Key Vault (Secrets)</span>
        <span className="chip aws">AWS S3 Private Bucket</span>
        <span className="chip aws">AWS Lambda (S3 Event)</span>
        <span className="chip aws">AWS Secrets Manager</span>
        <span className="chip ga4">Google Analytics 4</span>
      </div>

      {!isEntraConfigured && (
        <div className="alert info">
          Set <code>VITE_ENTRA_CLIENT_ID</code>, <code>VITE_ENTRA_TENANT_ID</code>,
          and <code>VITE_ENTRA_API_SCOPE</code> in your environment or GitHub Actions
          deployment variables to enable Microsoft Entra ID sign-in.
        </div>
      )}

      {errorMessage && <div className="alert error">{errorMessage}</div>}
      {statusMessage && <div className="alert info">{statusMessage}</div>}

      {!account ? (
        <div className="card auth-box">
          <h2>Sign in to access your Multi-Cloud Photo Vault</h2>
          <p style={{ color: 'var(--muted)', maxWidth: 560, margin: '8px auto 20px' }}>
            Authentication is handled by Microsoft Entra ID. Uploaded files go
            directly to a private AWS S3 bucket, trigger an AWS Lambda function,
            and update Azure Cosmos DB across clouds.
          </p>
          <button
            className="btn btn-primary"
            onClick={handleSignIn}
            disabled={!isEntraConfigured}
          >
            Sign in with Microsoft Entra ID
          </button>
        </div>
      ) : (
        <>
          <form className="card" onSubmit={handleUpload}>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              Upload Image to Private AWS S3
            </h2>
            <div className="upload-grid">
              <div className="field">
                <label htmlFor="photo-title">Title</label>
                <input
                  id="photo-title"
                  type="text"
                  placeholder="e.g. Week 8 Distributed Systems Diagram"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="photo-category">Category</label>
                <select
                  id="photo-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="photo-file">Image (PNG, JPEG, WebP, GIF)</label>
                <input
                  id="photo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  required
                />
              </div>
            </div>

            <div style={{ marginTop: 14, display: 'flex', gap: 10 }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={uploading || !selectedFile || !title.trim()}
              >
                {uploading ? 'Uploading...' : 'Upload & Trigger Lambda'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={loadGallery}
                disabled={loading}
              >
                {loading ? 'Refreshing...' : 'Refresh Gallery'}
              </button>
            </div>
          </form>

          <section className="gallery-grid">
            {photos.map((photo) => (
              <article key={photo.id} className="photo-card">
                <img
                  className="photo-preview"
                  src={photo.thumbnailUrl || photo.viewUrl}
                  alt={photo.title}
                  onClick={() =>
                    trackEvent('view_photo', { category: photo.category })
                  }
                />
                <div className="photo-body">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span className={`badge ${photo.status}`}>
                      {photo.status}
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {photo.category}
                    </span>
                  </div>
                  <h3 className="photo-title">{photo.title}</h3>
                  <div className="photo-meta">
                    <div>File: {photo.fileName}</div>
                    <div>
                      Size: {formatBytes(photo.sizeBytes)}
                      {photo.width && photo.height
                        ? ` · ${photo.width}×${photo.height}px`
                        : ''}
                    </div>
                    {photo.lambdaRequestId && (
                      <div>Lambda Req: {photo.lambdaRequestId.slice(0, 12)}…</div>
                    )}
                  </div>
                  <div className="photo-footer">
                    <a
                      href={photo.viewUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: '0.84rem',
                        color: 'var(--azure)',
                        fontWeight: 600,
                      }}
                    >
                      Open Signed S3 URL
                    </a>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDelete(photo)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
