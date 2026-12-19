import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  Edit3,
  FolderPlus,
  Globe,
  Images,
  MapPin,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { buildMapPinClusters, formatPhotoDate } from '@/core/library';
import { getPersonAvatarUri } from '@/core/scenes';
import type {
  ImmichLibraryState,
  PersonCluster,
  PhotoAlbum,
  PhotoAsset,
} from '@/core/types';

interface AlbumsLibraryViewProps {
  readonly state: ImmichLibraryState;
  readonly activeAlbumId: string | null;
  readonly importNotice: { readonly type: 'ok' | 'error'; readonly message: string } | null;
  readonly onSelectAlbum: (albumId: string | null) => void;
  readonly onCreateAlbum: (title: string, description: string) => void;
  readonly onDeleteAlbum: (albumId: string) => void;
  readonly onRemovePhotoFromAlbum: (albumId: string, photoId: string) => void;
  readonly onRenamePerson: (personId: string, newName: string) => void;
  readonly onFilterByPerson: (personId: string) => void;
  readonly onOpenLightbox: (photoId: string) => void;
  readonly onToggleStripGpsOnExport: (stripGps: boolean) => void;
  readonly onExportLibrary: () => void;
  readonly onImportLibraryText: (jsonText: string) => void;
}

export const AlbumsLibraryView: React.FC<AlbumsLibraryViewProps> = ({
  state,
  activeAlbumId,
  importNotice,
  onSelectAlbum,
  onCreateAlbum,
  onDeleteAlbum,
  onRemovePhotoFromAlbum,
  onRenamePerson,
  onFilterByPerson,
  onOpenLightbox,
  onToggleStripGpsOnExport,
  onExportLibrary,
  onImportLibraryText,
}) => {
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [personNameDraft, setPersonNameDraft] = useState('');
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const photoById = useMemo(
    () => new Map<string, PhotoAsset>(state.photos.map((p) => [p.id, p])),
    [state.photos],
  );

  const mapClusters = useMemo(
    () => buildMapPinClusters(state.photos),
    [state.photos],
  );

  const selectedCluster = useMemo(
    () =>
      mapClusters.find((c) => c.id === selectedClusterId) ??
      mapClusters[0] ??
      null,
    [mapClusters, selectedClusterId],
  );

  const activeAlbum: PhotoAlbum | null = useMemo(
    () =>
      activeAlbumId
        ? state.albums.find((a) => a.id === activeAlbumId) ?? null
        : null,
    [state.albums, activeAlbumId],
  );

  const handleCreateAlbumSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onCreateAlbum(newTitle.trim(), newDesc.trim());
    setNewTitle('');
    setNewDesc('');
    setCreatingAlbum(false);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onImportLibraryText(String(reader.result ?? ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const startRename = (person: PersonCluster) => {
    setEditingPersonId(person.id);
    setPersonNameDraft(person.name);
  };

  const commitRename = (personId: string) => {
    if (personNameDraft.trim()) {
      onRenamePerson(personId, personNameDraft.trim());
    }
    setEditingPersonId(null);
  };

  // Album Detail View
  if (activeAlbum) {
    const albumPhotos = activeAlbum.photoIds
      .map((id) => photoById.get(id))
      .filter((p): p is PhotoAsset => p !== undefined && !p.trashed);

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectAlbum(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold transition hover:opacity-80"
              style={{ color: 'var(--im-accent)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Albums, People &amp; Map</span>
            </button>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight">
                {activeAlbum.title}
              </h2>
              {activeAlbum.curatedByAi && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--im-accent-soft)',
                    color: 'var(--im-accent)',
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  On-Device Curated
                </span>
              )}
            </div>
            {activeAlbum.description && (
              <p className="max-w-2xl text-xs" style={{ color: 'var(--im-text-muted)' }}>
                {activeAlbum.description}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onDeleteAlbum(activeAlbum.id);
              onSelectAlbum(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-80"
            style={{
              borderColor: 'var(--im-rose)',
              color: 'var(--im-rose)',
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Album</span>
          </button>
        </div>

        {albumPhotos.length === 0 ? (
          <div className="im-card py-14 text-center text-xs" style={{ color: 'var(--im-text-muted)' }}>
            This album has no photos yet. Select photos on the Timeline to add them here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {albumPhotos.map((photo) => (
              <article
                key={photo.id}
                className="im-card group overflow-hidden shadow-sm"
              >
                <div className="relative aspect-[4/3] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onOpenLightbox(photo.id)}
                    className="block h-full w-full cursor-pointer"
                  >
                    <img
                      src={photo.imageUrl}
                      alt={photo.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemovePhotoFromAlbum(activeAlbum.id, photo.id)}
                    aria-label={`Remove ${photo.title} from ${activeAlbum.title}`}
                    className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white opacity-0 transition group-hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="space-y-1 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-semibold">
                      {photo.title}
                    </h3>
                    <span className="shrink-0 text-[10px]" style={{ color: 'var(--im-text-subtle)' }}>
                      {formatPhotoDate(photo.takenAt)}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--im-text-muted)' }}>
                    {photo.caption || `${photo.location.city}, ${photo.location.country}`}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Section 1: Curated Albums */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Images className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
              <h2 className="text-base font-bold tracking-tight">Albums</h2>
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--im-accent-soft)',
                  color: 'var(--im-accent)',
                }}
              >
                {state.albums.length} collections
              </span>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--im-text-subtle)' }}>
              Organize memories into local albums or curate them on-device.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCreatingAlbum((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95"
            style={{ backgroundColor: 'var(--im-accent)' }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Create Album</span>
          </button>
        </div>

        {creatingAlbum && (
          <form
            onSubmit={handleCreateAlbumSubmit}
            className="im-card flex flex-wrap items-end gap-3 p-4"
          >
            <div className="min-w-[180px] flex-1 space-y-1">
              <label className="text-[11px] font-semibold" htmlFor="im-new-album-title">
                Album Title
              </label>
              <input
                id="im-new-album-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Summer Coastline"
                className="im-input w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div className="min-w-[220px] flex-[2] space-y-1">
              <label className="text-[11px] font-semibold" htmlFor="im-new-album-desc">
                Description
              </label>
              <input
                id="im-new-album-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional story or memory summary"
                className="im-input w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                Save Album
              </button>
              <button
                type="button"
                onClick={() => setCreatingAlbum(false)}
                className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                style={{ borderColor: 'var(--im-border-strong)' }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {state.albums.map((album) => {
            const covers = album.photoIds
              .map((id) => photoById.get(id))
              .filter((p): p is PhotoAsset => p !== undefined && !p.trashed)
              .slice(0, 4);

            return (
              <button
                key={album.id}
                type="button"
                data-testid={`im-album-card-${album.id}`}
                onClick={() => onSelectAlbum(album.id)}
                className="im-card im-photo-tile group flex flex-col overflow-hidden text-left shadow-sm"
              >
                {/* Album Collage Cover */}
                <div
                  className="relative grid aspect-[4/3] w-full overflow-hidden"
                  style={{
                    backgroundColor: 'var(--im-surface-muted)',
                    gridTemplateColumns:
                      covers.length >= 2 ? 'repeat(2, 1fr)' : '1fr',
                    gridTemplateRows:
                      covers.length >= 3 ? 'repeat(2, 1fr)' : '1fr',
                    gap: '2px',
                  }}
                >
                  {covers.length === 0 ? (
                    <div className="flex items-center justify-center text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                      Empty Album
                    </div>
                  ) : (
                    covers.map((c) => (
                      <img
                        key={c.id}
                        src={c.imageUrl}
                        alt={c.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ))
                  )}
                  {album.curatedByAi && (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 backdrop-blur-sm">
                      <Sparkles className="h-2.5 w-2.5" />
                      Curated
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <div className="truncate text-sm font-semibold">
                      {album.title}
                    </div>
                    <p
                      className="mt-1 line-clamp-2 text-[11px] leading-relaxed"
                      style={{ color: 'var(--im-text-muted)' }}
                    >
                      {album.description || 'Local photo collection'}
                    </p>
                  </div>
                  <div
                    className="mt-2.5 flex items-center justify-between text-[11px] font-medium"
                    style={{ color: 'var(--im-text-subtle)' }}
                  >
                    <span>
                      {album.photoIds.length}{' '}
                      {album.photoIds.length === 1 ? 'item' : 'items'}
                    </span>
                    <span style={{ color: 'var(--im-accent)' }}>Open →</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: People Face-Cluster Cards */}
      <section className="space-y-3.5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
          <h2 className="text-base font-bold tracking-tight">People</h2>
          <span className="text-xs" style={{ color: 'var(--im-text-subtle)' }}>
            Client-side local groupings — click a name to filter or edit
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
          {state.people.map((person) => {
            const photoCount = state.photos.filter(
              (p) => !p.trashed && p.peopleIds.includes(person.id),
            ).length;
            const isEditing = editingPersonId === person.id;

            return (
              <div
                key={person.id}
                data-testid={`im-person-card-${person.id}`}
                className="im-card flex flex-col items-center gap-2.5 p-4 text-center"
              >
                <button
                  type="button"
                  onClick={() => onFilterByPerson(person.id)}
                  className="group relative rounded-full focus:outline-none"
                  title={`Filter timeline by ${person.name}`}
                >
                  <img
                    src={getPersonAvatarUri(
                      person.avatarInitials,
                      person.avatarColor,
                      person.avatarSeed,
                    )}
                    alt={person.name}
                    className="h-16 w-16 rounded-full border-2 transition group-hover:scale-105"
                    style={{ borderColor: 'var(--im-accent-border)' }}
                  />
                </button>

                {isEditing ? (
                  <div className="flex w-full items-center gap-1">
                    <input
                      type="text"
                      value={personNameDraft}
                      onChange={(e) => setPersonNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(person.id);
                        if (e.key === 'Escape') setEditingPersonId(null);
                      }}
                      aria-label={`Rename ${person.name}`}
                      className="im-input w-full px-2 py-1 text-center text-xs"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(person.id)}
                      aria-label="Save person name"
                      className="rounded-md p-1 text-white"
                      style={{ backgroundColor: 'var(--im-accent)' }}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="w-full space-y-0.5">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => onFilterByPerson(person.id)}
                        className="truncate text-xs font-semibold hover:underline"
                      >
                        {person.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(person)}
                        aria-label={`Edit name for ${person.name}`}
                        className="rounded p-0.5 opacity-60 transition hover:opacity-100"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--im-text-subtle)' }}>
                      {photoCount} {photoCount === 1 ? 'photo' : 'photos'}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: Interactive SVG World Photo Map */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
            <h2 className="text-base font-bold tracking-tight">
              Photo Map Clusters
            </h2>
            <span className="text-xs" style={{ color: 'var(--im-text-subtle)' }}>
              {mapClusters.length} geotagged regions rendered 100% offline
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="im-card overflow-hidden p-3 lg:col-span-2">
            <svg
              viewBox="0 0 1000 500"
              className="h-auto w-full rounded-xl"
              role="img"
              aria-label="Interactive world photo map showing geotagged pin clusters"
              style={{ backgroundColor: 'var(--im-map-ocean)' }}
            >
              {/* Latitude / Longitude Graticule */}
              <g
                stroke="var(--im-border)"
                strokeWidth="0.7"
                strokeDasharray="4 4"
                opacity="0.6"
              >
                <line x1="0" y1="125" x2="1000" y2="125" />
                <line x1="0" y1="250" x2="1000" y2="250" />
                <line x1="0" y1="375" x2="1000" y2="375" />
                <line x1="250" y1="0" x2="250" y2="500" />
                <line x1="500" y1="0" x2="500" y2="500" />
                <line x1="750" y1="0" x2="750" y2="500" />
              </g>

              {/* Stylized Equirectangular Continents */}
              <g
                fill="var(--im-map-land)"
                stroke="var(--im-map-land-stroke)"
                strokeWidth="1.2"
              >
                {/* North America */}
                <path d="M90 78 L255 68 L315 112 L292 178 L242 225 L196 250 L155 212 L115 162 Z" />
                {/* South America */}
                <path d="M258 265 L322 282 L352 345 L312 440 L276 432 L252 342 Z" />
                {/* Greenland & Iceland */}
                <path d="M352 40 L432 34 L424 88 L370 92 Z" />
                <ellipse cx="454" cy="72" rx="14" ry="7" />
                {/* Europe */}
                <path d="M468 78 L568 68 L584 128 L545 162 L472 162 L462 120 Z" />
                {/* Africa */}
                <path d="M466 178 L564 176 L612 248 L570 368 L522 385 L478 292 L456 228 Z" />
                {/* Asia */}
                <path d="M582 72 L845 78 L888 148 L825 225 L756 260 L664 242 L592 178 Z" />
                {/* Japan */}
                <path d="M862 132 L886 142 L878 175 L856 168 Z" />
                {/* Australia */}
                <path d="M775 318 L878 320 L890 385 L818 402 L768 368 Z" />
              </g>

              {/* Interactive Geotagged Photo Pin Clusters */}
              {mapClusters.map((cluster) => {
                const isSelected = selectedCluster?.id === cluster.id;
                const radius = Math.min(18, 9 + cluster.photos.length * 2.5);
                return (
                  <g
                    key={cluster.id}
                    transform={`translate(${cluster.x}, ${cluster.y})`}
                    onClick={() => setSelectedClusterId(cluster.id)}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`${cluster.label} (${cluster.photos.length} photos)`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedClusterId(cluster.id);
                      }
                    }}
                  >
                    {isSelected && (
                      <circle
                        r={radius + 8}
                        fill="var(--im-accent)"
                        opacity="0.26"
                      />
                    )}
                    <circle
                      r={radius}
                      fill={isSelected ? '#fa2921' : 'var(--im-accent)'}
                      stroke="#ffffff"
                      strokeWidth="2.4"
                    />
                    <text
                      y="4"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      {cluster.photos.length}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Selected Map Cluster Drawer */}
          <div className="im-card flex flex-col justify-between p-4">
            {selectedCluster ? (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <MapPin className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
                    <span>{selectedCluster.label}</span>
                  </div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                    {selectedCluster.country} · {selectedCluster.photos.length}{' '}
                    {selectedCluster.photos.length === 1 ? 'photo' : 'photos'}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {selectedCluster.photos.map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => onOpenLightbox(photo.id)}
                      className="group overflow-hidden rounded-xl border text-left"
                      style={{ borderColor: 'var(--im-border)' }}
                    >
                      <div className="aspect-[4/3] overflow-hidden">
                        <img
                          src={photo.imageUrl}
                          alt={photo.title}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      </div>
                      <div className="truncate px-2 py-1.5 text-[11px] font-medium">
                        {photo.title}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                No geotagged photos available.
              </div>
            )}

            <div
              className="mt-4 border-t pt-3 text-[11px]"
              style={{
                borderColor: 'var(--im-border)',
                color: 'var(--im-text-subtle)',
              }}
            >
              Click any pin on the offline SVG map to inspect memories captured in that region.
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Authentic .immich-library.json Backup Export & Import */}
      <section className="im-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" style={{ color: 'var(--im-green)' }} />
              <h2 className="text-sm font-bold">
                Local Library Backup (<code className="im-mono">.immich-library.json</code>)
              </h2>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--im-text-muted)' }}>
              Export or restore your local photo catalog, EXIF metadata, memory captions, albums, and people clusters as portable JSON. Keep GPS stripping enabled to scrub exact latitude &amp; longitude coordinates before sharing.
            </p>

            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={state.preferences.stripGpsOnExport}
                onChange={(e) => onToggleStripGpsOnExport(e.target.checked)}
                data-testid="im-strip-gps-toggle"
                className="h-4 w-4 rounded accent-[var(--im-accent)]"
              />
              <span>Strip exact GPS coordinates on export (Recommended for privacy)</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportLibrary}
              data-testid="im-export-library-btn"
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .immich-library.json</span>
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              data-testid="im-import-library-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition hover:bg-[var(--im-surface-muted)]"
              style={{ borderColor: 'var(--im-border-strong)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Backup JSON</span>
            </button>
          </div>
        </div>

        {importNotice && (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-xs font-medium"
            style={
              importNotice.type === 'ok'
                ? {
                    borderColor: 'var(--im-green)',
                    backgroundColor: 'var(--im-green-soft)',
                    color: 'var(--im-green)',
                  }
                : {
                    borderColor: 'var(--im-rose)',
                    backgroundColor: 'var(--im-rose-soft)',
                    color: 'var(--im-rose)',
                  }
            }
          >
            {importNotice.message}
          </div>
        )}
      </section>
    </div>
  );
};
