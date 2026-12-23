export interface ImmichServerVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

export interface ImmichUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly isAdmin?: boolean;
  readonly avatarColor?: string;
}

export interface ImmichExifInfo {
  readonly make?: string | null;
  readonly model?: string | null;
  readonly lensModel?: string | null;
  readonly exifImageWidth?: number | null;
  readonly exifImageHeight?: number | null;
  readonly fileSizeInByte?: number | null;
  readonly fNumber?: number | null;
  readonly focalLength?: number | null;
  readonly iso?: number | null;
  readonly exposureTime?: string | null;
  readonly dateTimeOriginal?: string | null;
  readonly city?: string | null;
  readonly state?: string | null;
  readonly country?: string | null;
  readonly latitude?: number | null;
  readonly longitude?: number | null;
  readonly description?: string | null;
}

export interface ImmichAsset {
  readonly id: string;
  readonly type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER' | string;
  readonly originalFileName: string;
  readonly originalMimeType?: string | null;
  readonly fileCreatedAt: string;
  readonly fileModifiedAt?: string;
  readonly localDateTime?: string;
  readonly isFavorite: boolean;
  readonly isArchived?: boolean;
  readonly isTrashed?: boolean;
  readonly duration?: string;
  readonly exifInfo?: ImmichExifInfo | null;
}

export interface ImmichAlbum {
  readonly id: string;
  readonly albumName: string;
  readonly description: string;
  readonly albumThumbnailAssetId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly assetCount: number;
  readonly shared: boolean;
  readonly ownerId?: string;
  readonly order?: 'asc' | 'desc' | string;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly assets?: readonly ImmichAsset[];
}

export interface ImmichSearchAssetsPage {
  readonly total: number;
  readonly count: number;
  readonly items: readonly ImmichAsset[];
  readonly nextPage: string | null;
}

export interface ImmichSearchResponse {
  readonly assets: ImmichSearchAssetsPage;
}

export interface ImmichMetadataSearchFilter {
  readonly albumIds?: readonly string[];
  readonly page?: number;
  readonly size?: number;
  readonly withExif?: boolean;
  readonly order?: 'asc' | 'desc';
  readonly type?: 'IMAGE' | 'VIDEO';
  readonly isFavorite?: boolean;
  readonly city?: string;
  readonly state?: string;
  readonly country?: string;
  readonly make?: string;
  readonly model?: string;
  readonly lensModel?: string;
  readonly originalFileName?: string;
  readonly takenAfter?: string;
  readonly takenBefore?: string;
}

export interface ImmichSmartSearchFilter {
  readonly query: string;
  readonly page?: number;
  readonly size?: number;
  readonly withExif?: boolean;
  readonly type?: 'IMAGE' | 'VIDEO';
  readonly isFavorite?: boolean;
  readonly city?: string;
  readonly country?: string;
  readonly make?: string;
  readonly model?: string;
  readonly takenAfter?: string;
  readonly takenBefore?: string;
}

export interface ImmichBulkIdResponse {
  readonly id: string;
  readonly success: boolean;
  readonly error?: string;
}

export class ImmichApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ImmichApiError';
    this.status = status;
  }
}

export interface ImmichClient {
  readonly proxyBaseUrl: string;
  ping(signal?: AbortSignal): Promise<{ readonly res: string }>;
  getVersion(signal?: AbortSignal): Promise<ImmichServerVersion>;
  getMe(signal?: AbortSignal): Promise<ImmichUser>;
  listAlbums(
    options?: { readonly shared?: boolean; readonly assetId?: string },
    signal?: AbortSignal,
  ): Promise<readonly ImmichAlbum[]>;
  getAlbum(albumId: string, signal?: AbortSignal): Promise<ImmichAlbum>;
  createAlbum(
    input: {
      readonly albumName: string;
      readonly description?: string;
      readonly assetIds?: readonly string[];
    },
    signal?: AbortSignal,
  ): Promise<ImmichAlbum>;
  addAssetsToAlbum(
    albumId: string,
    assetIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<readonly ImmichBulkIdResponse[]>;
  searchMetadata(
    filter?: ImmichMetadataSearchFilter,
    signal?: AbortSignal,
  ): Promise<ImmichSearchResponse>;
  searchSmart(
    filter: ImmichSmartSearchFilter,
    signal?: AbortSignal,
  ): Promise<ImmichSearchResponse>;
  getAsset(assetId: string, signal?: AbortSignal): Promise<ImmichAsset>;
  getThumbnailUrl(assetId: string, size?: 'thumbnail' | 'preview'): string;
  getOriginalUrl(assetId: string): string;
}

function assertValidResourceId(id: string, label: string): string {
  const trimmed = id.trim();
  if (!trimmed || /[\u0000-\u001f\u007f/\\]/u.test(trimmed)) {
    throw new ImmichApiError(`Invalid Immich ${label} identifier.`, 400);
  }
  return encodeURIComponent(trimmed);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== '') {
      out[key] = value;
    }
  }
  return out;
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).trim();
    if (!raw) {
      return `Immich request failed (HTTP ${response.status}).`;
    }
    try {
      const parsed = JSON.parse(raw) as { message?: unknown; error?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
      if (Array.isArray(parsed.message) && parsed.message.length > 0) {
        return parsed.message.map(String).join('; ');
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Plain text response body.
    }
    return raw.slice(0, 220);
  } catch {
    return `Immich request failed (HTTP ${response.status}).`;
  }
}

function normalizeSearchResponse(raw: Partial<ImmichSearchResponse> | null | undefined): ImmichSearchResponse {
  const page = raw?.assets;
  const items = Array.isArray(page?.items) ? page.items : [];
  const count =
    typeof page?.count === 'number' && Number.isFinite(page.count)
      ? page.count
      : items.length;
  const total =
    typeof page?.total === 'number' && Number.isFinite(page.total)
      ? page.total
      : count;
  const nextPage =
    typeof page?.nextPage === 'string' && page.nextPage.trim()
      ? page.nextPage.trim()
      : null;

  return {
    assets: {
      total,
      count,
      items,
      nextPage,
    },
  };
}

export function createImmichClient(
  rawProxyBaseUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): ImmichClient {
  const proxyBaseUrl = rawProxyBaseUrl.replace(/\/+$/u, '');

  const requestJson = async <T>(
    apiPath: string,
    init: {
      readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      readonly body?: unknown;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<T> => {
    const headers: Record<string, string> = {
      accept: 'application/json',
    };
    let bodyString: string | undefined;
    if (init.body !== undefined) {
      headers['content-type'] = 'application/json';
      bodyString = JSON.stringify(init.body);
    }

    const response = await fetchImpl(`${proxyBaseUrl}${apiPath}`, {
      method: init.method ?? 'GET',
      headers,
      ...(bodyString !== undefined ? { body: bodyString } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });

    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ImmichApiError(message, response.status);
    }

    return (await response.json()) as T;
  };

  const searchMetadataInternal = async (
    filter: ImmichMetadataSearchFilter = {},
    signal?: AbortSignal,
  ): Promise<ImmichSearchResponse> => {
    const cleanAlbumIds = Array.isArray(filter.albumIds)
      ? filter.albumIds.map((id) => id.trim()).filter(Boolean)
      : [];
    const payload = stripUndefined({
      ...(cleanAlbumIds.length > 0 ? { albumIds: cleanAlbumIds } : {}),
      page: filter.page ?? 1,
      size: filter.size ?? 60,
      withExif: filter.withExif ?? true,
      order: filter.order ?? 'desc',
      type: filter.type,
      isFavorite: filter.isFavorite,
      city: filter.city?.trim(),
      state: filter.state?.trim(),
      country: filter.country?.trim(),
      make: filter.make?.trim(),
      model: filter.model?.trim(),
      lensModel: filter.lensModel?.trim(),
      originalFileName: filter.originalFileName?.trim(),
      takenAfter: filter.takenAfter?.trim(),
      takenBefore: filter.takenBefore?.trim(),
    });
    const raw = await requestJson<Partial<ImmichSearchResponse>>('/api/search/metadata', {
      method: 'POST',
      body: payload,
      signal,
    });
    return normalizeSearchResponse(raw);
  };

  return {
    proxyBaseUrl,

    ping(signal) {
      return requestJson<{ readonly res: string }>('/api/server/ping', { signal });
    },

    getVersion(signal) {
      return requestJson<ImmichServerVersion>('/api/server/version', { signal });
    },

    getMe(signal) {
      return requestJson<ImmichUser>('/api/users/me', { signal });
    },

    listAlbums(options, signal) {
      const params = new URLSearchParams();
      if (options?.shared !== undefined) {
        params.set('shared', options.shared ? 'true' : 'false');
      }
      if (options?.assetId) {
        params.set('assetId', options.assetId);
      }
      const query = params.toString();
      return requestJson<readonly ImmichAlbum[]>(`/api/albums${query ? `?${query}` : ''}`, {
        signal,
      });
    },

    async getAlbum(albumId, signal) {
      const encoded = assertValidResourceId(albumId, 'album');
      const album = await requestJson<ImmichAlbum>(`/api/albums/${encoded}`, { signal });
      if (Array.isArray(album.assets)) {
        return album;
      }
      if (!album.assetCount || album.assetCount <= 0) {
        return { ...album, assets: [] };
      }

      // Immich v4+ omits inline `assets` from GET /api/albums/{id} and serves album
      // members through POST /api/search/metadata filtered by `albumIds`.
      const pageSize = 200;
      const maxPages = 10;
      const collected: ImmichAsset[] = [];
      const seen = new Set<string>();
      const order: 'asc' | 'desc' = album.order === 'asc' ? 'asc' : 'desc';
      let page = 1;

      for (let iter = 0; iter < maxPages; iter += 1) {
        const res = await searchMetadataInternal(
          {
            albumIds: [album.id],
            page,
            size: pageSize,
            withExif: true,
            order,
          },
          signal,
        );
        for (const item of res.assets.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            collected.push(item);
          }
        }
        const nextPageNum = res.assets.nextPage ? Number(res.assets.nextPage) : NaN;
        if (!Number.isInteger(nextPageNum) || nextPageNum <= page) {
          break;
        }
        page = nextPageNum;
      }

      return {
        ...album,
        assets: collected,
      };
    },

    createAlbum(input, signal) {
      const albumName = input.albumName.trim();
      if (!albumName) {
        throw new ImmichApiError('Album name is required.', 400);
      }
      const payload = stripUndefined({
        albumName,
        description: input.description?.trim() ?? '',
        ...(input.assetIds && input.assetIds.length > 0
          ? { assetIds: [...input.assetIds] }
          : {}),
      });
      return requestJson<ImmichAlbum>('/api/albums', {
        method: 'POST',
        body: payload,
        signal,
      });
    },

    addAssetsToAlbum(albumId, assetIds, signal) {
      const encoded = assertValidResourceId(albumId, 'album');
      if (!assetIds.length) {
        throw new ImmichApiError('Select at least one asset to add to the album.', 400);
      }
      return requestJson<readonly ImmichBulkIdResponse[]>(`/api/albums/${encoded}/assets`, {
        method: 'PUT',
        body: { ids: [...assetIds] },
        signal,
      });
    },

    searchMetadata(filter = {}, signal) {
      return searchMetadataInternal(filter, signal);
    },

    async searchSmart(filter, signal) {
      const query = filter.query.trim();
      if (!query) {
        throw new ImmichApiError('Smart search query cannot be empty.', 400);
      }
      const payload = stripUndefined({
        query,
        page: filter.page ?? 1,
        size: filter.size ?? 60,
        withExif: filter.withExif ?? true,
        type: filter.type,
        isFavorite: filter.isFavorite,
        city: filter.city?.trim(),
        country: filter.country?.trim(),
        make: filter.make?.trim(),
        model: filter.model?.trim(),
        takenAfter: filter.takenAfter?.trim(),
        takenBefore: filter.takenBefore?.trim(),
      });
      const raw = await requestJson<Partial<ImmichSearchResponse>>('/api/search/smart', {
        method: 'POST',
        body: payload,
        signal,
      });
      return normalizeSearchResponse(raw);
    },

    getAsset(assetId, signal) {
      const encoded = assertValidResourceId(assetId, 'asset');
      return requestJson<ImmichAsset>(`/api/assets/${encoded}`, { signal });
    },

    getThumbnailUrl(assetId, size = 'thumbnail') {
      const encoded = assertValidResourceId(assetId, 'asset');
      return `${proxyBaseUrl}/api/assets/${encoded}/thumbnail?size=${size}`;
    },

    getOriginalUrl(assetId) {
      const encoded = assertValidResourceId(assetId, 'asset');
      return `${proxyBaseUrl}/api/assets/${encoded}/original`;
    },
  };
}
