import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Images,
  Layers,
  Moon,
  Search,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { AlbumsLibraryView } from '@/components/AlbumsLibraryView';
import { CuratorDrawer } from '@/components/CuratorDrawer';
import { ImmichLogo } from '@/components/ImmichLogo';
import { LightboxModal } from '@/components/LightboxModal';
import { TimelineView } from '@/components/TimelineView';
import { ingestLocalImageFile } from '@/core/exif';
import {
  exportImmichLibraryJson,
  filterPhotos,
  formatBytes,
  mergeImportedLibrary,
  parseImmichLibraryJson,
} from '@/core/library';
import { loadLibraryState, saveLibraryState } from '@/core/storage';
import type {
  ImmichLibraryState,
  PhotoAlbum,
  PhotoStatusFilter,
} from '@/core/types';
import { attachImmichLibraryProvider } from '@/nimi/library-provider';
import {
  attachPassiveNimiLifecycle,
  type RequireRuntimeFn,
} from '@/nimi/runtime';

type ActiveSection = 'photos' | 'albums';

export interface AppProps {
  readonly initialState?: ImmichLibraryState;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const App: React.FC<AppProps> = ({ initialState, requireRuntimeFn }) => {
  const [state, setState] = useState<ImmichLibraryState>(
    () => initialState ?? loadLibraryState(),
  );
  const [activeSection, setActiveSection] = useState<ActiveSection>('photos');
  const [statusFilter, setStatusFilter] = useState<PhotoStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [personFilterId, setPersonFilterId] = useState<string | null>(null);
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [curatorOpen, setCuratorOpen] = useState(false);
  const [themeOverride, setThemeOverride] = useState<'auto' | 'light' | 'dark'>(
    'auto',
  );
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<{
    readonly type: 'ok' | 'error';
    readonly message: string;
  } | null>(null);

  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const stateRef = useRef<ImmichLibraryState>(state);
  stateRef.current = state;

  // Persist local photo library state to localStorage
  useEffect(() => {
    saveLibraryState(state);
  }, [state]);

  // Honor `surface_tone: auto` unless user toggles light/dark explicitly
  useEffect(() => {
    const root = document.documentElement;
    if (themeOverride === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeOverride);
    }
  }, [themeOverride]);

  // Passive Nimi v2 lifecycle & privacy-safe cross-app integration provider.
  // NEVER calls requireNimiRuntime on boot; retains all local data across transient disconnects.
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle();
    const detachProvider = attachImmichLibraryProvider({
      reader: {
        readState: () => stateRef.current,
      },
    });
    return () => {
      detachLifecycle();
      detachProvider();
    };
  }, []);

  const filteredPhotos = useMemo(
    () =>
      filterPhotos(state.photos, {
        search: searchQuery,
        status: statusFilter,
        personId: personFilterId,
        albums: state.albums,
        people: state.people,
      }),
    [state.photos, state.albums, state.people, searchQuery, statusFilter, personFilterId],
  );

  const activePerson = useMemo(
    () =>
      personFilterId
        ? state.people.find((p) => p.id === personFilterId) ?? null
        : null,
    [state.people, personFilterId],
  );

  const counts = useMemo(() => {
    let active = 0;
    let favorites = 0;
    let archived = 0;
    let trash = 0;
    let totalBytes = 0;
    for (const p of state.photos) {
      totalBytes += p.exif.fileSizeBytes;
      if (p.trashed) {
        trash += 1;
      } else if (p.archived) {
        archived += 1;
      } else {
        active += 1;
      }
      if (!p.trashed && p.favorite) favorites += 1;
    }
    return { active, favorites, archived, trash, totalBytes };
  }, [state.photos]);

  const lightboxIndex = useMemo(
    () =>
      lightboxPhotoId
        ? filteredPhotos.findIndex((p) => p.id === lightboxPhotoId)
        : -1,
    [filteredPhotos, lightboxPhotoId],
  );

  const lightboxPhoto = useMemo(() => {
    if (!lightboxPhotoId) return null;
    return (
      filteredPhotos[lightboxIndex] ??
      state.photos.find((p) => p.id === lightboxPhotoId) ??
      null
    );
  }, [filteredPhotos, lightboxIndex, lightboxPhotoId, state.photos]);

  const handleUploadFiles = async (files: FileList | readonly File[]) => {
    const imageFiles = Array.from(files).filter(
      (f) => !f.type || f.type.startsWith('image/'),
    );
    if (imageFiles.length === 0) return;

    setUploading(true);
    setUploadNotice(null);
    try {
      const imported = await Promise.all(
        imageFiles.map((file) => ingestLocalImageFile(file)),
      );
      setState((prev) => ({
        ...prev,
        photos: [...imported, ...prev.photos],
      }));
      setActiveSection('photos');
      setStatusFilter('all');
      setUploadNotice(
        `Added ${imported.length} local ${imported.length === 1 ? 'photo' : 'photos'} with client-side EXIF & dimension extraction.`,
      );
    } catch {
      setUploadNotice('Unable to import one or more selected image files.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleFavorite = (photoId: string) => {
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        p.id === photoId ? { ...p, favorite: !p.favorite } : p,
      ),
    }));
  };

  const handleToggleArchive = (photoId: string) => {
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        p.id === photoId ? { ...p, archived: !p.archived, trashed: false } : p,
      ),
    }));
  };

  const handleToggleTrash = (photoId: string) => {
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        p.id === photoId ? { ...p, trashed: !p.trashed } : p,
      ),
    }));
  };

  const handleUpdateCaptionAndTags = (
    photoId: string,
    caption: string,
    tags: readonly string[],
  ) => {
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        p.id === photoId ? { ...p, caption, tags: [...tags] } : p,
      ),
    }));
  };

  const handleToggleSelect = (photoId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) {
        next.delete(photoId);
      } else {
        next.add(photoId);
      }
      return next;
    });
  };

  const handleBatchFavorite = (ids: readonly string[]) => {
    const idSet = new Set(ids);
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        idSet.has(p.id) ? { ...p, favorite: true } : p,
      ),
    }));
    setSelectedIds(new Set());
  };

  const handleBatchArchive = (ids: readonly string[], archived: boolean) => {
    const idSet = new Set(ids);
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        idSet.has(p.id) ? { ...p, archived, trashed: false } : p,
      ),
    }));
    setSelectedIds(new Set());
  };

  const handleBatchTrash = (ids: readonly string[], trashed: boolean) => {
    const idSet = new Set(ids);
    setState((prev) => ({
      ...prev,
      photos: prev.photos.map((p) =>
        idSet.has(p.id) ? { ...p, trashed } : p,
      ),
    }));
    setSelectedIds(new Set());
  };

  const handleAddPhotosToAlbum = (
    photoIds: readonly string[],
    albumId: string,
  ) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      albums: prev.albums.map((album) => {
        if (album.id !== albumId) return album;
        const merged = Array.from(new Set([...album.photoIds, ...photoIds]));
        return { ...album, photoIds: merged, updatedAt: nowIso };
      }),
    }));
    setSelectedIds(new Set());
  };

  const handleCreateAlbum = (
    title: string,
    description: string,
    photoIds: readonly string[] = [],
  ) => {
    const nowIso = new Date().toISOString();
    const album: PhotoAlbum = {
      id: `album-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      description,
      photoIds: [...photoIds],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setState((prev) => ({
      ...prev,
      albums: [album, ...prev.albums],
    }));
    setSelectedIds(new Set());
  };

  const handleDeleteAlbum = (albumId: string) => {
    setState((prev) => ({
      ...prev,
      albums: prev.albums.filter((a) => a.id !== albumId),
    }));
  };

  const handleRemovePhotoFromAlbum = (albumId: string, photoId: string) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      albums: prev.albums.map((a) =>
        a.id === albumId
          ? {
              ...a,
              photoIds: a.photoIds.filter((id) => id !== photoId),
              updatedAt: nowIso,
            }
          : a,
      ),
    }));
  };

  const handleRenamePerson = (personId: string, newName: string) => {
    const initials =
      newName
        .split(/\s+/u)
        .map((w) => w[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'IM';
    setState((prev) => ({
      ...prev,
      people: prev.people.map((person) =>
        person.id === personId
          ? { ...person, name: newName, avatarInitials: initials }
          : person,
      ),
    }));
  };

  const handleSaveCuratedAlbum = (
    album: PhotoAlbum,
    captionUpdates: Readonly<Record<string, string>>,
  ) => {
    setState((prev) => ({
      ...prev,
      albums: [album, ...prev.albums],
      photos: prev.photos.map((photo) =>
        captionUpdates[photo.id]
          ? { ...photo, caption: captionUpdates[photo.id] }
          : photo,
      ),
    }));
  };

  const handleExportLibrary = () => {
    const json = exportImmichLibraryJson(state, {
      stripGps: state.preferences.stripGpsOnExport,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `immich-backup-${new Date().toISOString().slice(0, 10)}.immich-library.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setImportNotice({
      type: 'ok',
      message: state.preferences.stripGpsOnExport
        ? `Exported .immich-library.json (${state.photos.length} photos, ${state.albums.length} albums) with exact GPS coordinates stripped.`
        : `Exported .immich-library.json (${state.photos.length} photos, ${state.albums.length} albums) with full EXIF metadata.`,
    });
  };

  const handleImportLibraryText = (jsonText: string) => {
    try {
      const parsed = parseImmichLibraryJson(jsonText);
      const result = mergeImportedLibrary(state, parsed);
      setState(result.nextState);
      setImportNotice({
        type: 'ok',
        message: `Imported ${result.addedPhotos} new & ${result.updatedPhotos} updated photos plus ${result.addedAlbums} new albums${parsed.gpsStripped ? ' (GPS-stripped archive)' : ''}.`,
      });
    } catch (cause) {
      setImportNotice({
        type: 'error',
        message:
          cause instanceof Error
            ? cause.message
            : 'Unable to parse .immich-library.json backup.',
      });
    }
  };

  const toggleTheme = () => {
    setThemeOverride((prev) => {
      if (prev === 'auto') return 'dark';
      if (prev === 'dark') return 'light';
      return 'auto';
    });
  };

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--im-bg)', color: 'var(--im-text)' }}
    >
      {/* Clean Immich Top Bar — Zero permanent Nimi status bars or login cards */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--im-border)',
          backgroundColor:
            'color-mix(in srgb, var(--im-surface) 92%, transparent)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Authentic Immich Brand Identity */}
          <div className="flex items-center gap-2.5">
            <ImmichLogo size={30} />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight">
                  immich
                </span>
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--im-accent-soft)',
                    color: 'var(--im-accent)',
                  }}
                >
                  Local Library
                </span>
              </div>
              <p
                className="hidden text-[11px] sm:block"
                style={{ color: 'var(--im-text-subtle)' }}
              >
                Self-hosted local photo &amp; memory studio ·{' '}
                {formatBytes(counts.totalBytes)} indexed
              </p>
            </div>
          </div>

          {/* Primary Navigation Tabs */}
          <nav
            aria-label="Primary library views"
            className="flex items-center gap-1 rounded-xl border p-1"
            style={{
              borderColor: 'var(--im-border)',
              backgroundColor: 'var(--im-surface-muted)',
            }}
          >
            <button
              type="button"
              data-testid="im-nav-photos"
              onClick={() => setActiveSection('photos')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeSection === 'photos'
                  ? { backgroundColor: 'var(--im-accent)', color: '#ffffff' }
                  : { color: 'var(--im-text-muted)' }
              }
            >
              <Images className="h-3.5 w-3.5" />
              <span>Photos</span>
            </button>

            <button
              type="button"
              data-testid="im-nav-albums"
              onClick={() => {
                setActiveSection('albums');
                setActiveAlbumId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeSection === 'albums'
                  ? { backgroundColor: 'var(--im-accent)', color: '#ffffff' }
                  : { color: 'var(--im-text-muted)' }
              }
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Albums</span>
              <span
                data-testid="im-album-count"
                className="im-mono rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                style={
                  activeSection === 'albums'
                    ? { backgroundColor: 'rgba(255,255,255,0.22)', color: '#ffffff' }
                    : {
                        backgroundColor: 'var(--im-accent-soft)',
                        color: 'var(--im-accent)',
                      }
                }
              >
                {state.albums.length}
              </span>
            </button>
          </nav>

          {/* Instant Search Input */}
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--im-text-subtle)' }}
            />
            <input
              type="search"
              data-testid="im-search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeSection !== 'photos' && e.target.value.trim()) {
                  setActiveSection('photos');
                }
              }}
              placeholder="Search city, camera, tag, caption..."
              aria-label="Search local photos by location, camera, tag, or caption"
              className="im-input w-full py-1.5 pl-8 pr-7 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Right Action Controls: Upload, Theme Toggle, On-Demand Curator */}
          <div className="flex items-center gap-2">
            <input
              ref={fileUploadRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                if (e.target.files) void handleUploadFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileUploadRef.current?.click()}
              data-testid="im-upload-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--im-surface-muted)]"
              style={{ borderColor: 'var(--im-border-strong)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Upload</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch theme (current: ${themeOverride})`}
              title={`Theme: ${themeOverride}`}
              className="rounded-lg border p-1.5 transition hover:bg-[var(--im-surface-muted)]"
              style={{ borderColor: 'var(--im-border-strong)' }}
            >
              {themeOverride === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              data-testid="im-open-ai-btn"
              onClick={() => setCuratorOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Album Curator</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6">
        {activeSection === 'photos' ? (
          <TimelineView
            photos={filteredPhotos}
            allPhotosCount={counts.active}
            favoritesCount={counts.favorites}
            archivedCount={counts.archived}
            trashCount={counts.trash}
            albums={state.albums}
            activePerson={activePerson}
            statusFilter={statusFilter}
            searchQuery={searchQuery}
            selectedIds={selectedIds}
            uploading={uploading}
            uploadNotice={uploadNotice}
            onChangeStatusFilter={setStatusFilter}
            onClearPersonFilter={() => setPersonFilterId(null)}
            onOpenLightbox={(photoId) => setLightboxPhotoId(photoId)}
            onToggleSelect={handleToggleSelect}
            onClearSelection={() => setSelectedIds(new Set())}
            onToggleFavorite={handleToggleFavorite}
            onBatchFavorite={handleBatchFavorite}
            onBatchArchive={handleBatchArchive}
            onBatchTrash={handleBatchTrash}
            onBatchAddToAlbum={handleAddPhotosToAlbum}
            onCreateAlbumWithSelection={(title, ids) =>
              handleCreateAlbum(title, 'Created from timeline selection', ids)
            }
            onUploadFiles={(files) => void handleUploadFiles(files)}
          />
        ) : (
          <AlbumsLibraryView
            state={state}
            activeAlbumId={activeAlbumId}
            importNotice={importNotice}
            onSelectAlbum={setActiveAlbumId}
            onCreateAlbum={(title, desc) => handleCreateAlbum(title, desc, [])}
            onDeleteAlbum={handleDeleteAlbum}
            onRemovePhotoFromAlbum={handleRemovePhotoFromAlbum}
            onRenamePerson={handleRenamePerson}
            onFilterByPerson={(personId) => {
              setPersonFilterId(personId);
              setStatusFilter('all');
              setActiveSection('photos');
            }}
            onOpenLightbox={(photoId) => setLightboxPhotoId(photoId)}
            onToggleStripGpsOnExport={(stripGps) =>
              setState((prev) => ({
                ...prev,
                preferences: { ...prev.preferences, stripGpsOnExport: stripGps },
              }))
            }
            onExportLibrary={handleExportLibrary}
            onImportLibraryText={handleImportLibraryText}
          />
        )}
      </main>

      {/* Full-Screen Lightbox & EXIF Inspector */}
      <LightboxModal
        photo={lightboxPhoto}
        hasPrev={lightboxIndex > 0}
        hasNext={
          lightboxIndex !== -1 && lightboxIndex < filteredPhotos.length - 1
        }
        albums={state.albums}
        people={state.people}
        onClose={() => setLightboxPhotoId(null)}
        onPrev={() => {
          if (lightboxIndex > 0) {
            setLightboxPhotoId(filteredPhotos[lightboxIndex - 1].id);
          }
        }}
        onNext={() => {
          if (
            lightboxIndex !== -1 &&
            lightboxIndex < filteredPhotos.length - 1
          ) {
            setLightboxPhotoId(filteredPhotos[lightboxIndex + 1].id);
          }
        }}
        onToggleFavorite={handleToggleFavorite}
        onToggleArchive={handleToggleArchive}
        onToggleTrash={handleToggleTrash}
        onAddToAlbum={(photoId, albumId) =>
          handleAddPhotosToAlbum([photoId], albumId)
        }
        onUpdateCaptionAndTags={handleUpdateCaptionAndTags}
      />

      {/* On-Demand Local-Only Album Curator & Memory Captioner Drawer */}
      <CuratorDrawer
        open={curatorOpen}
        state={state}
        onClose={() => setCuratorOpen(false)}
        onSaveCuratedAlbum={handleSaveCuratedAlbum}
        onOpenSavedAlbum={(albumId) => {
          setActiveSection('albums');
          setActiveAlbumId(albumId);
        }}
        requireRuntimeFn={requireRuntimeFn}
      />
    </div>
  );
};
