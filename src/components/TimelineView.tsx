import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  Check,
  FolderPlus,
  Heart,
  ImagePlus,
  MapPin,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildTimelineScrubber,
  groupPhotosByDate,
} from '@/core/library';
import type {
  PersonCluster,
  PhotoAlbum,
  PhotoAsset,
  PhotoStatusFilter,
} from '@/core/types';

interface TimelineViewProps {
  readonly photos: readonly PhotoAsset[];
  readonly allPhotosCount: number;
  readonly favoritesCount: number;
  readonly archivedCount: number;
  readonly trashCount: number;
  readonly albums: readonly PhotoAlbum[];
  readonly activePerson: PersonCluster | null;
  readonly statusFilter: PhotoStatusFilter;
  readonly searchQuery: string;
  readonly selectedIds: ReadonlySet<string>;
  readonly uploading: boolean;
  readonly uploadNotice: string | null;
  readonly onChangeStatusFilter: (status: PhotoStatusFilter) => void;
  readonly onClearPersonFilter: () => void;
  readonly onOpenLightbox: (photoId: string) => void;
  readonly onToggleSelect: (photoId: string) => void;
  readonly onClearSelection: () => void;
  readonly onToggleFavorite: (photoId: string) => void;
  readonly onBatchFavorite: (ids: readonly string[]) => void;
  readonly onBatchArchive: (ids: readonly string[], archived: boolean) => void;
  readonly onBatchTrash: (ids: readonly string[], trashed: boolean) => void;
  readonly onBatchAddToAlbum: (ids: readonly string[], albumId: string) => void;
  readonly onCreateAlbumWithSelection: (title: string, ids: readonly string[]) => void;
  readonly onUploadFiles: (files: FileList | readonly File[]) => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  photos,
  allPhotosCount,
  favoritesCount,
  archivedCount,
  trashCount,
  albums,
  activePerson,
  statusFilter,
  searchQuery,
  selectedIds,
  uploading,
  uploadNotice,
  onChangeStatusFilter,
  onClearPersonFilter,
  onOpenLightbox,
  onToggleSelect,
  onClearSelection,
  onToggleFavorite,
  onBatchFavorite,
  onBatchArchive,
  onBatchTrash,
  onBatchAddToAlbum,
  onCreateAlbumWithSelection,
  onUploadFiles,
}) => {
  const [dragOver, setDragOver] = useState(false);
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const groups = useMemo(() => groupPhotosByDate(photos), [photos]);
  const scrubberYears = useMemo(() => buildTimelineScrubber(groups), [groups]);

  const selectedList = useMemo(() => Array.from(selectedIds), [selectedIds]);

  const scrollToGroup = (key: string) => {
    setActiveGroupKey(key);
    const el = sectionRefs.current[key];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      onUploadFiles(files);
    }
  };

  const statusTabs: {
    readonly id: PhotoStatusFilter;
    readonly label: string;
    readonly count: number;
  }[] = [
    { id: 'all', label: 'Timeline', count: allPhotosCount },
    { id: 'favorites', label: 'Favorites', count: favoritesCount },
    { id: 'archived', label: 'Archive', count: archivedCount },
    { id: 'trash', label: 'Trash', count: trashCount },
  ];

  return (
    <div
      className="relative flex flex-1 gap-5"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag-and-Drop Overlay */}
      {dragOver && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm"
          style={{ backgroundColor: 'rgba(17, 20, 39, 0.56)' }}
        >
          <div
            className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-10 py-8 text-center shadow-2xl"
            style={{
              backgroundColor: 'var(--im-surface)',
              borderColor: 'var(--im-accent)',
            }}
          >
            <Upload className="h-10 w-10" style={{ color: 'var(--im-accent)' }} />
            <div className="text-base font-semibold">Drop local photos to import into Immich</div>
            <p className="text-xs" style={{ color: 'var(--im-text-muted)' }}>
              JPEG EXIF metadata, dimensions &amp; color palettes are extracted 100% on-device.
            </p>
          </div>
        </div>
      )}

      {/* Main Chronological Gallery Column */}
      <div className="min-w-0 flex-1 space-y-5">
        {/* Filter Strip + Selection Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeStatusFilter(tab.id)}
                  data-testid={`im-filter-${tab.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--im-accent)',
                          borderColor: 'var(--im-accent)',
                          color: '#ffffff',
                        }
                      : {
                          backgroundColor: 'var(--im-surface)',
                          borderColor: 'var(--im-border)',
                          color: 'var(--im-text-muted)',
                        }
                  }
                >
                  <span>{tab.label}</span>
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px]"
                    style={
                      active
                        ? { backgroundColor: 'rgba(255,255,255,0.2)', color: '#ffffff' }
                        : {
                            backgroundColor: 'var(--im-surface-muted)',
                            color: 'var(--im-text-subtle)',
                          }
                    }
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}

            {activePerson && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold"
                style={{
                  borderColor: 'var(--im-accent-border)',
                  backgroundColor: 'var(--im-accent-soft)',
                  color: 'var(--im-accent)',
                }}
              >
                <span>Person: {activePerson.name}</span>
                <button
                  type="button"
                  onClick={onClearPersonFilter}
                  aria-label="Clear person filter"
                  className="rounded-full p-0.5 hover:opacity-75"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--im-text-subtle)' }}>
            {uploading && (
              <span className="font-medium" style={{ color: 'var(--im-accent)' }}>
                Reading local EXIF…
              </span>
            )}
            <span>
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
              {searchQuery.trim() ? ` matching “${searchQuery.trim()}”` : ''}
            </span>
          </div>
        </div>

        {/* Upload Notice Banner */}
        {uploadNotice && (
          <div
            className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              borderColor: 'var(--im-accent-border)',
              backgroundColor: 'var(--im-accent-soft)',
              color: 'var(--im-accent)',
            }}
          >
            <ImagePlus className="h-4 w-4 shrink-0" />
            <span>{uploadNotice}</span>
          </div>
        )}

        {/* Multi-Select Action Bar */}
        {selectedList.length > 0 && (
          <div
            data-testid="im-selection-bar"
            className="sticky top-[68px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 shadow-lg"
            style={{
              backgroundColor: 'var(--im-surface)',
              borderColor: 'var(--im-accent-border)',
            }}
          >
            <div className="flex items-center gap-2.5 text-xs font-semibold">
              <button
                type="button"
                onClick={onClearSelection}
                className="rounded-lg border p-1 transition hover:opacity-80"
                style={{ borderColor: 'var(--im-border-strong)' }}
                aria-label="Clear selected photos"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <span>{selectedList.length} selected</span>
            </div>

            <div className="relative flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAlbumPickerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-95"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add to Album</span>
              </button>

              <button
                type="button"
                onClick={() => onBatchFavorite(selectedList)}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                style={{ borderColor: 'var(--im-border-strong)' }}
              >
                <Heart className="h-3.5 w-3.5" />
                <span>Favorite</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onBatchArchive(selectedList, statusFilter !== 'archived')
                }
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                style={{ borderColor: 'var(--im-border-strong)' }}
              >
                <Archive className="h-3.5 w-3.5" />
                <span>{statusFilter === 'archived' ? 'Unarchive' : 'Archive'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onBatchTrash(selectedList, statusFilter !== 'trash')
                }
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  borderColor: 'var(--im-rose)',
                  color: 'var(--im-rose)',
                }}
              >
                {statusFilter === 'trash' ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Trash</span>
                  </>
                )}
              </button>

              {/* Album Assignment Popover */}
              {albumPickerOpen && (
                <div
                  className="absolute right-0 top-10 z-30 w-64 space-y-2 rounded-xl border p-3 shadow-xl"
                  style={{
                    backgroundColor: 'var(--im-surface)',
                    borderColor: 'var(--im-border-strong)',
                  }}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--im-text-subtle)' }}>
                    Add {selectedList.length} photo{selectedList.length === 1 ? '' : 's'} to Album
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {albums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => {
                          onBatchAddToAlbum(selectedList, album.id);
                          setAlbumPickerOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-[var(--im-surface-muted)]"
                      >
                        <span className="truncate font-medium">{album.title}</span>
                        <span className="text-[10px]" style={{ color: 'var(--im-text-subtle)' }}>
                          {album.photoIds.length}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="border-t pt-2" style={{ borderColor: 'var(--im-border)' }}>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newAlbumTitle}
                        onChange={(e) => setNewAlbumTitle(e.target.value)}
                        placeholder="New album name..."
                        className="im-input flex-1 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!newAlbumTitle.trim()}
                        onClick={() => {
                          if (!newAlbumTitle.trim()) return;
                          onCreateAlbumWithSelection(
                            newAlbumTitle.trim(),
                            selectedList,
                          );
                          setNewAlbumTitle('');
                          setAlbumPickerOpen(false);
                        }}
                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                        style={{ backgroundColor: 'var(--im-accent)' }}
                      >
                        Create
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Chronological Date-Grouped Masonry Photo Timeline */}
        {groups.length === 0 ? (
          <div className="im-card flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <Camera className="h-10 w-10" style={{ color: 'var(--im-text-subtle)' }} />
            <div className="text-sm font-semibold">No photos match this view</div>
            <p className="max-w-sm text-xs" style={{ color: 'var(--im-text-muted)' }}>
              Try clearing your search filter, switching timeline sections, or dragging local JPEG/PNG photos onto this gallery.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {groups.map((group) => (
              <section
                key={group.key}
                ref={(el) => {
                  sectionRefs.current[group.key] = el;
                }}
                data-timeline-group={group.key}
                className="space-y-3 scroll-mt-24"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="text-base font-bold tracking-tight">
                      {group.label}
                    </h2>
                    <span
                      className="inline-flex items-center gap-1 text-xs"
                      style={{ color: 'var(--im-text-subtle)' }}
                    >
                      <MapPin className="h-3 w-3" />
                      {group.locationHint}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium" style={{ color: 'var(--im-text-subtle)' }}>
                    {group.photos.length} {group.photos.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                {/* Responsive Masonry-Feel Gallery Grid */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.photos.map((photo) => {
                    const isSelected = selectedIds.has(photo.id);
                    const aspectClass =
                      photo.aspect === 'portrait'
                        ? 'aspect-[4/5]'
                        : photo.aspect === 'wide'
                          ? 'aspect-[16/10] sm:col-span-2 lg:col-span-2'
                          : 'aspect-[4/3]';

                    return (
                      <article
                        key={photo.id}
                        data-testid={`im-photo-card-${photo.id}`}
                        className={`im-photo-tile group relative overflow-hidden rounded-2xl border shadow-sm ${aspectClass}`}
                        style={{
                          borderColor: isSelected
                            ? 'var(--im-accent)'
                            : 'var(--im-border)',
                          boxShadow: isSelected
                            ? '0 0 0 2px var(--im-accent)'
                            : undefined,
                          backgroundColor: 'var(--im-surface-muted)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenLightbox(photo.id)}
                          className="block h-full w-full cursor-pointer text-left focus:outline-none"
                          aria-label={`Open ${photo.title} in lightbox`}
                        >
                          <img
                            src={photo.imageUrl}
                            alt={photo.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                          />
                        </button>

                        {/* Top Controls Overlay (Multi-Select + Favorite) */}
                        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleSelect(photo.id);
                            }}
                            aria-label={
                              isSelected
                                ? `Deselect ${photo.title}`
                                : `Select ${photo.title}`
                            }
                            className={`pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border transition ${
                              isSelected
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                            style={
                              isSelected
                                ? {
                                    backgroundColor: 'var(--im-accent)',
                                    borderColor: '#ffffff',
                                    color: '#ffffff',
                                  }
                                : {
                                    backgroundColor: 'rgba(15, 23, 42, 0.55)',
                                    borderColor: 'rgba(255, 255, 255, 0.7)',
                                    color: '#ffffff',
                                  }
                            }
                          >
                            {isSelected && <Check className="h-3.5 w-3.5" />}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(photo.id);
                            }}
                            aria-label={
                              photo.favorite
                                ? `Remove ${photo.title} from favorites`
                                : `Mark ${photo.title} as favorite`
                            }
                            className={`pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full transition ${
                              photo.favorite
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                            style={{
                              backgroundColor: 'rgba(15, 23, 42, 0.58)',
                              color: photo.favorite ? '#fb7185' : '#ffffff',
                            }}
                          >
                            <Heart
                              className="h-3.5 w-3.5"
                              fill={photo.favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>

                        {/* Bottom Metadata Glass Bar */}
                        <div
                          className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3.5 pb-3 pt-10 text-white"
                        >
                          <div className="flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold leading-tight">
                                {photo.title}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/80">
                                <span className="truncate">
                                  {photo.location.city}, {photo.location.country}
                                </span>
                                <span>·</span>
                                <span className="im-mono shrink-0 text-[10px] text-white/75">
                                  {photo.exif.aperture} {photo.exif.shutterSpeed}
                                </span>
                              </div>
                            </div>
                            <span className="im-mono hidden shrink-0 rounded bg-white/15 px-1.5 py-0.5 text-[10px] backdrop-blur-sm sm:inline">
                              {photo.exif.cameraModel}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Year / Month Timeline Scrubber Rail */}
      {scrubberYears.length > 0 && (
        <aside
          aria-label="Chronological timeline scrubber"
          className="sticky top-24 hidden h-fit w-20 shrink-0 flex-col items-end gap-3 self-start py-1 md:flex"
        >
          <div
            className="text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--im-text-subtle)' }}
          >
            Jump
          </div>
          {scrubberYears.map((yr) => (
            <div key={yr.year} className="flex flex-col items-end gap-1">
              <span className="im-mono text-xs font-bold">{yr.year}</span>
              <div className="flex flex-col items-end gap-0.5">
                {yr.months.map((m) => {
                  const isActive = activeGroupKey === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => scrollToGroup(m.key)}
                      className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition hover:bg-[var(--im-accent-soft)]"
                      style={
                        isActive
                          ? {
                              color: 'var(--im-accent)',
                              backgroundColor: 'var(--im-accent-soft)',
                              fontWeight: 700,
                            }
                          : { color: 'var(--im-text-subtle)' }
                      }
                    >
                      <span>{m.shortLabel}</span>
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: isActive
                            ? 'var(--im-accent)'
                            : 'var(--im-border-strong)',
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>
      )}
    </div>
  );
};
