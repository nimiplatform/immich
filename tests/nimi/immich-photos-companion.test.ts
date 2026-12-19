import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IMMICH_PHOTOS_INTEGRATION_ID,
  ImmichPhotosCompanion,
  PHOTOS_LIST_ALBUMS_OP,
  PHOTOS_SEARCH_METADATA_OP,
  type ImmichPhotosIntegrationClient,
} from '../../src-electron/immich-photos-companion';
import {
  ImmichConnectionStore,
  ImmichServerOriginAllowlist,
} from '../../src-electron/immich-proxy';
import { startImmichWireTestServer } from './immich-test-server';

function createMockIntegrationClient(
  callsToDeliver: readonly NimiIntegrationProviderCall[],
): {
  readonly client: ImmichPhotosIntegrationClient;
  readonly registered: Array<{ integrationId: string; operationNames: string[] }>;
  readonly completions: Array<{ callId: string; resultJson: string; errorCode: string }>;
  readonly unregistered: string[];
} {
  const registered: Array<{ integrationId: string; operationNames: string[] }> = [];
  const completions: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
  const unregistered: string[] = [];
  let delivered = false;

  const client: ImmichPhotosIntegrationClient = {
    async registerProvider(input) {
      registered.push({
        integrationId: input.integrationId,
        operationNames: input.operations.map((op) => op.name),
      });
      return { targetRef: 'target-immich-1' };
    },
    async pollProvider() {
      if (!delivered) {
        delivered = true;
        return { calls: [...callsToDeliver], canceledCallIds: [] };
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { calls: [], canceledCallIds: [] };
    },
    async completeProvider(input) {
      completions.push({
        callId: input.callId,
        resultJson: input.resultJson ?? '',
        errorCode: input.errorCode ?? '',
      });
    },
    async unregisterProvider(input) {
      unregistered.push(input.targetRef);
    },
  };

  return { client, registered, completions, unregistered };
}

describe('Immich cross-app integration provider (io.github.nimiplatform.immich.photos.v1)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('serves live photos.list_albums and photos.search_metadata backed by Immich server without exposing API keys or raw GPS', async () => {
    const server = await startImmichWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new ImmichServerOriginAllowlist(null, [server.origin]);
    const store = new ImmichConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      apiKey: server.apiKey,
      serverVersion: 'v1.132.3',
    });

    const mock = createMockIntegrationClient([]);
    const companion = new ImmichPhotosCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    const albumsResult = await companion.executeOperation(
      PHOTOS_LIST_ALBUMS_OP,
      JSON.stringify({ shared: false, limit: 10 }),
      controller.signal,
    );
    expect(albumsResult.albumCount).toBe(1);
    const albums = albumsResult.albums as Array<{ albumName: string; assetCount: number }>;
    expect(albums[0].albumName).toBe('Kyoto Autumn 2025');
    expect(albums[0].assetCount).toBe(1);
    expect(JSON.stringify(albumsResult)).not.toContain(server.apiKey);

    const searchResult = await companion.executeOperation(
      PHOTOS_SEARCH_METADATA_OP,
      JSON.stringify({ city: 'Kyoto', make: 'FUJIFILM', isFavorite: true, size: 10 }),
      controller.signal,
    );
    expect(searchResult.total).toBe(2);
    expect(searchResult.count).toBe(2);
    const serializedSearch = JSON.stringify(searchResult);
    expect(serializedSearch).toContain('DSCF1024.JPG');
    expect(serializedSearch).toContain('Kyoto');
    // Must NEVER leak raw API key or exact GPS latitude/longitude coordinates
    expect(serializedSearch).not.toContain(server.apiKey);
    expect(serializedSearch).not.toContain('35.01164');
    expect(serializedSearch).not.toContain('135.76815');
    expect(serializedSearch).not.toContain('latitude');
    expect(serializedSearch).not.toContain('longitude');
  });

  it('fails closed when disconnected or given invalid operation inputs', async () => {
    const allowlist = new ImmichServerOriginAllowlist(null, []);
    const store = new ImmichConnectionStore(null, allowlist);
    const mock = createMockIntegrationClient([]);
    const companion = new ImmichPhotosCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    // Disconnected must fail closed with IMMICH_NOT_CONNECTED
    await expect(
      companion.executeOperation(PHOTOS_LIST_ALBUMS_OP, '{}', controller.signal),
    ).rejects.toThrow('IMMICH_NOT_CONNECTED');

    await expect(
      companion.executeOperation(PHOTOS_SEARCH_METADATA_OP, '{"city":"Kyoto"}', controller.signal),
    ).rejects.toThrow('IMMICH_NOT_CONNECTED');

    // Invalid inputs fail closed with IMMICH_INVALID_INPUT even when connected
    const server = await startImmichWireTestServer();
    cleanups.push(() => server.close());
    await store.save({ serverUrl: server.origin, apiKey: server.apiKey });

    await expect(
      companion.executeOperation(PHOTOS_LIST_ALBUMS_OP, '{bad-json', controller.signal),
    ).rejects.toThrow('IMMICH_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        PHOTOS_LIST_ALBUMS_OP,
        JSON.stringify({ unknownField: true }),
        controller.signal,
      ),
    ).rejects.toThrow('IMMICH_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        PHOTOS_SEARCH_METADATA_OP,
        JSON.stringify({ size: 500 }),
        controller.signal,
      ),
    ).rejects.toThrow('IMMICH_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        PHOTOS_SEARCH_METADATA_OP,
        JSON.stringify({ type: 'AUDIO' }),
        controller.signal,
      ),
    ).rejects.toThrow('IMMICH_INVALID_INPUT');
  });

  it('registers provider, serves polled calls, and unregisters cleanly on stop()', async () => {
    const server = await startImmichWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new ImmichServerOriginAllowlist(null, [server.origin]);
    const store = new ImmichConnectionStore(null, allowlist);
    await store.save({ serverUrl: server.origin, apiKey: server.apiKey });

    const mock = createMockIntegrationClient([
      {
        callId: 'call-albums-1',
        targetRef: 'target-immich-1',
        consumerRef: 'consumer-app-1',
        operation: PHOTOS_LIST_ALBUMS_OP,
        inputJson: '{}',
      },
      {
        callId: 'call-invalid-2',
        targetRef: 'target-immich-1',
        consumerRef: 'consumer-app-1',
        operation: PHOTOS_SEARCH_METADATA_OP,
        inputJson: JSON.stringify({ forbiddenKey: 1 }),
      },
    ]);

    const companion = new ImmichPhotosCompanion(mock.client, store, allowlist);
    const servePromise = companion.serve();

    // Wait briefly for both calls to complete, then stop cleanly
    await new Promise((resolve) => setTimeout(resolve, 120));
    companion.stop();
    await servePromise;

    expect(mock.registered).toEqual([
      {
        integrationId: IMMICH_PHOTOS_INTEGRATION_ID,
        operationNames: [PHOTOS_LIST_ALBUMS_OP, PHOTOS_SEARCH_METADATA_OP],
      },
    ]);

    const albumsCompletion = mock.completions.find((c) => c.callId === 'call-albums-1');
    expect(albumsCompletion?.errorCode).toBe('');
    expect(JSON.parse(albumsCompletion?.resultJson || '{}').albumCount).toBe(2);

    const invalidCompletion = mock.completions.find((c) => c.callId === 'call-invalid-2');
    expect(invalidCompletion?.errorCode).toBe('IMMICH_INVALID_INPUT');
    expect(invalidCompletion?.resultJson).toBe('');

    expect(mock.unregistered).toEqual(['target-immich-1']);
  });
});
