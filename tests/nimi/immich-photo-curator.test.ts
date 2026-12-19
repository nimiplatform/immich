import type { NimiLocalAppTextTurnEvent, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { describe, expect, it } from 'vitest';
import type { ImmichAlbum, ImmichAsset } from '@/api/immich-client';
import {
  buildPhotoCuratorMessages,
  buildPrivacySafeCuratorContext,
  parseSuggestedSearchFromCuratorOutput,
  PHOTO_CURATOR_SLOT_ID,
  runPhotoCurator,
} from '@/nimi/photo-curator';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, type RequireRuntimeFn } from '@/nimi/runtime';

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
});
