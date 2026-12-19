import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { loadLibraryState } from '@/core/storage';
import type { ImmichLibraryState } from '@/core/types';

export const IMMICH_INTEGRATION_ID = 'io.github.nimiplatform.immich.library.v1';
export const IMMICH_INTEGRATION_DISPLAY_NAME =
  'Immich · Privacy-Safe Local Photo Library';

export const LIBRARY_LIST_ALBUMS_OP = 'library.list_albums';
export const LIBRARY_GET_STATS_OP = 'library.get_stats';

export interface LibraryAlbumSummaryItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly photoCount: number;
  readonly curatedByAi: boolean;
  readonly dateSpan: {
    readonly earliest: string | null;
    readonly latest: string | null;
  };
  readonly updatedAt: string;
}

export interface LibraryListAlbumsOutput {
  readonly albumCount: number;
  readonly albums: readonly LibraryAlbumSummaryItem[];
  readonly generatedAt: string;
}

export interface LibraryGetStatsOutput {
  readonly activePhotoCount: number;
  readonly favoritePhotoCount: number;
  readonly archivedPhotoCount: number;
  readonly trashedPhotoCount: number;
  readonly albumCount: number;
  readonly peopleCount: number;
  readonly geotaggedPhotoCount: number;
  readonly totalBytes: number;
  readonly countries: readonly string[];
  readonly topCameras: readonly {
    readonly cameraModel: string;
    readonly count: number;
  }[];
  readonly generatedAt: string;
}

const LIST_ALBUMS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    curatedOnly: {
      type: 'boolean',
      description: 'When true, returns only AI-curated albums.',
    },
  },
});

const LIST_ALBUMS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    albumCount: { type: 'integer' },
    albums: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          photoCount: { type: 'integer' },
          curatedByAi: { type: 'boolean' },
          dateSpan: {
            type: 'object',
            additionalProperties: false,
            properties: {
              earliest: { type: ['string', 'null'] },
              latest: { type: ['string', 'null'] },
            },
            required: ['earliest', 'latest'],
          },
          updatedAt: { type: 'string' },
        },
        required: [
          'id',
          'title',
          'description',
          'photoCount',
          'curatedByAi',
          'dateSpan',
          'updatedAt',
        ],
      },
    },
    generatedAt: { type: 'string' },
  },
  required: ['albumCount', 'albums', 'generatedAt'],
});

const GET_STATS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {},
});

const GET_STATS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    activePhotoCount: { type: 'integer' },
    favoritePhotoCount: { type: 'integer' },
    archivedPhotoCount: { type: 'integer' },
    trashedPhotoCount: { type: 'integer' },
    albumCount: { type: 'integer' },
    peopleCount: { type: 'integer' },
    geotaggedPhotoCount: { type: 'integer' },
    totalBytes: { type: 'integer' },
    countries: { type: 'array', items: { type: 'string' } },
    topCameras: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          cameraModel: { type: 'string' },
          count: { type: 'integer' },
        },
        required: ['cameraModel', 'count'],
      },
    },
    generatedAt: { type: 'string' },
  },
  required: [
    'activePhotoCount',
    'favoritePhotoCount',
    'archivedPhotoCount',
    'trashedPhotoCount',
    'albumCount',
    'peopleCount',
    'geotaggedPhotoCount',
    'totalBytes',
    'countries',
    'topCameras',
    'generatedAt',
  ],
});

export const IMMICH_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: LIBRARY_LIST_ALBUMS_OP,
      displayName: 'List local photo albums',
      description:
        'Returns privacy-safe album metadata (titles, descriptions, photo counts, and date spans) from the local Immich library. Never exposes raw GPS coordinates.',
      inputSchemaJson: LIST_ALBUMS_INPUT_SCHEMA,
      outputSchemaJson: LIST_ALBUMS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: LIBRARY_GET_STATS_OP,
      displayName: 'Get local photo library statistics',
      description:
        'Returns aggregate counts (active, favorite, archived, trashed photos, albums, people clusters, storage bytes, countries, and camera models). Never exposes raw GPS latitude/longitude coordinates.',
      inputSchemaJson: GET_STATS_INPUT_SCHEMA,
      outputSchemaJson: GET_STATS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface ImmichStateReader {
  readonly readState: () => ImmichLibraryState;
}

/**
 * Selects privacy-safe album summaries — never exposes raw GPS coordinates or image binary payloads.
 */
export function selectPrivacySafeAlbums(
  state: ImmichLibraryState,
  curatedOnly: boolean = false,
  now: Date = new Date(),
): LibraryListAlbumsOutput {
  const photoById = new Map(state.photos.map((p) => [p.id, p]));
  const filtered = curatedOnly
    ? state.albums.filter((a) => Boolean(a.curatedByAi))
    : state.albums;

  const albums: LibraryAlbumSummaryItem[] = filtered.map((album) => {
    const validPhotos = album.photoIds
      .map((id) => photoById.get(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined && !p.trashed);
    const sortedDates = validPhotos
      .map((p) => p.takenAt.slice(0, 10))
      .sort();
    return {
      id: album.id,
      title: album.title,
      description: album.description,
      photoCount: validPhotos.length,
      curatedByAi: Boolean(album.curatedByAi),
      dateSpan: {
        earliest: sortedDates[0] ?? null,
        latest: sortedDates[sortedDates.length - 1] ?? null,
      },
      updatedAt: album.updatedAt,
    };
  });

  return {
    albumCount: albums.length,
    albums,
    generatedAt: now.toISOString(),
  };
}

/**
 * Selects strictly aggregate library statistics — never exposes raw GPS coordinates.
 */
export function selectPrivacySafeLibraryStats(
  state: ImmichLibraryState,
  now: Date = new Date(),
): LibraryGetStatsOutput {
  let activePhotoCount = 0;
  let favoritePhotoCount = 0;
  let archivedPhotoCount = 0;
  let trashedPhotoCount = 0;
  let geotaggedPhotoCount = 0;
  let totalBytes = 0;
  const countriesSet = new Set<string>();
  const cameraCounts = new Map<string, number>();

  for (const photo of state.photos) {
    totalBytes += photo.exif.fileSizeBytes;
    if (photo.trashed) {
      trashedPhotoCount += 1;
      continue;
    }
    if (photo.archived) {
      archivedPhotoCount += 1;
    } else {
      activePhotoCount += 1;
    }
    if (photo.favorite) favoritePhotoCount += 1;
    if (photo.location.coordinates !== null) geotaggedPhotoCount += 1;
    if (
      photo.location.country &&
      photo.location.country !== 'Local' &&
      photo.location.country !== 'GPS Tagged'
    ) {
      countriesSet.add(photo.location.country);
    }
    const model = photo.exif.cameraModel || 'Unknown Camera';
    cameraCounts.set(model, (cameraCounts.get(model) ?? 0) + 1);
  }

  const topCameras = Array.from(cameraCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([cameraModel, count]) => ({ cameraModel, count }));

  return {
    activePhotoCount,
    favoritePhotoCount,
    archivedPhotoCount,
    trashedPhotoCount,
    albumCount: state.albums.length,
    peopleCount: state.people.length,
    geotaggedPhotoCount,
    totalBytes,
    countries: Array.from(countriesSet).sort(),
    topCameras,
    generatedAt: now.toISOString(),
  };
}

export function dispatchImmichLibraryOperation(
  reader: ImmichStateReader,
  operation: string,
  inputJson: string,
  now: Date = new Date(),
): LibraryListAlbumsOutput | LibraryGetStatsOutput {
  let parsedInput: Record<string, unknown> = {};
  if (inputJson && inputJson.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('IMMICH_INVALID_INPUT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('IMMICH_INVALID_INPUT');
    }
    parsedInput = parsed as Record<string, unknown>;
  }

  const state = reader.readState();

  if (operation === LIBRARY_LIST_ALBUMS_OP) {
    const curatedOnly = parsedInput.curatedOnly === true;
    return selectPrivacySafeAlbums(state, curatedOnly, now);
  }

  if (operation === LIBRARY_GET_STATS_OP) {
    return selectPrivacySafeLibraryStats(state, now);
  }

  throw new Error('IMMICH_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveImmichIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration checks, intentionally omitting `action`
 * because `NimiRequireRuntimeAction` does not declare an integration action.
 */
export async function requireImmichLibraryIntegrationRuntime(options: {
  readonly silent?: boolean;
  readonly signal?: AbortSignal;
} = {}): Promise<NimiRequireRuntimeResult> {
  return requireNimiRuntime({
    feature: 'Immich Local Photo Library Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export async function serveImmichLibraryIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: ImmichStateReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: IMMICH_INTEGRATION_ID,
    displayName: IMMICH_INTEGRATION_DISPLAY_NAME,
    skill:
      'Read privacy-safe local Immich photo album summaries and aggregate library statistics without ever exposing raw GPS latitude or longitude coordinates.',
    operations: [...IMMICH_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('IMMICH_TARGET_MISMATCH');
          }
          const payload = dispatchImmichLibraryOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^IMMICH_[A-Z_]+$/u.test(cause.message)
              ? cause.message
              : 'IMMICH_OPERATION_FAILED';
        }

        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.immich.library.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachImmichLibraryProvider(options: {
  readonly shell?: NimiShellElement | null;
  readonly reader?: ImmichStateReader;
} = {}): () => void {
  const reader: ImmichStateReader = options.reader ?? {
    readState: () => loadLibraryState(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveImmichIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveImmichLibraryIntegrationScope(provider, reader, controller.signal)
      .catch(() => {
        // Integration provider unavailable on current session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
