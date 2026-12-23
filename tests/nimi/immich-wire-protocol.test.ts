import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createImmichClient } from '@/api/immich-client';
import {
  encodeImmichProxyBaseUrl,
  handleImmichProxyRequest,
  ImmichConnectionStore,
  ImmichServerOriginAllowlist,
  INTERNAL_IMMICH_COMPANION_ORIGIN,
  verifyImmichServerConnection,
  type ImmichSecretCipher,
} from '../../src-electron/immich-proxy';
import { startImmichWireTestServer } from './immich-test-server';

describe('Immich official REST wire protocol through scoped main-process proxy', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('verifies /api/server/ping, /api/server/version, /api/users/me and rejects invalid API keys', async () => {
    const server = await startImmichWireTestServer();
    cleanups.push(() => server.close());

    const verified = await verifyImmichServerConnection({
      serverUrl: `${server.origin}/`,
      apiKey: server.apiKey,
    });
    expect(verified.serverOrigin).toBe(server.origin);
    expect(verified.serverUrl).toBe(server.origin);
    expect(verified.serverVersion).toBe('v1.132.3');
    expect(verified.userId).toBe('user-alice-01');
    expect(verified.userName).toBe('Alice Chen');
    expect(verified.userEmail).toBe('alice@selfhosted.local');

    await expect(
      verifyImmichServerConnection({
        serverUrl: server.origin,
        apiKey: 'wrong-key-value',
      }),
    ).rejects.toThrow(/Invalid Immich API key/i);
  });

  it('persists encrypted connection in userData/immich-companion/ and never exposes apiKey publicly', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'immich-companion-store-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'immich-companion', 'proxy-allowlist.json');
    const connPath = path.join(tempDir, 'immich-companion', 'connection.json');

    const mockCipher: ImmichSecretCipher = {
      isAvailable: () => true,
      encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
      decrypt: (b64) => {
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (!decoded.startsWith('enc:')) throw new Error('corrupt');
        return decoded.slice(4);
      },
    };

    const allowlist = new ImmichServerOriginAllowlist(allowlistPath);
    const store = new ImmichConnectionStore(connPath, allowlist, mockCipher);
    await store.save({
      serverUrl: 'http://127.0.0.1:2283/',
      apiKey: 'super-secret-immich-api-key',
      serverVersion: 'v1.132.3',
      userId: 'u1',
      userName: 'Alice',
      userEmail: 'alice@example.local',
    });

    const rawOnDisk = await readFile(connPath, 'utf8');
    expect(rawOnDisk).not.toContain('super-secret-immich-api-key');
    expect(rawOnDisk).toContain('apiKeyEncrypted');

    const pub = store.getPublicProfile();
    expect(pub).not.toBeNull();
    expect(JSON.stringify(pub)).not.toContain('super-secret-immich-api-key');

    // Reload from disk in a fresh store instance
    const reloadedAllowlist = new ImmichServerOriginAllowlist(allowlistPath);
    await reloadedAllowlist.load();
    const reloadedStore = new ImmichConnectionStore(connPath, reloadedAllowlist, mockCipher);
    await reloadedStore.load();
    expect(reloadedStore.getApiKeyForOrigin('http://127.0.0.1:2283')).toBe(
      'super-secret-immich-api-key',
    );
    expect(reloadedStore.getApiKeyForOrigin('http://127.0.0.1:9999')).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(true);

    // Clearing removes credentials and empties allowlist
    await reloadedStore.clear();
    expect(reloadedStore.get()).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:2283')).toBe(false);
  });

  it('executes full Immich REST lifecycle (albums, metadata/smart search, thumbnails/originals, POST /api/albums, PUT /api/albums/{id}/assets) with main-process x-api-key injection', async () => {
    const server = await startImmichWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new ImmichServerOriginAllowlist(null, [server.origin]);
    const store = new ImmichConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      apiKey: server.apiKey,
      serverVersion: 'v1.132.3',
      userId: 'user-alice-01',
      userName: 'Alice Chen',
    });

    const proxyBase = encodeImmichProxyBaseUrl(server.origin, INTERNAL_IMMICH_COMPANION_ORIGIN);

    // Simulated Electron protocol.handle fetch bridge: renderer NEVER sends x-api-key!
    const proxiedFetch: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      expect(req.headers.get('x-api-key')).toBeNull();
      return handleImmichProxyRequest(req, {
        allowlist,
        getApiKeyForOrigin: (origin) => store.getApiKeyForOrigin(origin),
        rendererOrigin: INTERNAL_IMMICH_COMPANION_ORIGIN,
      });
    };

    const client = createImmichClient(proxyBase, proxiedFetch);

    // 1. Ping, version, user
    expect((await client.ping()).res).toBe('pong');
    expect(await client.getVersion()).toEqual({ major: 1, minor: 132, patch: 3 });
    expect((await client.getMe()).name).toBe('Alice Chen');

    // 2. List albums & album detail
    const initialAlbums = await client.listAlbums();
    expect(initialAlbums).toHaveLength(2);
    expect(initialAlbums[0].albumName).toBe('Kyoto Autumn 2025');

    const kyotoAlbum = await client.getAlbum('album-autumn-jp');
    expect(kyotoAlbum.assets).toHaveLength(1);
    expect(kyotoAlbum.assets?.[0].originalFileName).toBe('DSCF1024.JPG');

    // 3. Metadata search (city & favorite)
    const metaResult = await client.searchMetadata({ city: 'Kyoto', isFavorite: true });
    expect(metaResult.assets.total).toBe(2);
    expect(metaResult.assets.items.map((a) => a.id)).toEqual(['asset-kyoto-01', 'asset-kyoto-03']);

    // 4. Smart search
    const smartResult = await client.searchSmart({ query: 'winter lake zurich' });
    expect(smartResult.assets.total).toBe(1);
    expect(smartResult.assets.items[0].id).toBe('asset-zurich-02');

    // 5. Asset detail, thumbnail, preview, original binary bytes & stripped Set-Cookie
    const assetDetail = await client.getAsset('asset-kyoto-01');
    expect(assetDetail.exifInfo?.model).toBe('X-T5');

    const thumbRes = await proxiedFetch(client.getThumbnailUrl('asset-kyoto-01', 'thumbnail'));
    expect(thumbRes.status).toBe(200);
    expect(thumbRes.headers.get('content-type')).toBe('image/webp');
    expect(thumbRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(thumbRes.headers.get('set-cookie')).toBeNull();
    expect(Buffer.from(await thumbRes.arrayBuffer()).equals(server.thumbnailBytes)).toBe(true);

    const previewRes = await proxiedFetch(client.getThumbnailUrl('asset-kyoto-01', 'preview'));
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await previewRes.arrayBuffer()).equals(server.previewBytes)).toBe(true);

    const origRes = await proxiedFetch(client.getOriginalUrl('asset-kyoto-01'));
    expect(origRes.status).toBe(200);
    expect(origRes.headers.get('content-disposition')).toContain('DSCF1024.JPG');
    expect(Buffer.from(await origRes.arrayBuffer()).equals(server.originalBytes)).toBe(true);

    // 6. Write-back: POST /api/albums and PUT /api/albums/{id}/assets
    const createdAlbum = await client.createAlbum({
      albumName: 'Japan Highlights',
      description: 'Created from Nimi Immich Companion',
      assetIds: ['asset-kyoto-01'],
    });
    expect(createdAlbum.albumName).toBe('Japan Highlights');
    expect(createdAlbum.assetCount).toBe(1);

    const addResults = await client.addAssetsToAlbum(createdAlbum.id, [
      'asset-kyoto-03',
      'asset-zurich-02',
    ]);
    expect(addResults).toEqual([
      { id: 'asset-kyoto-03', success: true },
      { id: 'asset-zurich-02', success: true },
    ]);

    const updatedAlbum = await client.getAlbum(createdAlbum.id);
    expect(updatedAlbum.assetCount).toBe(3);
    expect(updatedAlbum.assets?.map((a) => a.id)).toEqual([
      'asset-kyoto-01',
      'asset-kyoto-03',
      'asset-zurich-02',
    ]);

    // Verify all authenticated calls received main-process x-api-key
    const authedCalls = server.requestLog.filter(
      (entry) =>
        entry.url !== '/api/server/ping' && entry.url !== '/api/server/version',
    );
    expect(authedCalls.length).toBeGreaterThan(8);
    expect(authedCalls.every((entry) => entry.apiKeyHeader === server.apiKey)).toBe(true);
  });

  it('hydrates Immich v4 albums lacking inline assets via paginated POST /api/search/metadata (albumIds) and normalizes missing assets.total', async () => {
    const searchBodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);

      if (req.method === 'GET' && url.pathname === '/proxy/api/albums/album-v4-multi') {
        // Immich v4 AlbumResponseDto omits `assets` and reports `assetCount` + `order`.
        return Response.json({
          id: 'album-v4-multi',
          albumName: 'Immich v4 Album',
          description: 'Omitted inline assets',
          albumThumbnailAssetId: 'a1',
          createdAt: '2026-12-23T00:00:00.000Z',
          updatedAt: '2026-12-23T00:00:00.000Z',
          assetCount: 2,
          shared: false,
          order: 'asc',
        });
      }

      if (req.method === 'GET' && url.pathname === '/proxy/api/albums/album-v4-empty') {
        return Response.json({
          id: 'album-v4-empty',
          albumName: 'Empty v4 Album',
          description: '',
          albumThumbnailAssetId: null,
          createdAt: '2026-12-23T00:00:00.000Z',
          updatedAt: '2026-12-23T00:00:00.000Z',
          assetCount: 0,
          shared: false,
        });
      }

      if (req.method === 'POST' && url.pathname === '/proxy/api/search/metadata') {
        const body = (await req.json()) as Record<string, unknown>;
        searchBodies.push(body);
        const page = Number(body.page ?? 1);
        if (page === 1) {
          // Immich v4 omits `assets.total` and returns `count`, `items`, `nextPage`.
          return Response.json({
            assets: {
              count: 1,
              items: [
                {
                  id: 'a1',
                  type: 'IMAGE',
                  originalFileName: 'photo-1.png',
                  fileCreatedAt: '2026-12-23T00:00:00.000Z',
                  isFavorite: false,
                },
              ],
              nextPage: '2',
            },
          });
        }
        return Response.json({
          assets: {
            count: 1,
            items: [
              {
                id: 'a2',
                type: 'IMAGE',
                originalFileName: 'photo-2.png',
                fileCreatedAt: '2026-12-23T01:00:00.000Z',
                isFavorite: true,
              },
            ],
            nextPage: null,
          },
        });
      }

      return Response.json({ message: 'Not found' }, { status: 404 });
    };

    const client = createImmichClient('https://immich.invalid/proxy', mockFetch);

    const v4Album = await client.getAlbum('album-v4-multi');
    expect(v4Album.assets?.map((a) => a.id)).toEqual(['a1', 'a2']);
    expect(searchBodies).toHaveLength(2);
    expect(searchBodies[0]).toMatchObject({
      albumIds: ['album-v4-multi'],
      page: 1,
      order: 'asc',
      withExif: true,
    });
    expect(searchBodies[1]).toMatchObject({
      albumIds: ['album-v4-multi'],
      page: 2,
      order: 'asc',
      withExif: true,
    });

    // Empty v4 album must resolve assets to [] without unnecessary search request.
    const emptyAlbum = await client.getAlbum('album-v4-empty');
    expect(emptyAlbum.assets).toEqual([]);
    expect(searchBodies).toHaveLength(2);

    // Search metadata normalizes missing `assets.total` from `assets.count`.
    const searchRes = await client.searchMetadata({ page: 1, size: 10 });
    expect(searchRes.assets.total).toBe(1);
    expect(searchRes.assets.count).toBe(1);
    expect(searchRes.assets.nextPage).toBe('2');
  });
});
