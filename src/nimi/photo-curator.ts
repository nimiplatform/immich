import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import type {
  ImmichAlbum,
  ImmichAsset,
  ImmichMetadataSearchFilter,
} from '@/api/immich-client';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const PHOTO_CURATOR_SLOT_ID = 'curator';
export const CURATOR_MAX_TOKENS = 1024;

export type CuratorMode = 'story' | 'captions' | 'filters';

export interface CuratorPrivacySafeAssetRecord {
  readonly id: string;
  readonly fileName: string;
  readonly date: string;
  readonly type: string;
  readonly favorite: boolean;
  readonly city: string | null;
  readonly state: string | null;
  readonly country: string | null;
  readonly camera: string | null;
  readonly lens: string | null;
  readonly exposure: string | null;
  readonly description: string | null;
}

export interface CuratorPrivacySafeAlbumRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly assetCount: number;
  readonly dateSpan: string | null;
}

export interface CuratorPrivacySafeContext {
  readonly assetCount: number;
  readonly albumCount: number;
  readonly activeAlbumName: string | null;
  readonly assets: readonly CuratorPrivacySafeAssetRecord[];
  readonly albums: readonly CuratorPrivacySafeAlbumRecord[];
}

export interface SuggestedImmichSearch {
  readonly mode: 'metadata' | 'smart';
  readonly label: string;
  readonly smartQuery?: string;
  readonly metadataFilter?: Partial<ImmichMetadataSearchFilter>;
}

export type PhotoCuratorOutcome =
  | {
      readonly status: 'completed';
      readonly text: string;
      readonly context: CuratorPrivacySafeContext;
      readonly suggestedSearch: SuggestedImmichSearch | null;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

export const DEFAULT_CURATOR_PROMPTS: Readonly<Record<CuratorMode, string>> = {
  story:
    'Draft a cohesive trip or event album title, short album description, and chronological story highlights from these photos.',
  captions:
    'Write concise, grounded photo captions and a brief journal paragraph using the real dates, locations, and camera details.',
  filters:
    'Suggest the best Immich metadata or smart search filter to explore interesting subsets of this library, and explain why.',
};

function formatCamera(make?: string | null, model?: string | null): string | null {
  const m = make?.trim() ?? '';
  const mod = model?.trim() ?? '';
  if (!m && !mod) return null;
  if (m && mod && mod.toLowerCase().startsWith(m.toLowerCase())) {
    return mod;
  }
  return [m, mod].filter(Boolean).join(' ').trim() || null;
}

function formatExposure(asset: ImmichAsset): string | null {
  const exif = asset.exifInfo;
  if (!exif) return null;
  const parts: string[] = [];
  if (typeof exif.focalLength === 'number' && Number.isFinite(exif.focalLength)) {
    parts.push(`${Math.round(exif.focalLength)}mm`);
  }
  if (typeof exif.fNumber === 'number' && Number.isFinite(exif.fNumber)) {
    parts.push(`f/${exif.fNumber}`);
  }
  if (exif.exposureTime) {
    parts.push(`${exif.exposureTime}s`);
  }
  if (typeof exif.iso === 'number' && Number.isFinite(exif.iso)) {
    parts.push(`ISO ${exif.iso}`);
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

/**
 * Constructs a strictly GPS-stripped, credential-free metadata summary grounded in
 * live assets and albums returned from the user's connected Immich server.
 * Exact GPS latitude & longitude coordinates are NEVER included.
 */
export function buildPrivacySafeCuratorContext(options: {
  readonly assets: readonly ImmichAsset[];
  readonly albums: readonly ImmichAlbum[];
  readonly activeAlbumName?: string | null;
  readonly maxAssets?: number;
  readonly maxAlbums?: number;
}): CuratorPrivacySafeContext {
  const maxAssets = options.maxAssets ?? 24;
  const maxAlbums = options.maxAlbums ?? 12;

  const assets: CuratorPrivacySafeAssetRecord[] = options.assets
    .slice(0, maxAssets)
    .map((asset) => {
      const exif = asset.exifInfo;
      const dateRaw =
        exif?.dateTimeOriginal || asset.localDateTime || asset.fileCreatedAt || '';
      return {
        id: asset.id,
        fileName: asset.originalFileName,
        date: dateRaw.slice(0, 10) || 'unknown-date',
        type: asset.type,
        favorite: Boolean(asset.isFavorite),
        city: exif?.city?.trim() || null,
        state: exif?.state?.trim() || null,
        country: exif?.country?.trim() || null,
        camera: formatCamera(exif?.make, exif?.model),
        lens: exif?.lensModel?.trim() || null,
        exposure: formatExposure(asset),
        description: exif?.description?.trim().slice(0, 140) || null,
      };
    });

  const albums: CuratorPrivacySafeAlbumRecord[] = options.albums
    .slice(0, maxAlbums)
    .map((album) => {
      const start = album.startDate?.slice(0, 10) ?? null;
      const end = album.endDate?.slice(0, 10) ?? null;
      const dateSpan =
        start && end ? (start === end ? start : `${start}..${end}`) : start || end || null;
      return {
        id: album.id,
        name: album.albumName,
        description: album.description.slice(0, 120),
        assetCount: album.assetCount,
        dateSpan,
      };
    });

  return {
    assetCount: options.assets.length,
    albumCount: options.albums.length,
    activeAlbumName: options.activeAlbumName?.trim() || null,
    assets,
    albums,
  };
}

export function buildPhotoCuratorMessages(options: {
  readonly mode: CuratorMode;
  readonly context: CuratorPrivacySafeContext;
  readonly userPrompt?: string;
}): readonly NimiLocalAppTextMessage[] {
  const prompt =
    options.userPrompt?.trim().slice(0, 450) || DEFAULT_CURATOR_PROMPTS[options.mode];

  const assetLines = options.context.assets
    .map((a) => {
      const place = [a.city, a.country].filter(Boolean).join(', ') || 'Location unspecified';
      const gear = [a.camera, a.lens, a.exposure].filter(Boolean).join(' · ') || 'Camera unspecified';
      const desc = a.description ? ` | note:${a.description}` : '';
      return `- ${a.fileName} | ${a.date} | ${place} | ${gear}${a.favorite ? ' | favorite' : ''}${desc}`;
    })
    .join('\n');

  const albumLines = options.context.albums
    .map(
      (al) =>
        `- ${al.name} (${al.assetCount} items${al.dateSpan ? `, ${al.dateSpan}` : ''})${al.description ? `: ${al.description}` : ''}`,
    )
    .join('\n');

  const modeInstructions: Record<CuratorMode, string> = {
    story:
      'Focus on trip/event storytelling: propose an evocative album title, a concise 2-sentence album overview, and chronological story beats grounded strictly in the provided dates, places, and camera notes. Do not invent cities, people, or dates not present in the metadata.',
    captions:
      'Focus on photo captions and journal drafting: write grounded, vivid 1-sentence captions referencing the real filenames, dates, locations, and gear, followed by a short 3-sentence travel/event journal entry.',
    filters: [
      'Focus on Immich search-filter suggestions grounded in the actual cities, countries, cameras, dates, and themes seen in this library.',
      'Explain 2-3 useful queries, then include ONE compact JSON block wrapped in ```json ... ``` using this exact schema so the user can apply it directly:',
      '{"mode":"metadata","label":"Short filter title","metadataFilter":{"city":"...","country":"...","make":"...","model":"...","isFavorite":true,"takenAfter":"YYYY-MM-DD","takenBefore":"YYYY-MM-DD"}}',
      'Or for Immich Smart Search: {"mode":"smart","label":"Short title","smartQuery":"natural language query"}',
      'Only include fields that apply and match the library metadata.',
    ].join('\n'),
  };

  const systemText = [
    'You are Immich Photo Curator (exact GPS coordinates stripped).',
    'Ground every statement strictly in the real Immich server metadata supplied below.',
    modeInstructions[options.mode],
  ].join('\n');

  const userText = [
    `Request: ${prompt}`,
    options.context.activeAlbumName
      ? `Active Album Context: ${options.context.activeAlbumName}`
      : 'Active View: Connected Immich Library',
    `Loaded Assets (${options.context.assets.length} of ${options.context.assetCount} in current view, GPS stripped):`,
    assetLines || '(No assets currently loaded in view)',
    `Connected Immich Albums (${options.context.albums.length} of ${options.context.albumCount}):`,
    albumLines || '(No albums yet)',
  ].join('\n');

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userText },
  ];
}

export function parseSuggestedSearchFromCuratorOutput(
  text: string,
): SuggestedImmichSearch | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(text);
  const candidate = fenced?.[1]?.trim();
  if (!candidate) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 80)
      : 'Suggested Immich Search';

  if (obj.mode === 'smart' && typeof obj.smartQuery === 'string' && obj.smartQuery.trim()) {
    return {
      mode: 'smart',
      label,
      smartQuery: obj.smartQuery.trim().slice(0, 160),
    };
  }

  if (
    obj.mode === 'metadata' &&
    obj.metadataFilter &&
    typeof obj.metadataFilter === 'object' &&
    !Array.isArray(obj.metadataFilter)
  ) {
    const raw = obj.metadataFilter as Record<string, unknown>;
    const filter: Record<string, unknown> = {};
    for (const key of [
      'city',
      'state',
      'country',
      'make',
      'model',
      'lensModel',
      'takenAfter',
      'takenBefore',
    ] as const) {
      if (typeof raw[key] === 'string' && raw[key].trim()) {
        filter[key] = raw[key].trim().slice(0, 120);
      }
    }
    if (typeof raw.isFavorite === 'boolean') {
      filter.isFavorite = raw.isFavorite;
    }
    if (raw.type === 'IMAGE' || raw.type === 'VIDEO') {
      filter.type = raw.type;
    }
    if (Object.keys(filter).length > 0) {
      return {
        mode: 'metadata',
        label,
        metadataFilter: filter as Partial<ImmichMetadataSearchFilter>,
      };
    }
  }

  return null;
}

export async function runPhotoCurator(options: {
  readonly mode: CuratorMode;
  readonly assets: readonly ImmichAsset[];
  readonly albums: readonly ImmichAlbum[];
  readonly activeAlbumName?: string | null;
  readonly userPrompt?: string;
  readonly signal?: AbortSignal;
  readonly isStale?: () => boolean;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<PhotoCuratorOutcome> {
  const context = buildPrivacySafeCuratorContext({
    assets: options.assets,
    albums: options.albums,
    activeAlbumName: options.activeAlbumName,
  });
  const messages = buildPhotoCuratorMessages({
    mode: options.mode,
    context,
    userPrompt: options.userPrompt,
  });

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'Photo Curator',
    slotId: PHOTO_CURATOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted || options.isStale?.()) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  const isCancelled = () =>
    cancelled || options.isStale?.() || options.signal?.aborted || scope.signal.aborted;

  try {
    const { revision, effectiveSelections } = await scope.client.aiConfig.get({ slotId: PHOTO_CURATOR_SLOT_ID });
    if (isCancelled()) return { status: 'cancelled', partialText: '' };

    const resource = effectiveSelections.find(
      (item) => item.capabilityContract === 'text.generate' && item.state === 'ready',
    )?.resource;
    if (!revision.trim() || !resource) {
      throw new Error('Choose a ready text model in Nimi Center and try again.');
    }

    if (resource.oneofKind === 'cloud') {
      const { connector, target } = resource.cloud;
      const { provider, label } = connector;
      const destination = `Cloud model: ${provider} (${label}) · ${target.target.modelId}`;
      const approved = window.confirm(
        `${destination}\n\n` +
        `Send your request and metadata? Photos: ${context.assets.length}. Albums: ${context.albums.length}.\n` +
        'This includes filenames, dates, city and country, camera settings, favorites, descriptions and album names. Images and GPS fields are excluded.',
      );
      if (!approved || isCancelled()) return { status: 'cancelled', partialText: '' };
    } else if (resource.oneofKind !== 'local') {
      throw new Error('Choose a supported model in Nimi Center.');
    }

    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: PHOTO_CURATOR_SLOT_ID, expectedRevision: revision },
      ...(resource.oneofKind === 'local' ? { routePolicy: 'local-only' } : {}),
      messages: [...messages],
      maxTokens: CURATOR_MAX_TOKENS,
      temperature: 0.35,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (isCancelled()) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (isCancelled()) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Photo Curator generation failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const trimmed = accumulated.trim();
        if (!trimmed) {
          return {
            status: 'failed',
            message: 'The model returned an empty response. Check your selection in Nimi Center.',
            partialText: '',
          };
        }
        return {
          status: 'completed',
          text: trimmed,
          context,
          suggestedSearch: parseSuggestedSearchFromCuratorOutput(trimmed),
        };
      }
    }

    if (isCancelled()) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const trimmed = accumulated.trim();
    if (!trimmed) {
      return {
        status: 'failed',
        message: 'The model finished without returning text.',
        partialText: '',
      };
    }

    return {
      status: 'completed',
      text: trimmed,
      context,
      suggestedSearch: parseSuggestedSearchFromCuratorOutput(trimmed),
    };
  } catch (cause) {
    if (isCancelled()) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: cause instanceof Error ? cause.message : String(cause),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
