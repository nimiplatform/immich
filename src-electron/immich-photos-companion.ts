import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  encodeImmichProxyBaseUrl,
  handleImmichProxyRequest,
  INTERNAL_IMMICH_COMPANION_ORIGIN,
  type ImmichConnectionStore,
  type ImmichServerOriginAllowlist,
} from './immich-proxy.js';

export type ImmichPhotosIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export const IMMICH_PHOTOS_INTEGRATION_ID = 'io.github.nimiplatform.immich.photos.v1';
export const IMMICH_PHOTOS_INTEGRATION_DISPLAY_NAME = 'Immich · Connected Photo Library';

export const PHOTOS_LIST_ALBUMS_OP = 'photos.list_albums';
export const PHOTOS_SEARCH_METADATA_OP = 'photos.search_metadata';

export interface ImmichIntegrationAlbumSummary {
  readonly id: string;
  readonly albumName: string;
  readonly description: string;
  readonly assetCount: number;
  readonly shared: boolean;
  readonly albumThumbnailAssetId: string | null;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface ImmichIntegrationAssetSummary {
  readonly id: string;
  readonly type: string;
  readonly originalFileName: string;
  readonly fileCreatedAt: string | null;
  readonly localDateTime: string | null;
  readonly isFavorite: boolean;
  readonly duration: string | null;
  readonly exif: {
    readonly make: string | null;
    readonly model: string | null;
    readonly lensModel: string | null;
    readonly fNumber: number | null;
    readonly focalLength: number | null;
    readonly iso: number | null;
    readonly exposureTime: string | null;
    readonly dateTimeOriginal: string | null;
    readonly city: string | null;
    readonly state: string | null;
    readonly country: string | null;
    readonly description: string | null;
    readonly width: number | null;
    readonly height: number | null;
  };
}

export const IMMICH_PHOTOS_OPERATIONS = [
  {
    name: PHOTOS_LIST_ALBUMS_OP,
    displayName: 'List Immich photo albums',
    description:
      'Reads live album summaries (titles, descriptions, asset counts, and date ranges) from your connected self-hosted Immich server. Never exposes raw API keys or GPS coordinates.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        shared: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: PHOTOS_SEARCH_METADATA_OP,
    displayName: 'Search Immich photo metadata',
    description:
      'Queries your connected Immich server via POST /api/search/metadata by city, country, camera make/model, lens, date range, favorite flag, or media type. Strips exact GPS latitude/longitude and never exposes raw API keys.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        city: { type: 'string', minLength: 1, maxLength: 120 },
        country: { type: 'string', minLength: 1, maxLength: 120 },
        state: { type: 'string', minLength: 1, maxLength: 120 },
        make: { type: 'string', minLength: 1, maxLength: 120 },
        model: { type: 'string', minLength: 1, maxLength: 120 },
        lensModel: { type: 'string', minLength: 1, maxLength: 160 },
        originalFileName: { type: 'string', minLength: 1, maxLength: 200 },
        isFavorite: { type: 'boolean' },
        type: { type: 'string', enum: ['IMAGE', 'VIDEO'] },
        takenAfter: { type: 'string', minLength: 4, maxLength: 64 },
        takenBefore: { type: 'string', minLength: 4, maxLength: 64 },
        page: { type: 'integer', minimum: 1, maximum: 100 },
        size: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

export type ImmichPhotosOperationName = (typeof IMMICH_PHOTOS_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(IMMICH_PHOTOS_OPERATIONS.map((op) => op.name));

const ALLOWED_SEARCH_KEYS = [
  'city',
  'country',
  'state',
  'make',
  'model',
  'lensModel',
  'originalFileName',
  'isFavorite',
  'type',
  'takenAfter',
  'takenBefore',
  'page',
  'size',
] as const;

const ALLOWED_ASSET_TYPES = new Set(['IMAGE', 'VIDEO']);

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('IMMICH_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('IMMICH_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('IMMICH_INVALID_INPUT');
    }
  }
}

function validateBoundedString(
  value: unknown,
  minLen: number,
  maxLen: number,
): string {
  if (typeof value !== 'string') {
    throw new Error('IMMICH_INVALID_INPUT');
  }
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new Error('IMMICH_INVALID_INPUT');
  }
  return trimmed;
}

function sanitizeAlbumSummary(raw: unknown): ImmichIntegrationAlbumSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  if (!id) {
    return null;
  }
  const countNum = asFiniteNumber(obj.assetCount);
  const assetsLen = Array.isArray(obj.assets) ? obj.assets.length : 0;
  return {
    id,
    albumName: typeof obj.albumName === 'string' ? obj.albumName : '',
    description: typeof obj.description === 'string' ? obj.description : '',
    assetCount: countNum !== null ? Math.max(0, Math.trunc(countNum)) : assetsLen,
    shared: Boolean(obj.shared),
    albumThumbnailAssetId: asNonEmptyString(obj.albumThumbnailAssetId),
    createdAt: asNonEmptyString(obj.createdAt),
    updatedAt: asNonEmptyString(obj.updatedAt),
    startDate: asNonEmptyString(obj.startDate),
    endDate: asNonEmptyString(obj.endDate),
  };
}

function sanitizeAssetSummary(raw: unknown): ImmichIntegrationAssetSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  if (!id) {
    return null;
  }
  const rawExif =
    obj.exifInfo && typeof obj.exifInfo === 'object' && !Array.isArray(obj.exifInfo)
      ? (obj.exifInfo as Record<string, unknown>)
      : {};

  // Intentionally omit latitude and longitude to preserve personal location privacy.
  return {
    id,
    type: asNonEmptyString(obj.type) ?? 'IMAGE',
    originalFileName: typeof obj.originalFileName === 'string' ? obj.originalFileName : '',
    fileCreatedAt: asNonEmptyString(obj.fileCreatedAt),
    localDateTime: asNonEmptyString(obj.localDateTime),
    isFavorite: Boolean(obj.isFavorite),
    duration: asNonEmptyString(obj.duration),
    exif: {
      make: asNonEmptyString(rawExif.make),
      model: asNonEmptyString(rawExif.model),
      lensModel: asNonEmptyString(rawExif.lensModel),
      fNumber: asFiniteNumber(rawExif.fNumber),
      focalLength: asFiniteNumber(rawExif.focalLength),
      iso: asFiniteNumber(rawExif.iso),
      exposureTime: asNonEmptyString(rawExif.exposureTime),
      dateTimeOriginal: asNonEmptyString(rawExif.dateTimeOriginal),
      city: asNonEmptyString(rawExif.city),
      state: asNonEmptyString(rawExif.state),
      country: asNonEmptyString(rawExif.country),
      description: asNonEmptyString(rawExif.description),
      width: asFiniteNumber(rawExif.exifImageWidth),
      height: asFiniteNumber(rawExif.exifImageHeight),
    },
  };
}

export class ImmichPhotosCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: ImmichPhotosIntegrationClient,
    private readonly connectionStore: ImmichConnectionStore,
    private readonly allowlist: ImmichServerOriginAllowlist,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: IMMICH_PHOTOS_INTEGRATION_ID,
      displayName: IMMICH_PHOTOS_INTEGRATION_DISPLAY_NAME,
      operations: [...IMMICH_PHOTOS_OPERATIONS],
      skill:
        'List photo albums and search EXIF/location photo metadata live from the user-connected self-hosted Immich server without exposing raw API keys or exact GPS coordinates. Home grants each operation individually.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: ImmichPhotosOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const connection = this.connectionStore.get();
    if (!connection) {
      throw new Error('IMMICH_NOT_CONNECTED');
    }
    if (!this.allowlist.isAllowed(connection.serverOrigin)) {
      throw new Error('IMMICH_NOT_CONNECTED');
    }

    const proxyBase = encodeImmichProxyBaseUrl(
      connection.serverUrl,
      INTERNAL_IMMICH_COMPANION_ORIGIN,
    );

    const callProxy = async (
      apiPath: string,
      init: { readonly method: 'GET' | 'POST'; readonly body?: string },
    ): Promise<Response> => {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (init.body !== undefined) {
        headers['content-type'] = 'application/json';
      }
      const req = new Request(`${proxyBase}${apiPath}`, {
        method: init.method,
        headers,
        ...(init.body !== undefined ? { body: init.body } : {}),
      });
      return handleImmichProxyRequest(req, {
        allowlist: this.allowlist,
        fetchImpl: this.fetchImpl,
        getApiKeyForOrigin: (origin) => this.connectionStore.getApiKeyForOrigin(origin),
        getActiveServerBasePath: (origin) => this.connectionStore.getBasePathnameForOrigin(origin),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
        signal,
        timeoutMs: 20_000,
      });
    };

    switch (operation) {
      case PHOTOS_LIST_ALBUMS_OP: {
        assertOnlyAllowedKeys(input, ['shared', 'limit']);

        let query = '';
        if (input.shared !== undefined) {
          if (typeof input.shared !== 'boolean') {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          query = `?shared=${input.shared ? 'true' : 'false'}`;
        }

        let limit = 100;
        if (input.limit !== undefined) {
          if (
            typeof input.limit !== 'number' ||
            !Number.isSafeInteger(input.limit) ||
            input.limit < 1 ||
            input.limit > 100
          ) {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          limit = input.limit;
        }

        const resp = await callProxy(`/api/albums${query}`, { method: 'GET' });
        if (!resp.ok) {
          throw new Error(`IMMICH_REQUEST_${resp.status}`);
        }
        const rawList = (await resp.json()) as unknown;
        if (!Array.isArray(rawList)) {
          throw new Error('IMMICH_UPSTREAM_INVALID');
        }

        const albums = rawList
          .map((item) => sanitizeAlbumSummary(item))
          .filter((item): item is ImmichIntegrationAlbumSummary => item !== null)
          .slice(0, limit);

        return {
          serverOrigin: connection.serverOrigin,
          albumCount: albums.length,
          albums,
        };
      }

      case PHOTOS_SEARCH_METADATA_OP: {
        assertOnlyAllowedKeys(input, ALLOWED_SEARCH_KEYS);

        const body: Record<string, unknown> = {
          withExif: true,
          page: 1,
          size: 25,
        };

        for (const strKey of ['city', 'country', 'state', 'make', 'model'] as const) {
          if (input[strKey] !== undefined) {
            body[strKey] = validateBoundedString(input[strKey], 1, 120);
          }
        }
        if (input.lensModel !== undefined) {
          body.lensModel = validateBoundedString(input.lensModel, 1, 160);
        }
        if (input.originalFileName !== undefined) {
          body.originalFileName = validateBoundedString(input.originalFileName, 1, 200);
        }
        if (input.isFavorite !== undefined) {
          if (typeof input.isFavorite !== 'boolean') {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          body.isFavorite = input.isFavorite;
        }
        if (input.type !== undefined) {
          if (typeof input.type !== 'string' || !ALLOWED_ASSET_TYPES.has(input.type)) {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          body.type = input.type;
        }
        for (const dateKey of ['takenAfter', 'takenBefore'] as const) {
          if (input[dateKey] !== undefined) {
            body[dateKey] = validateBoundedString(input[dateKey], 4, 64);
          }
        }
        if (input.page !== undefined) {
          if (
            typeof input.page !== 'number' ||
            !Number.isSafeInteger(input.page) ||
            input.page < 1 ||
            input.page > 100
          ) {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          body.page = input.page;
        }
        if (input.size !== undefined) {
          if (
            typeof input.size !== 'number' ||
            !Number.isSafeInteger(input.size) ||
            input.size < 1 ||
            input.size > 50
          ) {
            throw new Error('IMMICH_INVALID_INPUT');
          }
          body.size = input.size;
        }

        const resp = await callProxy('/api/search/metadata', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        if (!resp.ok) {
          throw new Error(`IMMICH_REQUEST_${resp.status}`);
        }

        const payload = (await resp.json()) as {
          assets?: {
            total?: unknown;
            count?: unknown;
            items?: unknown;
            nextPage?: unknown;
          };
        };
        const rawItems = Array.isArray(payload?.assets?.items) ? payload.assets.items : [];
        const assets = rawItems
          .map((item) => sanitizeAssetSummary(item))
          .filter((item): item is ImmichIntegrationAssetSummary => item !== null);

        return {
          serverOrigin: connection.serverOrigin,
          page: body.page,
          total: asFiniteNumber(payload?.assets?.total) ?? assets.length,
          count: assets.length,
          nextPage: asNonEmptyString(payload?.assets?.nextPage),
          assets,
        };
      }
    }
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (
      call.targetRef !== this.target ||
      !call.consumerRef ||
      !OPERATION_NAMES.has(call.operation)
    ) {
      throw new Error('IMMICH_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(
      call.operation as ImmichPhotosOperationName,
      call.inputJson,
      signal,
    );
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode =
          error instanceof Error && /^IMMICH_[A-Z0-9_]+$/u.test(error.message)
            ? error.message
            : 'IMMICH_REQUEST_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
