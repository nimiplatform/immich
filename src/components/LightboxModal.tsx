import React, { useEffect, useState } from 'react';
import {
  Archive,
  Camera,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Heart,
  Info,
  MapPin,
  RotateCcw,
  Save,
  Sliders,
  Tag,
  Trash2,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatBytes,
  formatCoordinates,
  formatPhotoDate,
} from '@/core/library';
import type { PersonCluster, PhotoAlbum, PhotoAsset } from '@/core/types';

interface LightboxModalProps {
  readonly photo: PhotoAsset | null;
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
  readonly albums: readonly PhotoAlbum[];
  readonly people: readonly PersonCluster[];
  readonly onClose: () => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onToggleFavorite: (photoId: string) => void;
  readonly onToggleArchive: (photoId: string) => void;
  readonly onToggleTrash: (photoId: string) => void;
  readonly onAddToAlbum: (photoId: string, albumId: string) => void;
  readonly onUpdateCaptionAndTags: (
    photoId: string,
    caption: string,
    tags: readonly string[],
  ) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  photo,
  hasPrev,
  hasNext,
  albums,
  people,
  onClose,
  onPrev,
  onNext,
  onToggleFavorite,
  onToggleArchive,
  onToggleTrash,
  onAddToAlbum,
  onUpdateCaptionAndTags,
}) => {
  const [showInfo, setShowInfo] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [captionDraft, setCaptionDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [savedFeedback, setSavedFeedback] = useState(false);

  const photoId = photo?.id ?? null;

  useEffect(() => {
    if (!photo) return;
    setCaptionDraft(photo.caption);
    setTagsDraft(photo.tags.join(', '));
    setZoomed(false);
    setSavedFeedback(false);
    // Reset draft and saved indicator only when switching to a different photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoId]);

  useEffect(() => {
    if (!photo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext) onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photo, hasPrev, hasNext, onClose, onPrev, onNext]);

  if (!photo) return null;

  const memberAlbums = albums.filter((a) => a.photoIds.includes(photo.id));
  const taggedPeople = people.filter((p) => photo.peopleIds.includes(p.id));

  const handleSaveMeta = () => {
    const parsedTags = Array.from(
      new Set(
        tagsDraft
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    );
    onUpdateCaptionAndTags(photo.id, captionDraft.trim(), parsedTags);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1800);
  };

  return (
    <div
      data-testid="im-lightbox"
      role="dialog"
      aria-label={`Photo lightbox: ${photo.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white lg:flex-row"
    >
      {/* Main Image Stage */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lightbox"
              className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{photo.title}</div>
              <div className="truncate text-[11px] text-white/70">
                {formatPhotoDate(photo.takenAt)} · {photo.location.city},{' '}
                {photo.location.country}
              </div>
            </div>
          </div>

          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
              className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20"
            >
              {zoomed ? (
                <ZoomOut className="h-4 w-4" />
              ) : (
                <ZoomIn className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onToggleFavorite(photo.id)}
              aria-label={photo.favorite ? 'Unfavorite photo' : 'Favorite photo'}
              className="rounded-lg bg-white/10 p-2 transition hover:bg-white/20"
              style={{ color: photo.favorite ? '#fb7185' : '#ffffff' }}
            >
              <Heart
                className="h-4 w-4"
                fill={photo.favorite ? 'currentColor' : 'none'}
              />
            </button>

            <button
              type="button"
              onClick={() => setAlbumMenuOpen((v) => !v)}
              aria-label="Add photo to album"
              className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20"
            >
              <FolderPlus className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onToggleArchive(photo.id)}
              aria-label={photo.archived ? 'Unarchive photo' : 'Archive photo'}
              className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20"
              title={photo.archived ? 'Unarchive' : 'Archive'}
            >
              <Archive className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onToggleTrash(photo.id)}
              aria-label={photo.trashed ? 'Restore from trash' : 'Move to trash'}
              className="rounded-lg bg-white/10 p-2 text-rose-300 transition hover:bg-rose-500/25"
              title={photo.trashed ? 'Restore' : 'Move to Trash'}
            >
              {photo.trashed ? (
                <RotateCcw className="h-4 w-4" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowInfo((s) => !s)}
              aria-label="Toggle EXIF inspector"
              className="rounded-lg p-2 transition"
              style={{
                backgroundColor: showInfo
                  ? 'rgba(140, 160, 255, 0.3)'
                  : 'rgba(255,255,255,0.1)',
              }}
            >
              <Info className="h-4 w-4" />
            </button>

            {albumMenuOpen && (
              <div className="absolute right-0 top-11 z-30 w-56 rounded-xl border border-white/15 bg-slate-900 p-2 shadow-2xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Add to Album
                </div>
                {albums.map((album) => {
                  const included = album.photoIds.includes(photo.id);
                  return (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() => {
                        onAddToAlbum(photo.id, album.id);
                        setAlbumMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-100 hover:bg-white/10"
                    >
                      <span className="truncate">{album.title}</span>
                      {included && (
                        <span className="text-[10px] text-emerald-400">Added</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Center Photo Canvas + Prev/Next */}
        <div className="relative flex flex-1 items-center justify-center overflow-auto p-6">
          {hasPrev && (
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous photo"
              className="absolute left-4 z-10 rounded-full bg-black/60 p-2.5 text-white transition hover:bg-black/85"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          <img
            src={photo.imageUrl}
            alt={photo.title}
            className={`rounded-xl shadow-2xl transition-transform duration-300 ${
              zoomed
                ? 'max-h-none max-w-none scale-125 cursor-zoom-out'
                : 'max-h-[78vh] max-w-full object-contain cursor-zoom-in'
            }`}
            onClick={() => setZoomed((z) => !z)}
          />

          {hasNext && (
            <button
              type="button"
              onClick={onNext}
              aria-label="Next photo"
              className="absolute right-4 z-10 rounded-full bg-black/60 p-2.5 text-white transition hover:bg-black/85"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {/* EXIF & Memory Inspector Sidebar */}
      {showInfo && (
        <aside
          data-testid="im-exif-panel"
          className="im-scrollbar w-full shrink-0 space-y-5 overflow-y-auto border-t border-white/10 bg-[#10131e] p-5 text-xs lg:w-96 lg:border-l lg:border-t-0"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Details &amp; EXIF</h3>
            <span className="im-mono text-[10px] text-slate-400">
              {photo.filename}
            </span>
          </div>

          {/* Editable Memory Caption & Tags */}
          <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <label
              htmlFor="im-lightbox-caption"
              className="block text-[11px] font-semibold text-slate-300"
            >
              Memory Caption
            </label>
            <textarea
              id="im-lightbox-caption"
              rows={2}
              value={captionDraft}
              onChange={(e) => setCaptionDraft(e.target.value)}
              placeholder="Add a personal note or memory caption..."
              className="w-full resize-none rounded-lg border border-white/15 bg-black/30 px-2.5 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />

            <label
              htmlFor="im-lightbox-tags"
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-300"
            >
              <Tag className="h-3 w-3" />
              <span>Tags (comma-separated)</span>
            </label>
            <input
              id="im-lightbox-tags"
              type="text"
              value={tagsDraft}
              onChange={(e) => setTagsDraft(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-emerald-400">
                {savedFeedback ? 'Saved to local library' : ''}
              </span>
              <button
                type="button"
                onClick={handleSaveMeta}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save Details</span>
              </button>
            </div>
          </div>

          {/* Camera & Exposure EXIF */}
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <Camera className="h-4 w-4 text-indigo-400" />
              <span>{photo.exif.cameraModel}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {photo.exif.lensModel}
            </div>

            <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
              {[
                { label: 'Aperture', val: photo.exif.aperture },
                { label: 'Shutter', val: photo.exif.shutterSpeed },
                { label: 'ISO', val: `ISO ${photo.exif.iso}` },
                { label: 'Focal', val: photo.exif.focalLength },
              ].map((spec) => (
                <div
                  key={spec.label}
                  className="rounded-lg bg-white/[0.05] px-1.5 py-1.5"
                >
                  <div className="im-mono text-[11px] font-semibold text-white">
                    {spec.val}
                  </div>
                  <div className="text-[9px] uppercase text-slate-400">
                    {spec.label}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-2 text-[11px] text-slate-400">
              <span className="im-mono">
                {photo.exif.width} × {photo.exif.height}
              </span>
              <span className="im-mono">
                {formatBytes(photo.exif.fileSizeBytes)} ·{' '}
                {photo.exif.mimeType.replace('image/', '').toUpperCase()}
              </span>
            </div>
          </div>

          {/* Dominant Color Palette Swatches */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              <Sliders className="h-3 w-3" />
              <span>Color Palette</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {photo.palette.slice(0, 5).map((hex, i) => (
                <div key={`${hex}-${i}`} className="space-y-1 text-center">
                  <div
                    className="h-7 w-full rounded-md border border-white/15"
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                  <div className="im-mono text-[9px] text-slate-400">{hex}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Location & GPS */}
          <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center gap-1.5 font-semibold text-slate-200">
              <MapPin className="h-3.5 w-3.5 text-indigo-400" />
              <span>
                {photo.location.city}, {photo.location.country}
              </span>
            </div>
            <div className="im-mono text-[11px] text-slate-400">
              {photo.location.coordinates
                ? formatCoordinates(
                    photo.location.coordinates.latitude,
                    photo.location.coordinates.longitude,
                  )
                : 'No GPS coordinates stored'}
            </div>
            <div className="text-[10px] text-emerald-400/90">
              Exact GPS is stripped before on-device AI curation and default backups.
            </div>
          </div>

          {/* People & Albums */}
          {taggedPeople.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Users className="h-3 w-3" />
                <span>People</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {taggedPeople.map((person) => (
                  <span
                    key={person.id}
                    className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                  >
                    {person.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {memberAlbums.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Appears in Albums
              </div>
              <div className="flex flex-wrap gap-1.5">
                {memberAlbums.map((album) => (
                  <span
                    key={album.id}
                    className="rounded-full bg-indigo-500/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200"
                  >
                    {album.title}
                  </span>
                ))}
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
};
