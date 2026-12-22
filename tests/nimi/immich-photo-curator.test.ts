import type { NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiLocalAppTextTurnEvent, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { describe, expect, it, vi } from 'vitest';
import type { ImmichAlbum, ImmichAsset } from '@/api/immich-client';
import {
  buildPhotoCuratorMessages,
  buildPrivacySafeCuratorContext,
  parseSuggestedSearchFromCuratorOutput,
  PHOTO_CURATOR_SLOT_ID,
  runPhotoCurator,
} from '@/nimi/photo-curator';
import {
  attachPassiveNimiLifecycle,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  registerActiveNimiOperation,
  type RequireRuntimeFn,
} from '@/nimi/runtime';
import {
  ImmichConnectionStore,
  ImmichServerOriginAllowlist,
} from '../../src-electron/immich-proxy';

const REAL_IMMICH_ASSETS: readonly ImmichAsset[] = [
  {
    id: 'asset-kyoto-01',
    type: 'IMAGE',
    originalFileName: 'DSCF1024.JPG',
    fileCreatedAt: '2025-11-12T08:15:00.000Z',
    localDateTime: '2025-11-12T17:15:00.000Z',
    isFavorite: true,
    exifInfo: {
      make: 'FUJIFILM',
      model: 'X-T5',
      lensModel: 'XF23mmF1.4 R LM WR',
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
      description: 'Autumn maple canopy along Philosopher Path',
    },
  },
];

const REAL_IMMICH_ALBUMS: readonly ImmichAlbum[] = [
  {
    id: 'album-autumn-jp',
    albumName: 'Kyoto Autumn 2025',
    description: 'Maple leaves and temple walks',
    albumThumbnailAssetId: 'asset-kyoto-01',
    createdAt: '2025-11-15T10:00:00.000Z',
    updatedAt: '2025-11-15T12:00:00.000Z',
    assetCount: 1,
    shared: false,
    startDate: '2025-11-12T08:15:00.000Z',
    endDate: '2025-11-12T08:15:00.000Z',
  },
];

describe('Immich AI Photo Curator (curator slot, local_only grounded metadata)', () => {
  it('builds grounded prompts from real Immich EXIF/location/album metadata while stripping exact GPS coordinates', () => {
    const context = buildPrivacySafeCuratorContext({
      assets: REAL_IMMICH_ASSETS,
      albums: REAL_IMMICH_ALBUMS,
      activeAlbumName: 'Kyoto Autumn 2025',
    });

    expect(context.assets).toHaveLength(1);
    expect(context.assets[0].city).toBe('Kyoto');
    expect(context.assets[0].country).toBe('Japan');
    expect(context.assets[0].camera).toBe('FUJIFILM X-T5');
    expect(context.assets[0].exposure).toBe('23mm f/2 1/500s ISO 400');

    const messages = buildPhotoCuratorMessages({
      mode: 'story',
      context,
      userPrompt: 'Summarize our Kyoto autumn walk.',
    });

    const joined = messages.map((m) => m.text).join('\n');
    expect(joined).toContain('DSCF1024.JPG');
    expect(joined).toContain('Kyoto, Japan');
    expect(joined).toContain('FUJIFILM X-T5');
    expect(joined).toContain('Kyoto Autumn 2025');
    // Exact GPS coordinates MUST NOT enter prompts
    expect(joined).not.toContain('35.01164');
    expect(joined).not.toContain('135.76815');
  });

  it('streams grounded output through the curator slot and parses suggested Immich search filters', async () => {
    let capturedSlotId: string | undefined;
    let capturedTurnInput: NimiLocalAppTextTurnInput | undefined;
    const streamedChunks: string[] = [];

    const mockStreamOutput = [
      'Explore your favorite autumn Fujifilm shots from Kyoto:\n',
      '```json\n',
      '{"mode":"metadata","label":"Kyoto Fujifilm Favorites","metadataFilter":{"city":"Kyoto","make":"FUJIFILM","isFavorite":true}}\n',
      '```',
    ];

    const fakeRequireRuntime: RequireRuntimeFn = async (opts) => {
      capturedSlotId = opts?.slotId;
      const scopeController = new AbortController();
      return {
        ok: true,
        scope: {
          signal: scopeController.signal,
          client: {
            ai: {
              text: {
                async streamTurn(input: NimiLocalAppTextTurnInput) {
                  capturedTurnInput = input;
                  async function* generate(): AsyncGenerator<NimiLocalAppTextTurnEvent> {
                    for (const chunk of mockStreamOutput) {
                      yield { type: 'delta', text: chunk } as NimiLocalAppTextTurnEvent;
                    }
                    yield { type: 'completed' } as NimiLocalAppTextTurnEvent;
                  }
                  const iter = generate();
                  return {
                    [Symbol.asyncIterator]: () => iter,
                    cancel: async () => undefined,
                  };
                },
              },
            },
          },
        },
      } as Awaited<ReturnType<RequireRuntimeFn>>;
    };

    const outcome = await runPhotoCurator({
      mode: 'filters',
      assets: REAL_IMMICH_ASSETS,
      albums: REAL_IMMICH_ALBUMS,
      userPrompt: 'Suggest a filter for my best Kyoto photos.',
      onDelta: (delta) => streamedChunks.push(delta),
      requireRuntimeFn: fakeRequireRuntime,
    });

    expect(capturedSlotId).toBe(PHOTO_CURATOR_SLOT_ID);
    expect(capturedTurnInput?.selection).toEqual({ slotId: 'curator' });
    expect(streamedChunks.length).toBe(mockStreamOutput.length);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.suggestedSearch).toEqual({
        mode: 'metadata',
        label: 'Kyoto Fujifilm Favorites',
        metadataFilter: {
          city: 'Kyoto',
          make: 'FUJIFILM',
          isFavorite: true,
        },
      });
    }

    const smartParsed = parseSuggestedSearchFromCuratorOutput(
      'Try this:\n```json\n{"mode":"smart","label":"Autumn Maple Walk","smartQuery":"autumn maple temple kyoto"}\n```',
    );
    expect(smartParsed).toEqual({
      mode: 'smart',
      label: 'Autumn Maple Walk',
      smartQuery: 'autumn maple temple kyoto',
    });
  });

  it('returns connection-required without faking output when Nimi Runtime is disconnected', async () => {
    const blockedRequireRuntime: RequireRuntimeFn = async () => ({
      ok: false,
      reason: 'not-connected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    }) as Awaited<ReturnType<RequireRuntimeFn>>;

    const outcome = await runPhotoCurator({
      mode: 'captions',
      assets: REAL_IMMICH_ASSETS,
      albums: REAL_IMMICH_ALBUMS,
      requireRuntimeFn: blockedRequireRuntime,
    });

    expect(outcome.status).toBe('connection-required');
  });

  it('tracks Shell 0.28 snapshot/viewKey lifecycle independently from Immich server credentials and aborts in-flight curator turns on account switch', async () => {
    const allowlist = new ImmichServerOriginAllowlist(null);
    const store = new ImmichConnectionStore(null, allowlist);
    await store.save({
      serverUrl: 'https://photos.home.example',
      apiKey: 'immich-live-api-key-independent',
      serverVersion: 'v1.132.3',
    });

    const fakeShell = Object.assign(new EventTarget(), {
      snapshot: { revoked: false, view: null },
    }) as unknown as NimiShellElement;
    const onAbortInFlightWork = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();
    const cancelOp1 = vi.fn();

    const detach = attachPassiveNimiLifecycle({
      shell: fakeShell,
      onAbortInFlightWork,
      onTransientDisconnect,
      onAccountSessionCleared,
    });

    // view === null on mount is NOT revocation
    expect(onAccountSessionCleared).not.toHaveBeenCalled();

    const unregisterOp1 = registerActiveNimiOperation(cancelOp1);

    // 1. Transient disconnect (retained: true) aborts in-flight AI work without clearing account state or Immich credentials
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: null,
          viewKey: 'view-account-a',
          retained: true,
          reason: 'transient-disconnect',
        },
      }),
    );
    expect(cancelOp1).toHaveBeenCalledTimes(1);
    expect(onAbortInFlightWork).toHaveBeenCalledTimes(1);
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();
    expect(store.get()?.apiKey).toBe('immich-live-api-key-independent');
    expect(allowlist.isAllowed('https://photos.home.example')).toBe(true);

    // 2. Reconnecting to the SAME viewKey with a new ephemeral scope.viewKey preserves state
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'ephemeral-scope-2' },
          viewKey: 'view-account-a',
          retained: false,
          reason: 'connected',
        },
      }),
    );
    expect(onAccountSessionCleared).not.toHaveBeenCalled();

    // 3. Direct connected viewKey switch (account A -> account B) aborts in-flight runPhotoCurator stream & clears Nimi state
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });
    const streamCancelSpy = vi.fn(async () => undefined);
    const seenDeltas: string[] = [];
    let sessionEpoch = 0;
    let deltaWriteAfterClear = 0;
    onAccountSessionCleared.mockImplementation(() => {
      sessionEpoch += 1;
    });

    const scopeController = new AbortController();
    const capturedEpoch = sessionEpoch;
    let firstChunkDelivered!: () => void;
    const firstChunkReady = new Promise<void>((resolve) => {
      firstChunkDelivered = resolve;
    });

    const inFlightPromise = runPhotoCurator({
      mode: 'story',
      assets: REAL_IMMICH_ASSETS,
      albums: REAL_IMMICH_ALBUMS,
      onDelta: (delta) => {
        if (sessionEpoch !== capturedEpoch) {
          deltaWriteAfterClear += 1;
          return;
        }
        seenDeltas.push(delta);
      },
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: scopeController.signal,
            client: {
              ai: {
                text: {
                  streamTurn: async () => {
                    async function* gen(): AsyncGenerator<NimiLocalAppTextTurnEvent> {
                      yield { type: 'delta', text: 'Kyoto autumn ' } as NimiLocalAppTextTurnEvent;
                      firstChunkDelivered();
                      await secondChunkGate;
                      yield { type: 'delta', text: 'stale-after-switch' } as NimiLocalAppTextTurnEvent;
                      yield { type: 'completed' } as NimiLocalAppTextTurnEvent;
                    }
                    const iter = gen();
                    return {
                      [Symbol.asyncIterator]: () => iter,
                      cancel: streamCancelSpy,
                    };
                  },
                },
              },
            },
          },
        }) as unknown as Awaited<ReturnType<RequireRuntimeFn>>,
    });

    await firstChunkReady;
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'ephemeral-scope-3' },
          viewKey: 'view-account-b',
          retained: false,
          reason: 'connected',
        },
      }),
    );
    releaseSecondChunk();
    const switchedOutcome = await inFlightPromise;
    expect(switchedOutcome.status).toBe('cancelled');
    expect(streamCancelSpy).toHaveBeenCalled();
    expect(seenDeltas).toEqual(['Kyoto autumn ']);
    expect(deltaWriteAfterClear).toBe(0);
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(1);
    expect(store.get()?.apiKey).toBe('immich-live-api-key-independent');

    // 4. reason === 'session-changed' with non-null scope aborts & clears Nimi state
    const cancelOp2 = vi.fn();
    const unregisterOp2 = registerActiveNimiOperation(cancelOp2);
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'ephemeral-scope-4' },
          viewKey: 'view-account-b',
          retained: false,
          reason: 'session-changed',
        },
      }),
    );
    expect(cancelOp2).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(2);
    expect(store.get()?.apiKey).toBe('immich-live-api-key-independent');

    // 5. Explicit signed-out & revoked clear Nimi state without touching Immich server store
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
      }),
    );
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(3);
    fakeShell.dispatchEvent(new CustomEvent('nimi:revoked'));
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(4);
    expect(store.get()?.apiKey).toBe('immich-live-api-key-independent');
    expect(allowlist.isAllowed('https://photos.home.example')).toBe(true);

    unregisterOp2();
    unregisterOp1();
    detach();
  });

  it('handles late-mount snapshot.revoked and initial snapshot.view.viewKey without treating view === null as revocation', () => {
    const revokedShell = Object.assign(new EventTarget(), {
      snapshot: { revoked: true, view: null },
    }) as unknown as NimiShellElement;
    const onClearedRevoked = vi.fn();
    const onAbortRevoked = vi.fn();
    const stopRevoked = attachPassiveNimiLifecycle({
      shell: revokedShell,
      onAbortInFlightWork: onAbortRevoked,
      onAccountSessionCleared: onClearedRevoked,
    });
    expect(onAbortRevoked).toHaveBeenCalledTimes(1);
    expect(onClearedRevoked).toHaveBeenCalledTimes(1);
    stopRevoked();

    const guestShell = Object.assign(new EventTarget(), {
      snapshot: { revoked: false, view: null },
    }) as unknown as NimiShellElement;
    const onClearedGuest = vi.fn();
    const stopGuest = attachPassiveNimiLifecycle({
      shell: guestShell,
      onAccountSessionCleared: onClearedGuest,
    });
    expect(onClearedGuest).not.toHaveBeenCalled();
    stopGuest();

    const mountedViewShell = Object.assign(new EventTarget(), {
      snapshot: { revoked: false, view: { viewKey: 'view-initial-a', scope: null } },
    }) as unknown as NimiShellElement;
    const onClearedSwitch = vi.fn();
    const stopMounted = attachPassiveNimiLifecycle({
      shell: mountedViewShell,
      onAccountSessionCleared: onClearedSwitch,
    });
    expect(onClearedSwitch).not.toHaveBeenCalled();
    mountedViewShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'ephemeral-scope-9' },
          viewKey: 'view-switched-b',
          retained: false,
          reason: 'connected',
        },
      }),
    );
    expect(onClearedSwitch).toHaveBeenCalledTimes(1);
    stopMounted();
  });
});
