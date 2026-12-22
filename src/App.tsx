import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Images,
  Loader2,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  createImmichClient,
  type ImmichAlbum,
  type ImmichAsset,
  type ImmichMetadataSearchFilter,
} from '@/api/immich-client';
import { attachPassiveNimiLifecycle } from '@/nimi/runtime';
import type { SuggestedImmichSearch } from '@/nimi/photo-curator';
import type { ImmichHostConnectionInfo, ImmichReconnectHint } from '@/nimi-elements';
import { AddToAlbumModal, CreateAlbumModal } from './components/AlbumModals';
import { ConnectServerView } from './components/ConnectServerView';
import { ImmichLogo } from './components/ImmichLogo';
import { LightboxModal } from './components/LightboxModal';
import { PhotoCuratorDrawer } from './components/PhotoCuratorDrawer';

type NavSection = 'timeline' | 'favorites' | 'albums';
type SearchMode = 'metadata' | 'smart';
type ThemePreference = 'auto' | 'light' | 'dark';

interface DateGroup {
  readonly label: string;
  readonly dateKey: string;
  readonly items: readonly { readonly asset: ImmichAsset; readonly flatIndex: number }[];
}

function groupAssetsByDate(assets: readonly ImmichAsset[]): readonly DateGroup[] {
  const map = new Map<
    string,
    { label: string; items: { asset: ImmichAsset; flatIndex: number }[] }
  >();

  assets.forEach((asset, flatIndex) => {
    const rawDate =
      asset.exifInfo?.dateTimeOriginal || asset.localDateTime || asset.fileCreatedAt || '';
    const dateKey = rawDate.slice(0, 10) || 'unknown';
    let label = 'Undated';
    if (dateKey !== 'unknown') {
      const parsed = new Date(`${dateKey}T12:00:00Z`);
      label = Number.isNaN(parsed.getTime())
        ? dateKey
        : parsed.toLocaleDateString(undefined, {
            weekday: 'short',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          });
    }
    const existing = map.get(dateKey);
    if (existing) {
      existing.items.push({ asset, flatIndex });
    } else {
      map.set(dateKey, { label, items: [{ asset, flatIndex }] });
    }
  });

  return Array.from(map.entries()).map(([dateKey, group]) => ({
    dateKey,
    label: group.label,
    items: group.items,
  }));
}

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [connection, setConnection] = useState<ImmichHostConnectionInfo | null>(null);
  const [reconnectHint, setReconnectHint] = useState<ImmichReconnectHint | null>(null);
  const [sessionOnlyBannerDismissed, setSessionOnlyBannerDismissed] = useState(false);
  const [switchingServer, setSwitchingServer] = useState(false);

  const [section, setSection] = useState<NavSection>('timeline');
  const [theme, setTheme] = useState<ThemePreference>('auto');

  // Search state
  const [searchMode, setSearchMode] = useState<SearchMode>('metadata');
  const [smartQuery, setSmartQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [makeFilter, setMakeFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [takenAfter, setTakenAfter] = useState('');
  const [takenBefore, setTakenBefore] = useState('');
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Live server data
  const [assets, setAssets] = useState<readonly ImmichAsset[]>([]);
  const [assetsTotal, setAssetsTotal] = useState<number>(0);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [assetsError, setAssetsError] = useState<string | null>(null);

  const [albums, setAlbums] = useState<readonly ImmichAlbum[]>([]);
  const [loadingAlbums, setLoadingAlbums] = useState(false);
  const [albumsError, setAlbumsError] = useState<string | null>(null);
  const [activeAlbum, setActiveAlbum] = useState<ImmichAlbum | null>(null);
  const [loadingAlbumDetail, setLoadingAlbumDetail] = useState(false);

  // Selection, modals, lightbox, curator
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [addToAlbumIds, setAddToAlbumIds] = useState<readonly string[]>([]);
  const [curatorOpen, setCuratorOpen] = useState(false);
  const [nimiSessionResetNonce, setNimiSessionResetNonce] = useState(0);
  const nimiSessionEpochRef = useRef(0);
  const [toast, setToast] = useState<string | null>(null);

  const client = useMemo(
    () => (connection ? createImmichClient(connection.proxyBaseUrl) : null),
    [connection],
  );

  // Apply theme attribute
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
  }, [theme]);

  // Passive Nimi lifecycle listener (never prompts on startup, clears only Nimi AI state on sign-out/revoke/switch)
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      onAccountSessionCleared: () => {
        nimiSessionEpochRef.current += 1;
        setNimiSessionResetNonce((prev) => prev + 1);
      },
    });
  }, []);

  // Global Alt+I shortcut for Photo Curator drawer
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'i') {
        if (!connection || switchingServer) return;
        event.preventDefault();
        setCuratorOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connection, switchingServer]);

  // Load persisted connection from main process on mount
  useEffect(() => {
    let active = true;
    const loadSaved = async () => {
      try {
        const host = window.immichNimiHost;
        const [saved, hint] = await Promise.all([
          host?.getConnection() ?? Promise.resolve(null),
          host?.getReconnectHint ? host.getReconnectHint().catch(() => null) : Promise.resolve(null),
        ]);
        if (active) {
          setConnection(saved);
          setReconnectHint(saved ? null : hint);
        }
      } catch {
        if (active) {
          setConnection(null);
          setReconnectHint(null);
        }
      } finally {
        if (active) setBooting(false);
      }
    };
    void loadSaved();
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  const fetchAlbums = useCallback(async () => {
    if (!client) return;
    setLoadingAlbums(true);
    setAlbumsError(null);
    try {
      const list = await client.listAlbums();
      setAlbums(list);
    } catch (cause) {
      setAlbumsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingAlbums(false);
    }
  }, [client]);

  const buildCurrentMetadataFilter = useCallback(
    (page: number, override?: Partial<ImmichMetadataSearchFilter>): ImmichMetadataSearchFilter => ({
      page,
      size: 60,
      withExif: true,
      order: 'desc',
      ...(section === 'favorites' ? { isFavorite: true } : {}),
      ...(cityFilter.trim() ? { city: cityFilter.trim() } : {}),
      ...(countryFilter.trim() ? { country: countryFilter.trim() } : {}),
      ...(makeFilter.trim() ? { make: makeFilter.trim() } : {}),
      ...(modelFilter.trim() ? { model: modelFilter.trim() } : {}),
      ...(takenAfter.trim() ? { takenAfter: takenAfter.trim() } : {}),
      ...(takenBefore.trim() ? { takenBefore: takenBefore.trim() } : {}),
      ...override,
    }),
    [section, cityFilter, countryFilter, makeFilter, modelFilter, takenAfter, takenBefore],
  );

  const fetchAssets = useCallback(
    async (options: {
      readonly page?: number;
      readonly append?: boolean;
      readonly overrideMode?: SearchMode;
      readonly overrideSmartQuery?: string;
      readonly overrideMetadata?: Partial<ImmichMetadataSearchFilter>;
    } = {}) => {
      if (!client) return;
      const page = options.page ?? 1;
      const append = options.append ?? false;
      const activeMode = options.overrideMode ?? searchMode;
      const activeSmart = (options.overrideSmartQuery ?? smartQuery).trim();

      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingAssets(true);
        setAssetsError(null);
      }

      try {
        const response =
          activeMode === 'smart' && activeSmart
            ? await client.searchSmart({
                query: activeSmart,
                page,
                size: 60,
                withExif: true,
                ...(section === 'favorites' ? { isFavorite: true } : {}),
                ...(cityFilter.trim() ? { city: cityFilter.trim() } : {}),
                ...(countryFilter.trim() ? { country: countryFilter.trim() } : {}),
                ...(makeFilter.trim() ? { make: makeFilter.trim() } : {}),
                ...(modelFilter.trim() ? { model: modelFilter.trim() } : {}),
              })
            : await client.searchMetadata(
                buildCurrentMetadataFilter(page, options.overrideMetadata),
              );

        const nextItems = response.assets?.items ?? [];
        setAssets((prev) => (append ? [...prev, ...nextItems] : nextItems));
        setAssetsTotal(response.assets?.total ?? nextItems.length);
        setNextPage(response.assets?.nextPage ?? null);
      } catch (cause) {
        setAssetsError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoadingAssets(false);
        setLoadingMore(false);
      }
    },
    [
      client,
      searchMode,
      smartQuery,
      section,
      cityFilter,
      countryFilter,
      makeFilter,
      modelFilter,
      buildCurrentMetadataFilter,
    ],
  );

  // Initial load when connected or switching between Timeline and Favorites
  useEffect(() => {
    if (!client) return;
    void fetchAlbums();
  }, [client, fetchAlbums]);

  useEffect(() => {
    if (!client) return;
    if (section === 'timeline' || section === 'favorites') {
      setActiveAlbum(null);
      setSelectedIds(new Set());
      void fetchAssets({ page: 1, append: false });
    }
  }, [client, section]);

  const handleOpenAlbum = async (album: ImmichAlbum) => {
    if (!client) return;
    setLoadingAlbumDetail(true);
    setSelectedIds(new Set());
    try {
      const full = await client.getAlbum(album.id);
      setActiveAlbum(full);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Unable to load album details.');
    } finally {
      setLoadingAlbumDetail(false);
    }
  };

  const handleCreateAlbum = async (input: { albumName: string; description: string }) => {
    if (!client) return;
    const selectedList = Array.from(selectedIds);
    const created = await client.createAlbum({
      albumName: input.albumName,
      description: input.description,
      ...(selectedList.length > 0 ? { assetIds: selectedList } : {}),
    });
    setSelectedIds(new Set());
    await fetchAlbums();
    showToast(
      `Created album “${created.albumName}”${selectedList.length > 0 ? ` with ${selectedList.length} photo(s)` : ''}.`,
    );
  };

  const handleAddAssetsToAlbum = async (albumId: string) => {
    if (!client || addToAlbumIds.length === 0) return;
    const results = await client.addAssetsToAlbum(albumId, addToAlbumIds);
    const addedCount = results.filter((r) => r.success).length;
    setSelectedIds(new Set());
    await fetchAlbums();
    if (activeAlbum?.id === albumId) {
      const refreshed = await client.getAlbum(albumId);
      setActiveAlbum(refreshed);
    }
    const targetName = albums.find((a) => a.id === albumId)?.albumName ?? 'album';
    showToast(`Added ${addedCount} photo${addedCount === 1 ? '' : 's'} to “${targetName}”.`);
  };

  const handleDisconnect = async () => {
    await window.immichNimiHost?.disconnect();
    setConnection(null);
    setReconnectHint(null);
    setSessionOnlyBannerDismissed(false);
    setSwitchingServer(false);
    setAssets([]);
    setAssetsTotal(0);
    setNextPage(null);
    setAssetsError(null);
    setAlbums([]);
    setAlbumsError(null);
    setActiveAlbum(null);
    setSelectedIds(new Set());
    setLightboxIndex(null);
    setCuratorOpen(false);
  };

  const handleApplySuggestedSearch = (suggestion: SuggestedImmichSearch) => {
    setSection('timeline');
    setActiveAlbum(null);
    if (suggestion.mode === 'smart' && suggestion.smartQuery) {
      setSearchMode('smart');
      setSmartQuery(suggestion.smartQuery);
      void fetchAssets({
        page: 1,
        append: false,
        overrideMode: 'smart',
        overrideSmartQuery: suggestion.smartQuery,
      });
    } else if (suggestion.mode === 'metadata' && suggestion.metadataFilter) {
      const f = suggestion.metadataFilter;
      setSearchMode('metadata');
      setCityFilter(f.city ?? '');
      setCountryFilter(f.country ?? '');
      setMakeFilter(f.make ?? '');
      setModelFilter(f.model ?? '');
      setTakenAfter(f.takenAfter ?? '');
      setTakenBefore(f.takenBefore ?? '');
      setShowFilterBar(true);
      void fetchAssets({
        page: 1,
        append: false,
        overrideMode: 'metadata',
        overrideMetadata: f,
      });
    }
  };

  const clearFilters = () => {
    setSmartQuery('');
    setCityFilter('');
    setCountryFilter('');
    setMakeFilter('');
    setModelFilter('');
    setTakenAfter('');
    setTakenBefore('');
    if (client) {
      void fetchAssets({
        page: 1,
        append: false,
        overrideMode: 'metadata',
        overrideSmartQuery: '',
        overrideMetadata: {
          city: undefined,
          country: undefined,
          make: undefined,
          model: undefined,
          takenAfter: undefined,
          takenBefore: undefined,
        },
      });
    }
  };

  const toggleAssetSelected = (assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        next.add(assetId);
      }
      return next;
    });
  };

  const visibleAssets: readonly ImmichAsset[] =
    section === 'albums' && activeAlbum ? (activeAlbum.assets ?? []) : assets;

  const groupedVisibleAssets = useMemo(() => groupAssetsByDate(visibleAssets), [visibleAssets]);

  const hasActiveFilters = Boolean(
    smartQuery.trim() ||
      cityFilter.trim() ||
      countryFilter.trim() ||
      makeFilter.trim() ||
      modelFilter.trim() ||
      takenAfter.trim() ||
      takenBefore.trim(),
  );

  if (booting) {
    return (
      <div
        className="h-screen w-full flex items-center justify-center gap-2 text-sm"
        style={{ backgroundColor: 'var(--im-bg)', color: 'var(--im-text-muted)' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading Immich companion…
      </div>
    );
  }

  if (!connection || switchingServer) {
    return (
      <ConnectServerView
        initialServerUrl={connection?.serverUrl ?? reconnectHint?.serverUrl ?? ''}
        reconnectHint={!connection ? reconnectHint : null}
        onConnected={(nextConn) => {
          setConnection(nextConn);
          setReconnectHint(null);
          setSessionOnlyBannerDismissed(false);
          setSwitchingServer(false);
          setSection('timeline');
          setAssets([]);
          setAssetsTotal(0);
          setNextPage(null);
          setAssetsError(null);
          setAlbums([]);
          setAlbumsError(null);
          setActiveAlbum(null);
          setSelectedIds(new Set());
          setLightboxIndex(null);
          setCuratorOpen(false);
        }}
        onCancelSwitch={connection ? () => setSwitchingServer(false) : undefined}
      />
    );
  }

  const serverHost = (() => {
    try {
      return new URL(connection.serverUrl).host;
    } catch {
      return connection.serverOrigin;
    }
  })();

  const cycleTheme = () => {
    setTheme((prev) => (prev === 'auto' ? 'dark' : prev === 'dark' ? 'light' : 'auto'));
  };

  return (
    <div className="h-screen w-full flex overflow-hidden" style={{ backgroundColor: 'var(--im-bg)' }}>
      {/* Sidebar */}
      <aside
        className="w-60 shrink-0 flex flex-col justify-between p-4 select-none"
        style={{
          backgroundColor: 'var(--im-surface)',
          borderRight: '1px solid var(--im-border)',
        }}
      >
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-1">
            <ImmichLogo size={30} />
            <div className="min-w-0">
              <div className="font-semibold text-base leading-tight">Immich</div>
              <div
                className="text-xs truncate im-mono"
                style={{ color: 'var(--im-text-subtle)' }}
                title={`${connection.serverUrl}${connection.serverVersion ? ` (${connection.serverVersion})` : ''}`}
              >
                {serverHost}
              </div>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Library sections">
            {[
              { id: 'timeline' as const, label: 'Timeline & Search', icon: ImageIcon },
              { id: 'favorites' as const, label: 'Favorites', icon: Heart },
              {
                id: 'albums' as const,
                label: 'Albums',
                icon: Images,
                badge: albums.length,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    if (item.id === 'albums') {
                      setActiveAlbum(null);
                    }
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer border-0 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--im-accent-soft)' : 'transparent',
                    color: active ? 'var(--im-accent)' : 'var(--im-text-muted)',
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className="text-xs px-1.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: active ? 'var(--im-surface)' : 'var(--im-surface-muted)',
                        color: 'var(--im-text-muted)',
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div
          className="pt-4 space-y-2.5"
          style={{ borderTop: '1px solid var(--im-border)' }}
        >
          <div className="px-2">
            <div className="text-xs font-medium truncate">
              {connection.userName || connection.userEmail || 'Connected User'}
            </div>
            <div className="text-[11px] truncate" style={{ color: 'var(--im-text-subtle)' }}>
              {connection.serverVersion ? `Immich ${connection.serverVersion}` : 'Connected server'}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSwitchingServer(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-text)',
                border: '1px solid var(--im-border)',
              }}
            >
              <Server className="w-3.5 h-3.5" />
              Switch
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-rose)',
                border: '1px solid var(--im-border)',
              }}
              title="Disconnect and clear saved Immich credentials"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              className="p-2 rounded-lg cursor-pointer"
              style={{
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-text-muted)',
                border: '1px solid var(--im-border)',
              }}
              title={`Theme: ${theme}`}
              aria-label={`Switch theme (current: ${theme})`}
            >
              {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {connection.sessionOnly && !sessionOnlyBannerDismissed && (
          <div
            role="status"
            className="shrink-0 px-5 py-2 flex items-center justify-between gap-3 text-xs"
            style={{
              backgroundColor: 'var(--im-amber-soft)',
              color: 'var(--im-amber)',
              borderBottom: '1px solid color-mix(in srgb, var(--im-amber) 30%, transparent)',
            }}
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              Session-only connection: OS credential encryption is unavailable, so your Immich API
              key is held in memory for this session only and was not saved to disk. You will need
              to reconnect next time you launch Immich.
            </span>
            <button
              type="button"
              onClick={() => setSessionOnlyBannerDismissed(true)}
              className="shrink-0 underline cursor-pointer bg-transparent border-0 text-xs"
              style={{ color: 'var(--im-amber)' }}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Toolbar */}
        <header
          className="shrink-0 px-5 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--im-surface)',
            borderBottom: '1px solid var(--im-border)',
          }}
        >
          {section === 'albums' ? (
            <div className="flex items-center gap-2.5">
              {activeAlbum && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveAlbum(null);
                    setSelectedIds(new Set());
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--im-surface-muted)',
                    color: 'var(--im-text)',
                    border: '1px solid var(--im-border)',
                  }}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Albums
                </button>
              )}
              <h1 className="text-base font-semibold m-0">
                {activeAlbum ? activeAlbum.albumName : 'Albums'}
              </h1>
              {activeAlbum && (
                <span className="text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                  {activeAlbum.assets?.length ?? activeAlbum.assetCount} items
                </span>
              )}
            </div>
          ) : (
            <form
              className="flex-1 min-w-[260px] max-w-2xl flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void fetchAssets({ page: 1, append: false });
              }}
            >
              <div
                className="inline-flex rounded-lg p-0.5 shrink-0"
                style={{
                  backgroundColor: 'var(--im-surface-muted)',
                  border: '1px solid var(--im-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('metadata');
                    setShowFilterBar(true);
                  }}
                  className="px-2.5 py-1 rounded-md text-xs font-medium border-0 cursor-pointer"
                  style={{
                    backgroundColor:
                      searchMode === 'metadata' ? 'var(--im-surface)' : 'transparent',
                    color: searchMode === 'metadata' ? 'var(--im-text)' : 'var(--im-text-muted)',
                  }}
                >
                  Metadata
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('smart')}
                  className="px-2.5 py-1 rounded-md text-xs font-medium border-0 cursor-pointer"
                  style={{
                    backgroundColor: searchMode === 'smart' ? 'var(--im-surface)' : 'transparent',
                    color: searchMode === 'smart' ? 'var(--im-text)' : 'var(--im-text-muted)',
                  }}
                >
                  Smart Search
                </button>
              </div>

              {searchMode === 'smart' ? (
                <div className="relative flex-1">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--im-text-subtle)' }}
                  />
                  <input
                    type="text"
                    value={smartQuery}
                    onChange={(e) => setSmartQuery(e.target.value)}
                    placeholder="Immich Smart Search (e.g. sunset mountains, street food)…"
                    className="im-input w-full pl-9 pr-3 py-1.5 text-sm"
                  />
                </div>
              ) : (
                <div className="relative flex-1">
                  <MapPin
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--im-text-subtle)' }}
                  />
                  <input
                    type="text"
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    placeholder="Filter by city (or open metadata filters)…"
                    className="im-input w-full pl-9 pr-3 py-1.5 text-sm"
                  />
                </div>
              )}

              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white border-0 cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                Search
              </button>

              {searchMode === 'metadata' && (
                <button
                  type="button"
                  onClick={() => setShowFilterBar((prev) => !prev)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer shrink-0"
                  style={{
                    backgroundColor: showFilterBar
                      ? 'var(--im-accent-soft)'
                      : 'var(--im-surface-muted)',
                    color: showFilterBar ? 'var(--im-accent)' : 'var(--im-text-muted)',
                    border: '1px solid var(--im-border)',
                  }}
                >
                  Filters
                </button>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="p-1.5 rounded-lg cursor-pointer bg-transparent"
                  style={{
                    color: 'var(--im-text-muted)',
                    border: '1px solid var(--im-border)',
                  }}
                  title="Clear search filters"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          )}

          <div className="flex items-center gap-2">
            {section === 'albums' && !activeAlbum && (
              <button
                type="button"
                onClick={() => setCreateAlbumOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white border-0 cursor-pointer"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Album
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void fetchAlbums();
                if (section === 'albums' && activeAlbum) {
                  void handleOpenAlbum(activeAlbum);
                } else {
                  void fetchAssets({ page: 1, append: false });
                }
              }}
              className="p-2 rounded-lg cursor-pointer"
              style={{
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-text-muted)',
                border: '1px solid var(--im-border)',
              }}
              title="Refresh from Immich server"
              aria-label="Refresh from Immich server"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingAssets || loadingAlbums ? 'animate-spin' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setCuratorOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--im-accent-soft)',
                color: 'var(--im-accent)',
                border: '1px solid var(--im-accent-border)',
              }}
              title="Open Photo Curator (Alt+I)"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Photo Curator
            </button>
          </div>
        </header>

        {/* Expandable Metadata Search Filter Row */}
        {section !== 'albums' && showFilterBar && (
          <div
            className="shrink-0 px-5 py-2.5 flex flex-wrap items-center gap-2 text-xs"
            style={{
              backgroundColor: 'var(--im-surface-muted)',
              borderBottom: '1px solid var(--im-border)',
            }}
          >
            <input
              type="text"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              placeholder="Country"
              className="im-input px-2.5 py-1.5 text-xs w-32"
            />
            <div className="relative">
              <Camera
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--im-text-subtle)' }}
              />
              <input
                type="text"
                value={makeFilter}
                onChange={(e) => setMakeFilter(e.target.value)}
                placeholder="Camera make"
                className="im-input pl-8 pr-2.5 py-1.5 text-xs w-36"
              />
            </div>
            <input
              type="text"
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              placeholder="Camera model"
              className="im-input px-2.5 py-1.5 text-xs w-36"
            />
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--im-text-subtle)' }} />
              <input
                type="date"
                value={takenAfter}
                onChange={(e) => setTakenAfter(e.target.value)}
                aria-label="Taken after"
                className="im-input px-2 py-1 text-xs"
              />
              <span style={{ color: 'var(--im-text-subtle)' }}>to</span>
              <input
                type="date"
                value={takenBefore}
                onChange={(e) => setTakenBefore(e.target.value)}
                aria-label="Taken before"
                className="im-input px-2 py-1 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchAssets({ page: 1, append: false })}
              className="px-3 py-1.5 rounded-md font-semibold text-white border-0 cursor-pointer"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              Apply
            </button>
          </div>
        )}

        {/* Multi-select batch action bar */}
        {selectedIds.size > 0 && (
          <div
            className="shrink-0 px-5 py-2 flex items-center justify-between gap-3 text-xs"
            style={{
              backgroundColor: 'var(--im-accent-soft)',
              borderBottom: '1px solid var(--im-accent-border)',
            }}
          >
            <span className="font-semibold" style={{ color: 'var(--im-accent)' }}>
              {selectedIds.size} photo{selectedIds.size === 1 ? '' : 's'} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddToAlbumIds(Array.from(selectedIds))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold text-white border-0 cursor-pointer"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add to Album
              </button>
              <button
                type="button"
                onClick={() => setCreateAlbumOpen(true)}
                className="px-3 py-1.5 rounded-md font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--im-surface)',
                  color: 'var(--im-text)',
                  border: '1px solid var(--im-border-strong)',
                }}
              >
                New Album
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 rounded-md cursor-pointer bg-transparent border-0"
                style={{ color: 'var(--im-text-muted)' }}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto p-5 im-scrollbar">
          {section === 'albums' && !activeAlbum ? (
            /* Albums Browser */
            loadingAlbums && albums.length === 0 ? (
              <div
                className="flex items-center justify-center gap-2 py-20 text-sm"
                style={{ color: 'var(--im-text-muted)' }}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading albums from {serverHost}…
              </div>
            ) : albumsError ? (
              <div className="im-card max-w-md mx-auto p-6 text-center space-y-3">
                <AlertCircle className="w-7 h-7 mx-auto" style={{ color: 'var(--im-rose)' }} />
                <div className="text-sm font-medium">{albumsError}</div>
                <button
                  type="button"
                  onClick={() => void fetchAlbums()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white border-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--im-accent)' }}
                >
                  Retry
                </button>
              </div>
            ) : albums.length === 0 ? (
              <div className="im-card max-w-md mx-auto p-8 text-center space-y-3">
                <Images className="w-9 h-9 mx-auto" style={{ color: 'var(--im-text-subtle)' }} />
                <div className="text-sm font-semibold">No albums found on your Immich server</div>
                <p className="text-xs m-0" style={{ color: 'var(--im-text-muted)' }}>
                  Create your first album here and it will be written directly to your Immich
                  library.
                </p>
                <button
                  type="button"
                  onClick={() => setCreateAlbumOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white border-0 cursor-pointer"
                  style={{ backgroundColor: 'var(--im-accent)' }}
                >
                  <FolderPlus className="w-4 h-4" />
                  Create Album
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {albums.map((album) => {
                  const thumbUrl =
                    album.albumThumbnailAssetId && client
                      ? client.getThumbnailUrl(album.albumThumbnailAssetId, 'thumbnail')
                      : null;
                  return (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() => void handleOpenAlbum(album)}
                      className="im-card im-photo-tile overflow-hidden text-left p-0 cursor-pointer flex flex-col"
                    >
                      <div
                        className="aspect-[4/3] w-full flex items-center justify-center overflow-hidden"
                        style={{ backgroundColor: 'var(--im-surface-muted)' }}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={album.albumName}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Images
                            className="w-10 h-10"
                            style={{ color: 'var(--im-text-subtle)' }}
                          />
                        )}
                      </div>
                      <div className="p-3.5">
                        <div
                          className="text-sm font-semibold truncate"
                          style={{ color: 'var(--im-text)' }}
                        >
                          {album.albumName}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--im-text-subtle)' }}>
                          {album.assetCount} item{album.assetCount === 1 ? '' : 's'}
                          {album.shared ? ' · Shared' : ''}
                        </div>
                        {album.description && (
                          <p
                            className="text-xs mt-1.5 mb-0 line-clamp-2"
                            style={{ color: 'var(--im-text-muted)' }}
                          >
                            {album.description}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : loadingAssets || loadingAlbumDetail ? (
            <div
              className="flex items-center justify-center gap-2 py-20 text-sm"
              style={{ color: 'var(--im-text-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              Fetching photos from {serverHost}…
            </div>
          ) : assetsError ? (
            <div className="im-card max-w-md mx-auto p-6 text-center space-y-3">
              <AlertCircle className="w-7 h-7 mx-auto" style={{ color: 'var(--im-rose)' }} />
              <div className="text-sm font-medium">{assetsError}</div>
              <button
                type="button"
                onClick={() => void fetchAssets({ page: 1, append: false })}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white border-0 cursor-pointer"
                style={{ backgroundColor: 'var(--im-accent)' }}
              >
                Retry
              </button>
            </div>
          ) : visibleAssets.length === 0 ? (
            <div className="im-card max-w-md mx-auto p-8 text-center space-y-2.5">
              <ImageIcon className="w-9 h-9 mx-auto" style={{ color: 'var(--im-text-subtle)' }} />
              <div className="text-sm font-semibold">
                {activeAlbum
                  ? 'This album currently has no photos'
                  : hasActiveFilters
                    ? 'No photos matched your Immich search'
                    : 'No photos returned from your Immich server'}
              </div>
              <p className="text-xs m-0" style={{ color: 'var(--im-text-muted)' }}>
                {hasActiveFilters
                  ? 'Try adjusting or clearing your metadata or smart search filters.'
                  : 'Upload photos through your Immich web or mobile app, then click Refresh.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-2 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--im-surface-muted)',
                    color: 'var(--im-text)',
                    border: '1px solid var(--im-border-strong)',
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {activeAlbum?.description && (
                <p className="text-sm m-0" style={{ color: 'var(--im-text-muted)' }}>
                  {activeAlbum.description}
                </p>
              )}

              {!activeAlbum && (
                <div className="text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                  Showing {assets.length}
                  {assetsTotal > assets.length ? ` of ${assetsTotal}` : ''} item
                  {assets.length === 1 ? '' : 's'}
                </div>
              )}

              {groupedVisibleAssets.map((group) => (
                <section key={group.dateKey} className="space-y-2.5">
                  <h2
                    className="text-xs font-semibold uppercase tracking-wider m-0"
                    style={{ color: 'var(--im-text-subtle)' }}
                  >
                    {group.label}
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2.5">
                    {group.items.map(({ asset, flatIndex }) => {
                      const isSelected = selectedIds.has(asset.id);
                      const thumbUrl = client
                        ? client.getThumbnailUrl(asset.id, 'thumbnail')
                        : '';
                      const city = asset.exifInfo?.city;
                      return (
                        <div
                          key={asset.id}
                          className="group relative aspect-square rounded-xl overflow-hidden im-photo-tile"
                          style={{
                            backgroundColor: 'var(--im-surface-muted)',
                            outline: isSelected ? '2px solid var(--im-accent)' : 'none',
                            outlineOffset: '2px',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxIndex(flatIndex)}
                            className="w-full h-full p-0 border-0 bg-transparent cursor-pointer block"
                          >
                            <img
                              src={thumbUrl}
                              alt={asset.originalFileName}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleAssetSelected(asset.id);
                            }}
                            aria-label={
                              isSelected
                                ? `Deselect ${asset.originalFileName}`
                                : `Select ${asset.originalFileName}`
                            }
                            className={`absolute top-2 left-2 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-opacity border-0 ${
                              isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--im-accent)'
                                : 'rgba(15, 18, 28, 0.65)',
                              color: '#ffffff',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>

                          {asset.isFavorite && (
                            <span className="absolute top-2 right-2 p-1 rounded-full bg-black/50 text-rose-400">
                              <Heart className="w-3 h-3 fill-current" />
                            </span>
                          )}

                          {city && (
                            <span className="absolute bottom-1.5 left-1.5 right-1.5 px-2 py-0.5 rounded-md text-[11px] text-white bg-black/55 truncate pointer-events-none">
                              {city}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {!activeAlbum && nextPage && (
                <div className="flex justify-center pt-2 pb-6">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => {
                      const parsedNext = Number.parseInt(nextPage, 10);
                      if (Number.isFinite(parsedNext) && parsedNext > 1) {
                        void fetchAssets({ page: parsedNext, append: true });
                      }
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--im-surface)',
                      color: 'var(--im-text)',
                      border: '1px solid var(--im-border-strong)',
                    }}
                  >
                    {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More Photos
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Lightbox */}
      {lightboxIndex !== null && client && (
        <LightboxModal
          assets={visibleAssets}
          currentIndex={lightboxIndex}
          client={client}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
          onAddToAlbum={(asset) => {
            setLightboxIndex(null);
            setAddToAlbumIds([asset.id]);
          }}
        />
      )}

      {/* On-demand Photo Curator Drawer (Alt+I) */}
      <PhotoCuratorDrawer
        open={curatorOpen}
        onClose={() => setCuratorOpen(false)}
        assets={
          selectedIds.size > 0
            ? visibleAssets.filter((a) => selectedIds.has(a.id))
            : visibleAssets
        }
        albums={albums}
        activeAlbumName={activeAlbum?.albumName ?? null}
        resetNonce={nimiSessionResetNonce}
        sessionEpochRef={nimiSessionEpochRef}
        onApplySuggestedSearch={handleApplySuggestedSearch}
      />

      {/* Album Modals */}
      <CreateAlbumModal
        open={createAlbumOpen}
        selectedAssetCount={selectedIds.size}
        onClose={() => setCreateAlbumOpen(false)}
        onSubmit={handleCreateAlbum}
      />

      <AddToAlbumModal
        open={addToAlbumIds.length > 0}
        albums={albums}
        assetIds={addToAlbumIds}
        onClose={() => setAddToAlbumIds([])}
        onSelectAlbum={handleAddAssetsToAlbum}
        onCreateNewWithSelection={() => {
          setSelectedIds(new Set(addToAlbumIds));
          setCreateAlbumOpen(true);
        }}
      />

      {/* Transient operation toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg"
          style={{
            backgroundColor: 'var(--im-text)',
            color: 'var(--im-surface)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
};
