import { describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createSeedLibraryState } from '@/core/seed';
import {
  buildPhotoCuratorMessages,
  CURATOR_MAX_TOKENS,
  LOCAL_PHOTO_CURATOR_SLOT_ID,
  parseCuratorResponse,
  runLocalPhotoCurator,
} from './curator';
import {
  dispatchImmichLibraryOperation,
  IMMICH_INTEGRATION_ID,
  IMMICH_INTEGRATION_OPERATIONS,
  LIBRARY_GET_STATS_OP,
  LIBRARY_LIST_ALBUMS_OP,
  serveImmichLibraryIntegrationScope,
} from './library-provider';
import {
  attachPassiveNimiLifecycle,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  registerActiveNimiOperation,
} from './runtime';

describe('Immich On-Device Album Curator (strict local_only)', () => {
  it('strips exact GPS latitude/longitude coordinates before constructing model prompt', () => {
    const state = createSeedLibraryState();
    const { messages, payload } = buildPhotoCuratorMessages(
      state,
      'Create a golden hour album',
    );

    expect(payload.gpsCoordinatesStripped).toBe(12);
    const joined = messages.map((m) => m.text).join('\n');
    expect(joined).toContain('Kyoto Autumn Torii');
    expect(joined).not.toContain('34.9671');
    expect(joined).not.toContain('135.7727');
    expect(joined).not.toContain('46.5935');
    expect(joined).not.toContain('-121.8081');
  });

  it('parses valid structured JSON, truncated/malformed JSON, and Markdown cleanly without leaking raw braces', () => {
    const state = createSeedLibraryState();

    // 1. Valid fenced JSON
    const valid = parseCuratorResponse(
      `\`\`\`json
      {
        "title": "Dusk & Glow",
        "description": "Warm light across shrines, coasts, and alpine ridges.",
        "moodTags": ["golden-hour", "warm", "travel"],
        "photoIds": ["im-photo-01", "im-photo-03"],
        "captions": [
          {"photoId": "im-photo-01", "caption": "Vermilion torii glowing softly as evening settles over Kyoto."},
          {"photoId": "im-photo-03", "caption": "Sunrise painting the Bernese Oberland peaks gold."}
        ]
      }
      \`\`\``,
      state.photos,
    );
    expect(valid).not.toBeNull();
    expect(valid?.title).toBe('Dusk & Glow');
    expect(valid?.photoIds).toEqual(['im-photo-01', 'im-photo-03']);
    expect(valid?.captions[0].caption).toContain('Vermilion torii');

    // 2. Malformed/truncated JSON emitted by small local model
    const truncated = parseCuratorResponse(
      `{"title": "Twilight Reflections", "description": "Rainy streets and coastal dusk light.", "moodTags": ["twilight", "neon"], "photoIds": ["im-photo-02", "im-photo-05"], "captions": [{"photoId": "im-photo-02", "caption": "Shinjuku neon mirrored across rain-slicked pavement."`,
      state.photos,
    );
    expect(truncated).not.toBeNull();
    expect(truncated?.title).toBe('Twilight Reflections');
    expect(truncated?.title).not.toContain('{');
    expect(truncated?.description).not.toContain('"title"');
    expect(truncated?.photoIds).toEqual(['im-photo-02', 'im-photo-05']);
    expect(truncated?.captions[0].caption).toBe(
      'Shinjuku neon mirrored across rain-slicked pavement.',
    );

    // 3. Markdown prose fallback
    const markdown = parseCuratorResponse(
      `## Quiet Nordic & Alpine Mornings
Early fog and clean sunlight from Norway and Switzerland.
- im-photo-08: Still fjord water mirroring the solitary red boathouse at dawn.
- Swiss Alps Golden Ridge: First light catching the granite peaks above valley mist.`,
      state.photos,
    );
    expect(markdown).not.toBeNull();
    expect(markdown?.title).toBe('Quiet Nordic & Alpine Mornings');
    expect(markdown?.title).not.toContain('{');
    expect(markdown?.photoIds).toContain('im-photo-08');
    expect(markdown?.photoIds).toContain('im-photo-03');

    // 4. Empty text must return null (never fake success)
    expect(parseCuratorResponse('   ', state.photos)).toBeNull();
  });

  it('gates generation on requireNimiRuntime with slot_id local_photo_curator and streams results cleanly', async () => {
    const state = createSeedLibraryState();

    // Connection-required path
    const blockedReq = vi.fn().mockResolvedValue({
      ok: false,
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      actionHint: 'Connect a local model in Nimi Center.',
    });
    const blockedOutcome = await runLocalPhotoCurator({
      state,
      userPrompt: 'Curate night photos',
      requireRuntimeFn: blockedReq,
    });
    expect(blockedOutcome.status).toBe('connection-required');
    expect(blockedReq).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'On-Device Album Curator',
        slotId: LOCAL_PHOTO_CURATOR_SLOT_ID,
      }),
    );

    // Streaming success path
    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'delta',
          text: '{"title":"Starlight Journeys","description":"Clear night skies from Iceland to Wadi Rum.",',
        };
        yield {
          type: 'delta',
          text: '"moodTags":["night","stars"],"photoIds":["im-photo-04","im-photo-11"],"captions":[{"photoId":"im-photo-04","caption":"Emerald aurora ribbon over glacial ice."}]}',
        };
        yield { type: 'completed' };
      },
    });
    const controller = new AbortController();
    const okReq = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: controller.signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    });

    const deltas: string[] = [];
    const okOutcome = await runLocalPhotoCurator({
      state,
      userPrompt: 'Night skies',
      onDelta: (d) => deltas.push(d),
      requireRuntimeFn: okReq,
    });

    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: LOCAL_PHOTO_CURATOR_SLOT_ID },
        maxTokens: CURATOR_MAX_TOKENS,
      }),
    );
    expect(deltas).toHaveLength(2);
    expect(okOutcome.status).toBe('completed');
    if (okOutcome.status === 'completed') {
      expect(okOutcome.proposal.title).toBe('Starlight Journeys');
      expect(okOutcome.proposal.photoIds).toEqual(['im-photo-04', 'im-photo-11']);
    }

    // Real model failure path (never fakes success)
    const failStreamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'failed',
          reasonCode: 'LOCAL_MODEL_NOT_LOADED',
          actionHint: 'Load a local GGUF model first',
        };
      },
    });
    const failOutcome = await runLocalPhotoCurator({
      state,
      userPrompt: 'Night skies',
      requireRuntimeFn: vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: { ai: { text: { streamTurn: failStreamTurn } } },
        } as unknown as NimiAppScope,
      }),
    });
    expect(failOutcome.status).toBe('failed');
    if (failOutcome.status === 'failed') {
      expect(failOutcome.message).toContain('LOCAL_MODEL_NOT_LOADED');
    }
  });
});

describe('Immich passive lifecycle & privacy-safe integration provider', () => {
  it('retains local library state on transient disconnect while aborting in-flight AI work', () => {
    const shell = document.createElement('div') as unknown as NimiShellElement;
    const onTransient = vi.fn();
    const onCleared = vi.fn();
    const cancelOp = vi.fn();

    registerActiveNimiOperation(cancelOp);
    const detach = attachPassiveNimiLifecycle({
      shell,
      onTransientDisconnect: onTransient,
      onAccountSessionCleared: onCleared,
    });

    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true },
      }),
    );

    expect(cancelOp).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();

    detach();
  });

  it('declares read-only non-retrying operations and never exposes raw GPS coordinates', () => {
    expect(IMMICH_INTEGRATION_ID).toBe('io.github.nimiplatform.immich.library.v1');
    for (const op of IMMICH_INTEGRATION_OPERATIONS) {
      expect(op.effect).toBe('read');
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }

    const state = createSeedLibraryState();
    const reader = { readState: () => state };

    const albumsOut = dispatchImmichLibraryOperation(
      reader,
      LIBRARY_LIST_ALBUMS_OP,
      '{}',
    );
    const statsOut = dispatchImmichLibraryOperation(
      reader,
      LIBRARY_GET_STATS_OP,
      '{}',
    );

    const serialized = JSON.stringify({ albumsOut, statsOut });
    expect(serialized).not.toContain('latitude');
    expect(serialized).not.toContain('longitude');
    expect(serialized).not.toContain('34.9671');
    expect(serialized).not.toContain('135.7727');

    expect('albumCount' in albumsOut && albumsOut.albumCount).toBe(4);
    expect('activePhotoCount' in statsOut && statsOut.activePhotoCount).toBe(12);

    expect(() =>
      dispatchImmichLibraryOperation(reader, 'library.delete_all', '{}'),
    ).toThrow('IMMICH_UNSUPPORTED_OPERATION');
    expect(() =>
      dispatchImmichLibraryOperation(reader, LIBRARY_LIST_ALBUMS_OP, '{bad'),
    ).toThrow('IMMICH_INVALID_INPUT');
  });

  it('registers, polls, completes, and unregisters integration provider cleanly', async () => {
    const state = createSeedLibraryState();
    const abortController = new AbortController();
    let pollCalls = 0;

    const completeProvider = vi.fn().mockImplementation(async () => {
      abortController.abort();
    });
    const unregisterProvider = vi.fn().mockResolvedValue(undefined);
    const registerProvider = vi
      .fn()
      .mockResolvedValue({ targetRef: 'target-immich-1' });
    const pollProvider = vi.fn().mockImplementation(async () => {
      pollCalls += 1;
      if (pollCalls === 1) {
        return {
          calls: [
            {
              callId: 'call-1',
              targetRef: 'target-immich-1',
              operation: LIBRARY_GET_STATS_OP,
              inputJson: '{}',
            },
          ],
        };
      }
      return { calls: [] };
    });

    const provider = {
      registerProvider,
      unregisterProvider,
      pollProvider,
      completeProvider,
    } as unknown as NimiAppIntegrationProvider;

    await serveImmichLibraryIntegrationScope(
      provider,
      { readState: () => state },
      abortController.signal,
    );

    expect(registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: IMMICH_INTEGRATION_ID }),
    );
    expect(completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-1',
        errorCode: '',
      }),
    );
    const completedPayload = completeProvider.mock.calls[0][0].resultJson as string;
    expect(completedPayload).toContain('"activePhotoCount":12');
    expect(completedPayload).not.toContain('latitude');
    expect(unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-immich-1',
    });
  });
});
