import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  Heart,
  Info,
  Loader2,
  MapPin,
  X,
} from 'lucide-react';
import type { ImmichAsset, ImmichClient } from '@/api/immich-client';

interface LightboxModalProps {
  readonly assets: readonly ImmichAsset[];
  readonly currentIndex: number;
  readonly client: ImmichClient;
  readonly onClose: () => void;
  readonly onNavigate: (nextIndex: number) => void;
  readonly onAddToAlbum: (asset: ImmichAsset) => void;
}

function formatFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(raw?: string | null): string {
  if (!raw) return 'Unknown date';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  assets,
  currentIndex,
  client,
  onClose,
  onNavigate,
  onAddToAlbum,
}) => {
  const baseAsset = assets[currentIndex];
  const [detailedAsset, setDetailedAsset] = useState<ImmichAsset | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    if (!baseAsset) return;
    let active = true;
    const controller = new AbortController();
    setDetailedAsset(null);
    setLoadingDetails(true);

    void client
      .getAsset(baseAsset.id, controller.signal)
      .then((fresh) => {
        if (active) setDetailedAsset(fresh);
      })
      .catch(() => {
        // Keep baseAsset metadata if detailed fetch fails.
      })
      .finally(() => {
        if (active) setLoadingDetails(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [baseAsset?.id, client]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft' && currentIndex > 0) {
        event.preventDefault();
        onNavigate(currentIndex - 1);
      } else if (event.key === 'ArrowRight' && currentIndex < assets.length - 1) {
        event.preventDefault();
        onNavigate(currentIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assets.length, currentIndex, onClose, onNavigate]);

  if (!baseAsset) {
    return null;
  }

  const asset = detailedAsset ?? baseAsset;
  const exif = asset.exifInfo;
  const previewUrl = client.getThumbnailUrl(asset.id, 'preview');
  const originalUrl = client.getOriginalUrl(asset.id);
  const cameraName = [exif?.make, exif?.model]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ');
  const locationParts = [exif?.city, exif?.state, exif?.country].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
  const fileSize = formatFileSize(exif?.fileSizeInByte);
  const dimensions =
    exif?.exifImageWidth && exif?.exifImageHeight
      ? `${exif.exifImageWidth} × ${exif.exifImageHeight}`
      : null;

  return (
    <div
      role="dialog"
      aria-label={`Photo preview: ${asset.originalFileName}`}
      className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-black/95 text-white"
    >
      {/* Main preview stage */}
      <div className="relative flex-1 flex items-center justify-center min-h-0 p-4 select-none">
        <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10 pointer-events-none">
          <div className="px-3 py-1.5 rounded-full text-xs bg-black/60 backdrop-blur pointer-events-auto">
            {currentIndex + 1} / {assets.length} · {asset.originalFileName}
          </div>
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={() => onAddToAlbum(asset)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 text-white border-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Add to Album
            </button>
            <a
              href={originalUrl}
              download={asset.originalFileName}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 text-white no-underline"
            >
              <Download className="w-3.5 h-3.5" />
              Original
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white border-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {currentIndex > 0 && (
          <button
            type="button"
            onClick={() => onNavigate(currentIndex - 1)}
            aria-label="Previous photo"
            className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border-0 cursor-pointer z-10"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={previewUrl}
          alt={asset.originalFileName}
          className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-2xl"
        />

        {currentIndex < assets.length - 1 && (
          <button
            type="button"
            onClick={() => onNavigate(currentIndex + 1)}
            aria-label="Next photo"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border-0 cursor-pointer z-10"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Real EXIF inspection panel */}
      <aside className="w-full lg:w-84 shrink-0 bg-[#121521] border-t lg:border-t-0 lg:border-l border-white/10 p-5 overflow-y-auto im-scrollbar space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Info className="w-4 h-4 text-[#8ca0ff]" />
            <span>EXIF & Asset Details</span>
          </div>
          {loadingDetails && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/60" />}
        </div>

        <div className="space-y-1">
          <div className="text-sm font-medium break-all">{asset.originalFileName}</div>
          <div className="flex items-center gap-2 text-xs text-white/60">
            <span>{asset.type}</span>
            {dimensions && <span>· {dimensions}</span>}
            {fileSize && <span>· {fileSize}</span>}
            {asset.isFavorite && (
              <span className="inline-flex items-center gap-1 text-rose-400">
                <Heart className="w-3 h-3 fill-current" />
                Favorite
              </span>
            )}
          </div>
        </div>

        {exif?.description && (
          <div className="p-3 rounded-lg bg-white/5 text-xs text-white/85 leading-relaxed">
            {exif.description}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Calendar className="w-4 h-4 text-[#8ca0ff] shrink-0 mt-0.5" />
            <div>
              <div className="text-white/50">Captured</div>
              <div className="text-white/90 mt-0.5">
                {formatDateTime(exif?.dateTimeOriginal || asset.localDateTime || asset.fileCreatedAt)}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Camera className="w-4 h-4 text-[#8ca0ff] shrink-0 mt-0.5" />
            <div>
              <div className="text-white/50">Camera & Exposure</div>
              <div className="text-white/90 mt-0.5">{cameraName || 'Unavailable'}</div>
              {exif?.lensModel && <div className="text-white/70 mt-0.5">{exif.lensModel}</div>}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {typeof exif?.focalLength === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-white/10 im-mono">
                    {Math.round(exif.focalLength)} mm
                  </span>
                )}
                {typeof exif?.fNumber === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-white/10 im-mono">
                    f/{exif.fNumber}
                  </span>
                )}
                {exif?.exposureTime && (
                  <span className="px-2 py-0.5 rounded bg-white/10 im-mono">
                    {exif.exposureTime} s
                  </span>
                )}
                {typeof exif?.iso === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-white/10 im-mono">
                    ISO {exif.iso}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-[#8ca0ff] shrink-0 mt-0.5" />
            <div>
              <div className="text-white/50">Location</div>
              <div className="text-white/90 mt-0.5">
                {locationParts.length > 0 ? locationParts.join(', ') : 'No location metadata'}
              </div>
              {typeof exif?.latitude === 'number' && typeof exif?.longitude === 'number' && (
                <div className="text-white/50 mt-0.5 im-mono">
                  {exif.latitude.toFixed(5)}, {exif.longitude.toFixed(5)}
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
