import http from 'node:http';
import type { ImmichAlbum, ImmichAsset } from '@/api/immich-client';

export interface TestImmichServerHandle {
  readonly origin: string;
  readonly apiKey: string;
  readonly thumbnailBytes: Buffer;
  readonly previewBytes: Buffer;
  readonly originalBytes: Buffer;
  readonly requestLog: Array<{
    readonly method: string;
    readonly url: string;
    readonly apiKeyHeader: string | undefined;
  }>;
  close(): Promise<void>;
}

const SEED_TEST_ASSETS: ImmichAsset[] = [
  {
    id: 'asset-kyoto-01',
    type: 'IMAGE',
    originalFileName: 'DSCF1024.JPG',
    originalMimeType: 'image/jpeg',
    fileCreatedAt: '2025-11-12T08:15:00.000Z',
    localDateTime: '2025-11-12T17:15:00.000Z',
    isFavorite: true,
    exifInfo: {
      make: 'FUJIFILM',
      model: 'X-T5',
      lensModel: 'XF23mmF1.4 R LM WR',
      exifImageWidth: 6240,
      exifImageHeight: 4160,
      fileSizeInByte: 8421900,
      fNumber: 2.0,
      focalLength: 23,
      iso: 400,
      exposureTime: '1/500',
      dateTimeOriginal: '2025-11-12T17:15:00+09:00',
      city: 'Kyoto',
      state: 'Kyoto',
      country: 'Japan',
      latitude: 35.01164,
      longitude: 135.76815,
      description: 'Autumn maple canopy glowing along Philosopher Path',
    },
  },
  {
    id: 'asset-zurich-02',
    type: 'IMAGE',
    originalFileName: 'IMG_4821.HEIC',
    originalMimeType: 'image/heic',
    fileCreatedAt: '2026-01-18T14:40:00.000Z',
    localDateTime: '2026-01-18T15:40:00.000Z',
    isFavorite: false,
    exifInfo: {
      make: 'Sony',
      model: 'ILCE-7M4',
      lensModel: 'FE 35mm F1.4 GM',
      exifImageWidth: 7008,
      exifImageHeight: 4672,
      fileSizeInByte: 6150400,
      fNumber: 2.8,
      focalLength: 35,
      iso: 200,
      exposureTime: '1/1000',
      dateTimeOriginal: '2026-01-18T15:40:00+01:00',
      city: 'Zurich',
      state: 'Zurich',
      country: 'Switzerland',
      latitude: 47.37689,
      longitude: 8.54169,
      description: 'Crisp winter twilight over Lake Zurich',
    },
  },
  {
    id: 'asset-kyoto-03',
    type: 'VIDEO',
    originalFileName: 'MOV_0192.MP4',
    originalMimeType: 'video/mp4',
    fileCreatedAt: '2025-11-13T09:10:00.000Z',
    localDateTime: '2025-11-13T18:10:00.000Z',
    isFavorite: true,
    duration: '0:00:14.20000',
    exifInfo: {
      make: 'FUJIFILM',
      model: 'X-T5',
      lensModel: 'XF23mmF1.4 R LM WR',
      exifImageWidth: 3840,
      exifImageHeight: 2160,
      fileSizeInByte: 24500100,
      dateTimeOriginal: '2025-11-13T18:10:00+09:00',
      city: 'Kyoto',
      state: 'Kyoto',
      country: 'Japan',
      latitude: 34.99485,
      longitude: 135.78505,
      description: 'Evening lanterns near Kiyomizu-dera',
    },
  },
];

interface MutableAlbumRecord {
  id: string;
  albumName: string;
  description: string;
  albumThumbnailAssetId: string | null;
  createdAt: string;
  updatedAt: string;
  shared: boolean;
  ownerId: string;
  startDate: string | null;
  endDate: string | null;
  assetIds: string[];
}

/**
 * Test-only loopback HTTP server implementing the official Immich REST wire protocol.
 * Strictly for automated integration tests in `tests/nimi/`.
 */
export async function startImmichWireTestServer(
  options: { readonly apiKey?: string } = {},
): Promise<TestImmichServerHandle> {
  const expectedApiKey = options.apiKey ?? 'immich_test_key_9f8e7d6c5b4a';
  const assets = new Map<string, ImmichAsset>(
    SEED_TEST_ASSETS.map((item) => [item.id, structuredClone(item)]),
  );
  const albums = new Map<string, MutableAlbumRecord>([
    [
      'album-autumn-jp',
      {
        id: 'album-autumn-jp',
        albumName: 'Kyoto Autumn 2025',
        description: 'Maple leaves and temple walks',
        albumThumbnailAssetId: 'asset-kyoto-01',
        createdAt: '2025-11-15T10:00:00.000Z',
        updatedAt: '2025-11-15T12:00:00.000Z',
        shared: false,
        ownerId: 'user-alice-01',
        startDate: '2025-11-12T08:15:00.000Z',
        endDate: '2025-11-13T09:10:00.000Z',
        assetIds: ['asset-kyoto-01'],
      },
    ],
    [
      'album-shared-alps',
      {
        id: 'album-shared-alps',
        albumName: 'Winter Alps Shared',
        description: 'Shared lakeside trip',
        albumThumbnailAssetId: 'asset-zurich-02',
        createdAt: '2026-01-19T08:00:00.000Z',
        updatedAt: '2026-01-19T08:30:00.000Z',
        shared: true,
        ownerId: 'user-alice-01',
        startDate: '2026-01-18T14:40:00.000Z',
        endDate: '2026-01-18T14:40:00.000Z',
        assetIds: ['asset-zurich-02'],
      },
    ],
  ]);

  const thumbnailBytes = Buffer.from('RIFF-TEST-WEBP-THUMBNAIL-BYTES-012345', 'utf8');
  const previewBytes = Buffer.from('FFD8FFE0-TEST-JPEG-PREVIEW-BYTES-6789AB', 'utf8');
  const originalBytes = Buffer.from('FFD8FFE1-TEST-ORIGINAL-RAW-JPEG-PAYLOAD', 'utf8');
  const requestLog: TestImmichServerHandle['requestLog'] = [];
  let albumSeq = 1;

  const toAlbumDto = (record: MutableAlbumRecord, includeAssets: boolean): ImmichAlbum => {
    const resolvedAssets = record.assetIds
      .map((id) => assets.get(id))
      .filter((a): a is ImmichAsset => a !== undefined);
    return {
      id: record.id,
      albumName: record.albumName,
      description: record.description,
      albumThumbnailAssetId: record.albumThumbnailAssetId ?? resolvedAssets[0]?.id ?? null,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      assetCount: resolvedAssets.length,
      shared: record.shared,
      ownerId: record.ownerId,
      startDate: record.startDate,
      endDate: record.endDate,
      assets: includeAssets ? resolvedAssets : [],
    };
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(raw) as Record<string, unknown>);
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const sendJson = (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    extraHeaders: Record<string, string> = {},
  ) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': 'immich_session=should_be_stripped_by_proxy; HttpOnly',
      ...extraHeaders,
    });
    res.end(JSON.stringify(payload));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = (req.method ?? 'GET').toUpperCase();
    const apiKeyHeader =
      typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined;

    requestLog.push({ method, url: `${url.pathname}${url.search}`, apiKeyHeader });

    // Public endpoints
    if (method === 'GET' && url.pathname === '/api/server/ping') {
      sendJson(res, 200, { res: 'pong' });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/server/version') {
      sendJson(res, 200, { major: 1, minor: 132, patch: 3 });
      return;
    }

    // Authenticated endpoints require valid x-api-key
    if (apiKeyHeader !== expectedApiKey) {
      sendJson(res, 401, {
        message: 'Invalid API key',
        error: 'Unauthorized',
        statusCode: 401,
      });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/users/me') {
      sendJson(res, 200, {
        id: 'user-alice-01',
        email: 'alice@selfhosted.local',
        name: 'Alice Chen',
        isAdmin: true,
        avatarColor: 'primary',
      });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/albums') {
      const sharedParam = url.searchParams.get('shared');
      let list = Array.from(albums.values());
      if (sharedParam === 'true') {
        list = list.filter((a) => a.shared);
      } else if (sharedParam === 'false') {
        list = list.filter((a) => !a.shared);
      }
      sendJson(
        res,
        200,
        list.map((a) => toAlbumDto(a, false)),
      );
      return;
    }

    if (method === 'POST' && url.pathname === '/api/albums') {
      const body = await readJsonBody(req);
      const albumName = typeof body.albumName === 'string' ? body.albumName.trim() : '';
      if (!albumName) {
        sendJson(res, 400, { message: 'albumName is required', statusCode: 400 });
        return;
      }
      const id = `album-created-${albumSeq++}`;
      const assetIds = Array.isArray(body.assetIds)
        ? body.assetIds.filter((x): x is string => typeof x === 'string' && assets.has(x))
        : [];
      const now = new Date().toISOString();
      const created: MutableAlbumRecord = {
        id,
        albumName,
        description: typeof body.description === 'string' ? body.description : '',
        albumThumbnailAssetId: assetIds[0] ?? null,
        createdAt: now,
        updatedAt: now,
        shared: false,
        ownerId: 'user-alice-01',
        startDate: null,
        endDate: null,
        assetIds,
      };
      albums.set(id, created);
      sendJson(res, 201, toAlbumDto(created, true));
      return;
    }

    const albumAssetsMatch = /^\/api\/albums\/([^/]+)\/assets$/u.exec(url.pathname);
    if (method === 'PUT' && albumAssetsMatch) {
      const albumId = decodeURIComponent(albumAssetsMatch[1]);
      const album = albums.get(albumId);
      if (!album) {
        sendJson(res, 404, { message: 'Album not found', statusCode: 404 });
        return;
      }
      const body = await readJsonBody(req);
      const ids = Array.isArray(body.ids)
        ? body.ids.filter((x): x is string => typeof x === 'string')
        : [];
      const results = ids.map((assetId) => {
        if (!assets.has(assetId)) {
          return { id: assetId, success: false, error: 'not_found' };
        }
        if (!album.assetIds.includes(assetId)) {
          album.assetIds.push(assetId);
        }
        if (!album.albumThumbnailAssetId) {
          album.albumThumbnailAssetId = assetId;
        }
        album.updatedAt = new Date().toISOString();
        return { id: assetId, success: true };
      });
      sendJson(res, 200, results);
      return;
    }

    const albumDetailMatch = /^\/api\/albums\/([^/]+)$/u.exec(url.pathname);
    if (method === 'GET' && albumDetailMatch) {
      const albumId = decodeURIComponent(albumDetailMatch[1]);
      const album = albums.get(albumId);
      if (!album) {
        sendJson(res, 404, { message: 'Album not found', statusCode: 404 });
        return;
      }
      sendJson(res, 200, toAlbumDto(album, true));
      return;
    }

    if (method === 'POST' && url.pathname === '/api/search/metadata') {
      const body = await readJsonBody(req);
      let items = Array.from(assets.values());

      if (typeof body.city === 'string' && body.city.trim()) {
        const needle = body.city.trim().toLowerCase();
        items = items.filter((a) => (a.exifInfo?.city ?? '').toLowerCase().includes(needle));
      }
      if (typeof body.country === 'string' && body.country.trim()) {
        const needle = body.country.trim().toLowerCase();
        items = items.filter((a) => (a.exifInfo?.country ?? '').toLowerCase().includes(needle));
      }
      if (typeof body.make === 'string' && body.make.trim()) {
        const needle = body.make.trim().toLowerCase();
        items = items.filter((a) => (a.exifInfo?.make ?? '').toLowerCase().includes(needle));
      }
      if (typeof body.model === 'string' && body.model.trim()) {
        const needle = body.model.trim().toLowerCase();
        items = items.filter((a) => (a.exifInfo?.model ?? '').toLowerCase().includes(needle));
      }
      if (typeof body.isFavorite === 'boolean') {
        items = items.filter((a) => a.isFavorite === body.isFavorite);
      }
      if (typeof body.type === 'string' && body.type.trim()) {
        items = items.filter((a) => a.type === body.type);
      }

      const page = typeof body.page === 'number' && body.page >= 1 ? Math.trunc(body.page) : 1;
      const size = typeof body.size === 'number' && body.size >= 1 ? Math.trunc(body.size) : 60;
      const start = (page - 1) * size;
      const paged = items.slice(start, start + size);
      const nextPage = start + size < items.length ? String(page + 1) : null;

      sendJson(res, 200, {
        albums: { total: 0, count: 0, items: [], facets: [] },
        assets: {
          total: items.length,
          count: paged.length,
          items: paged,
          facets: [],
          nextPage,
        },
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/search/smart') {
      const body = await readJsonBody(req);
      const query = typeof body.query === 'string' ? body.query.trim().toLowerCase() : '';
      const tokens = query.split(/\s+/u).filter(Boolean);
      const items = Array.from(assets.values()).filter((a) => {
        const haystack = [
          a.originalFileName,
          a.exifInfo?.city,
          a.exifInfo?.country,
          a.exifInfo?.description,
          a.exifInfo?.make,
          a.exifInfo?.model,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return tokens.every((t) => haystack.includes(t));
      });
      sendJson(res, 200, {
        albums: { total: 0, count: 0, items: [], facets: [] },
        assets: {
          total: items.length,
          count: items.length,
          items,
          facets: [],
          nextPage: null,
        },
      });
      return;
    }

    const assetThumbMatch = /^\/api\/assets\/([^/]+)\/thumbnail$/u.exec(url.pathname);
    if (method === 'GET' && assetThumbMatch) {
      const assetId = decodeURIComponent(assetThumbMatch[1]);
      if (!assets.has(assetId)) {
        sendJson(res, 404, { message: 'Asset not found', statusCode: 404 });
        return;
      }
      const size = url.searchParams.get('size');
      const payload = size === 'preview' ? previewBytes : thumbnailBytes;
      res.writeHead(200, {
        'Content-Type': size === 'preview' ? 'image/jpeg' : 'image/webp',
        'Content-Length': String(payload.length),
        'Cache-Control': 'private, max-age=3600',
      });
      res.end(payload);
      return;
    }

    const assetOriginalMatch = /^\/api\/assets\/([^/]+)\/original$/u.exec(url.pathname);
    if (method === 'GET' && assetOriginalMatch) {
      const assetId = decodeURIComponent(assetOriginalMatch[1]);
      const asset = assets.get(assetId);
      if (!asset) {
        sendJson(res, 404, { message: 'Asset not found', statusCode: 404 });
        return;
      }
      res.writeHead(200, {
        'Content-Type': asset.originalMimeType ?? 'application/octet-stream',
        'Content-Length': String(originalBytes.length),
        'Content-Disposition': `attachment; filename="${asset.originalFileName}"`,
      });
      res.end(originalBytes);
      return;
    }

    const assetDetailMatch = /^\/api\/assets\/([^/]+)$/u.exec(url.pathname);
    if (method === 'GET' && assetDetailMatch) {
      const assetId = decodeURIComponent(assetDetailMatch[1]);
      const asset = assets.get(assetId);
      if (!asset) {
        sendJson(res, 404, { message: 'Asset not found', statusCode: 404 });
        return;
      }
      sendJson(res, 200, asset);
      return;
    }

    sendJson(res, 404, { message: `Unhandled endpoint: ${method} ${url.pathname}` });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    origin: `http://127.0.0.1:${port}`,
    apiKey: expectedApiKey,
    thumbnailBytes,
    previewBytes,
    originalBytes,
    requestLog,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
