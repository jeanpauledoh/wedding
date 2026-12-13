import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { t } from '@lingui/core/macro';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { SectionHead } from './SectionHead';
import { CameraIcon } from './Icons';
import { compressImage } from '../lib/compress';
import { useGuest } from '../context/GuestContext';

const ALBUM_ENABLED = import.meta.env.VITE_GALLERY_ENABLED === 'true';
const MAX_FILES = 20;
const PAGE_SIZE = 24;

// Grid tiles are a few hundred pixels wide, so a 480px thumbnail is enough to
// stay sharp on a 2x screen and roughly ten times smaller than the original.
const THUMB_DIMENSION = 480;
const THUMB_QUALITY = 0.72;

type Photo = { key: string; size: number; uploaded: string };
type Pending = { file: File; preview: string };
type GalleryResponse = { photos?: Photo[]; cursor?: string | null; truncated?: boolean };
type UploadResponse = { uploaded?: { key: string; size: number }[] };

function photoUrl(key: string): string {
  return `/api/photo/${encodeURIComponent(key)}`;
}

// The Worker serves the 480px copy when it exists and falls back to the
// original for photos uploaded before thumbnails, so the grid always asks for
// the thumb.
function gridUrl(photo: Photo): string {
  return `${photoUrl(photo.key)}?size=thumb`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function GuestPhotos() {
  useLingui();

  const { photos: enabled } = useGuest();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLDialogElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  const [pending, setPending] = useState<Pending[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [preview, setPreview] = useState<Photo | null>(null);

  const cursorRef = useRef<string | null>(null);
  const startedRef = useRef(false);
  // Photos this guest uploaded in this session. They are kept at the top even
  // if a slow initial page request lands afterwards, and deduped if the server
  // later returns them in a page.
  const freshRef = useRef<Photo[]>([]);

  const totalSize = pending.reduce((sum, { file }) => sum + file.size, 0);

  const loadPage = useCallback(async (mode: 'replace' | 'more') => {
    if (mode === 'more') {
      if (!cursorRef.current) return;
      setLoadingMore(true);
    } else {
      setPhotosLoading(true);
    }

    try {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (mode === 'more' && cursorRef.current) query.set('cursor', cursorRef.current);

      const response = await fetch(`/api/gallery?${query.toString()}`);
      if (!response.ok) throw new Error(`Gallery failed (${response.status})`);
      const data = (await response.json()) as GalleryResponse;
      const incoming = data.photos ?? [];

      setPhotos((current) => {
        if (mode === 'more') {
          const seen = new Set(current.map((photo) => photo.key));
          return [...current, ...incoming.filter((photo) => !seen.has(photo.key))];
        }
        const extras = freshRef.current.filter(
          (fresh) => !incoming.some((photo) => photo.key === fresh.key)
        );
        return [...extras, ...incoming];
      });
      cursorRef.current = data.cursor ?? null;
      setHasMore(Boolean(data.truncated && data.cursor));
      setPhotosError(false);
    } catch {
      if (mode === 'replace') setPhotosError(true);
    } finally {
      if (mode === 'more') setLoadingMore(false);
      else setPhotosLoading(false);
    }
  }, []);

  // The album sits well below the fold, so nothing is requested until the
  // section is about to scroll into view.
  useEffect(() => {
    if (!enabled || startedRef.current) return;
    const node = sectionRef.current;
    if (!node) return;

    const start = () => {
      if (startedRef.current) return;
      startedRef.current = true;
      void loadPage('replace');
    };

    if (typeof IntersectionObserver === 'undefined') {
      start();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, loadPage]);

  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  useEffect(() => {
    const onOpen = () => {
      if (!enabled) return;
      setStatus('idle');
      setProgress(0);
      pendingRef.current.forEach(({ preview }) => URL.revokeObjectURL(preview));
      setPending([]);
      dialogRef.current?.showModal();
    };
    window.addEventListener('open-photo-upload', onOpen);
    return () => window.removeEventListener('open-photo-upload', onOpen);
  }, [enabled]);

  const resetUpload = () => {
    pending.forEach(({ preview }) => URL.revokeObjectURL(preview));
    setPending([]);
  };

  const openDialog = () => {
    setStatus('idle');
    setProgress(0);
    resetUpload();
    dialogRef.current?.showModal();
  };

  const closeDialog = () => {
    if (uploading) return;
    resetUpload();
    dialogRef.current?.close();
  };

  const openPreview = (photo: Photo) => {
    setPreview(photo);
    previewRef.current?.showModal();
  };

  const closePreview = () => {
    previewRef.current?.close();
  };

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    setStatus('idle');

    const room = MAX_FILES - pending.length;
    if (room <= 0) return;

    const next: Pending[] = [];
    Array.from(incoming)
      .filter((file) => file.type.startsWith('image/'))
      .slice(0, room)
      .forEach((file) => {
        next.push({ file, preview: URL.createObjectURL(file) });
      });

    setPending((current) => [...current, ...next]);
  };

  const removeFile = (index: number) => {
    setPending((current) => {
      URL.revokeObjectURL(current[index].preview);
      return current.filter((_, i) => i !== index);
    });
  };

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(event.target.files);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragOver(false);
    addFiles(event.dataTransfer.files);
  };

  const handleUpload = async () => {
    if (pending.length === 0 || uploading) return;

    setUploading(true);
    setStatus('idle');
    setProgress(0);

    try {
      const prepared: Blob[] = [];
      const thumbs: Blob[] = [];
      for (const { file } of pending) {
        const full = await compressImage(file);
        prepared.push(full);
        // Downscale the already compressed blob, not the camera original, so
        // phones do the expensive decode once.
        thumbs.push(await compressImage(full, THUMB_DIMENSION, THUMB_QUALITY));
      }

      const form = new FormData();
      pending.forEach(({ file }, i) => {
        const name = file.name.replace(/\.[^.]+$/, '') + (i > 0 ? `-${i + 1}` : '') + '.jpg';
        form.append('files', prepared[i], name);
        form.append('thumbs', thumbs[i], name.replace(/\.jpg$/, '-thumb.jpg'));
      });

      const result = await new Promise<UploadResponse>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload');
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              resolve(JSON.parse(xhr.responseText) as UploadResponse);
            } catch {
              resolve({});
            }
          } else {
            reject(new Error(`Upload failed (${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.send(form);
      });

      setStatus('success');
      pending.forEach(({ preview }) => URL.revokeObjectURL(preview));
      setPending([]);

      // Show the guest their own photos immediately, even if the album has
      // already sorted past that guest's folder.
      const fresh = (result.uploaded ?? []).map((photo) => ({
        key: photo.key,
        size: photo.size,
        uploaded: new Date().toISOString()
      }));
      if (fresh.length > 0) {
        freshRef.current = [
          ...fresh,
          ...freshRef.current.filter((photo) => !fresh.some((added) => added.key === photo.key))
        ];
        setPhotos((current) => [
          ...fresh,
          ...current.filter((photo) => !fresh.some((added) => added.key === photo.key))
        ]);
      }
    } catch {
      setStatus('error');
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  if (!enabled) return null;

  return (
    <section ref={sectionRef} className="section" id="share-photos" aria-labelledby="share-photos-title">
      <div className="container">
        <SectionHead
          titleId="share-photos-title"
          eyebrow={<Trans>your moments</Trans>}
          title={<Trans>Share Your Photos</Trans>}
          intro={
            <Trans>
              Captured a special moment during the day? We would love to have it back
              from you. Your photos land straight in our private album.
            </Trans>
          }
        />

        <div className="upload-actions reveal">
          <button type="button" className="btn-ec btn-ec--gold" onClick={openDialog}>
            <CameraIcon />
            <Trans>Share your photos</Trans>
          </button>
        </div>

        <div className="guest-photos-wrap reveal" aria-live="polite">
          <h3 className="overline guest-photos-title">
            <Trans>Photos shared by guests</Trans>
          </h3>

          {photosLoading ? (
            <p className="guest-photos-empty">
              <Trans>Loading your photos…</Trans>
            </p>
          ) : photos.length > 0 ? (
            <div className="guest-photos">
              {photos.map((photo) => (
                <button
                  key={photo.key}
                  type="button"
                  className="guest-photo"
                  onClick={() => openPreview(photo)}
                  aria-label={t`View photo`}
                >
                  <img src={gridUrl(photo)} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          ) : photosError ? null : (
            <p className="guest-photos-empty">
              <Trans>No photos yet. Be the first!</Trans>
            </p>
          )}

          {hasMore && (
            <div className="guest-photos-more">
              <button
                type="button"
                className="btn-ec btn-ec--ghost"
                onClick={() => void loadPage('more')}
                disabled={loadingMore}
              >
                {loadingMore ? <Trans>Loading…</Trans> : <Trans>Load more photos</Trans>}
              </button>
            </div>
          )}

          {ALBUM_ENABLED && photos.length > 0 && (
            <div className="album-actions">
              <a className="btn-ec btn-ec--ghost" href="/api/album">
                <Trans>Download album (zip)</Trans>
              </a>
            </div>
          )}
        </div>
      </div>

      <dialog
        ref={previewRef}
        className="photo-preview"
        aria-label={t`Photo preview`}
        onClose={() => setPreview(null)}
        onClick={(e) => {
          if (e.target === previewRef.current) closePreview();
        }}
      >
        {preview && (
          <div className="photo-preview-inner">
            <img className="photo-preview-image" src={photoUrl(preview.key)} alt="" />
            <div className="photo-preview-actions">
              <a
                className="btn-ec btn-ec--gold"
                href={`${photoUrl(preview.key)}?download=1`}
                download
              >
                <Trans>Download photo</Trans>
              </a>
              <button type="button" className="btn-ec btn-ec--ghost" onClick={closePreview}>
                <Trans>Close</Trans>
              </button>
            </div>
          </div>
        )}
      </dialog>

      <dialog
        ref={dialogRef}
        className="upload-dialog"
        aria-label={t`Share your photos`}
        onClick={(e) => {
          if (e.target === dialogRef.current) closeDialog();
        }}
      >
        <div className="upload-modal">
          <h3>
            <Trans>Share Your Photos</Trans>
          </h3>
          <p className="upload-hint">
            <Trans>Your photos will be compressed automatically before upload.</Trans>
          </p>

          {status === 'success' ? (
            <p className="upload-status upload-status--ok" role="status">
              <Trans>Thank you! Your photos are on their way to our album.</Trans>
            </p>
          ) : (
            <>
              <label
                className={dragOver ? 'dropzone drag-over' : 'dropzone'}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={handleInput}
                />
                <CameraIcon />
                <span>
                  <Trans>Drop your photos here or tap to choose</Trans>
                </span>
                <small>
                  <Trans>JPG, PNG, WebP or HEIC · up to 20 photos</Trans>
                </small>
              </label>

              {pending.length > 0 && (
                <div className="upload-details">
                  <ul className="upload-previews">
                    {pending.map(({ preview }, index) => (
                      <li className="upload-preview" key={preview}>
                        <img src={preview} alt="" />
                        <button
                          type="button"
                          className="upload-remove"
                          aria-label={t`Remove photo`}
                          onClick={() => removeFile(index)}
                          disabled={uploading}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="upload-meta">
                    {pending.length} · {formatBytes(totalSize)}
                  </p>
                </div>
              )}

              {uploading && (
                <div
                  className="upload-progress"
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="upload-progress-fill" style={{ width: `${progress}%` }} />
                </div>
              )}

              {status === 'error' && (
                <p className="upload-status upload-status--error" role="alert">
                  <Trans>Something went wrong. Please try again.</Trans>
                </p>
              )}
            </>
          )}

          <div className="upload-modal-actions">
            <button
              type="button"
              className="btn-ec btn-ec--ghost"
              onClick={closeDialog}
              disabled={uploading}
            >
              {status === 'success' ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
            </button>
            {status !== 'success' && (
              <button
                type="button"
                className="btn-ec btn-ec--gold"
                onClick={handleUpload}
                disabled={pending.length === 0 || uploading}
              >
                {uploading ? (
                  <Trans>Uploading…</Trans>
                ) : (
                  <>
                    <CameraIcon />
                    <Trans>Upload</Trans>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </dialog>
    </section>
  );
}
