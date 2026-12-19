import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  buildPrivacySafeLibrarySummary,
  type PrivacySafeLibraryPayload,
} from '@/core/library';
import type { ImmichLibraryState, PhotoAlbum, PhotoAsset } from '@/core/types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const LOCAL_PHOTO_CURATOR_SLOT_ID = 'local_photo_curator';
export const CURATOR_MAX_TOKENS = 1200;

export const SAMPLE_CURATOR_PROMPT =
  'Curate a warm golden-hour & atmospheric travel album from my favorite sunset, mountain, and evening shots, and craft a concise memory caption for each selected photo.';

export interface CuratedPhotoCaption {
  readonly photoId: string;
  readonly caption: string;
}

export interface ParsedCuratorProposal {
  readonly title: string;
  readonly description: string;
  readonly moodTags: readonly string[];
  readonly photoIds: readonly string[];
  readonly captions: readonly CuratedPhotoCaption[];
  readonly rawText: string;
}

export type CuratorOutcome =
  | {
      readonly status: 'completed';
      readonly proposal: ParsedCuratorProposal;
      readonly payload: PrivacySafeLibraryPayload;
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

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function cleanHumanText(value: string, maxLen: number): string {
  return value
    .replace(/```(?:json)?/gi, '')
    .replace(/^\s*[{[]+\s*/u, '')
    .replace(/\s*[}\]]+\s*$/u, '')
    .replace(/"(?:title|description|moodTags|photoIds|captions)"\s*:\s*/gi, '')
    .replace(/\*\*/gu, '')
    .replace(/^["'`]+|["'`,]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLen);
}

function looksLikeRawJsonLeak(text: string): boolean {
  const t = text.trim();
  return (
    t.startsWith('{') ||
    t.startsWith('[') ||
    /"title"\s*:/i.test(t) ||
    /"photoIds"\s*:/i.test(t) ||
    /"captions"\s*:/i.test(t)
  );
}

function matchPhotosFromText(
  text: string,
  activePhotos: readonly PhotoAsset[],
  promptHint?: string,
): PhotoAsset[] {
  const lower = text.toLowerCase();
  const matched: PhotoAsset[] = [];
  const seen = new Set<string>();

  const pushUnique = (photo: PhotoAsset) => {
    if (!seen.has(photo.id)) {
      seen.add(photo.id);
      matched.push(photo);
    }
  };

  // 1. Direct photo ID match
  for (const photo of activePhotos) {
    if (lower.includes(photo.id.toLowerCase())) {
      pushUnique(photo);
    }
  }

  // 2. Title or city match in model response
  for (const photo of activePhotos) {
    if (
      lower.includes(photo.title.toLowerCase()) ||
      (photo.location.city.length >= 4 &&
        lower.includes(photo.location.city.toLowerCase()))
    ) {
      pushUnique(photo);
    }
  }

  // 3. Fallback keyword relevance against prompt + response
  if (matched.length < 2) {
    const combined = `${lower} ${(promptHint ?? '').toLowerCase()}`;
    const scored = activePhotos
      .map((photo) => {
        const tokens = [
          ...photo.tags,
          photo.location.city,
          photo.location.country,
          photo.title,
        ]
          .join(' ')
          .toLowerCase()
          .split(/[^a-z0-9]+/u)
          .filter((w) => w.length >= 3);
        let score = photo.favorite ? 1 : 0;
        for (const token of new Set(tokens)) {
          if (combined.includes(token)) score += 2;
        }
        return { photo, score };
      })
      .sort((a, b) => b.score - a.score);

    for (const entry of scored.slice(0, 4)) {
      pushUnique(entry.photo);
    }
  }

  return matched.slice(0, 6);
}

function defaultMemoryCaption(photo: PhotoAsset): string {
  if (photo.caption.trim()) return photo.caption.trim();
  const place =
    photo.location.city && photo.location.city !== 'Local Library'
      ? ` in ${photo.location.city}`
      : '';
  return `${photo.title}${place}, captured on ${photo.exif.cameraModel}.`;
}

/**
 * Builds a compact, strictly GPS-stripped prompt friendly to small on-device models.
 * Zero GPS latitude/longitude coordinates ever enter the prompt.
 */
export function buildPhotoCuratorMessages(
  state: ImmichLibraryState,
  userPrompt: string,
): {
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly payload: PrivacySafeLibraryPayload;
} {
  const payload = buildPrivacySafeLibrarySummary(state);
  const cleanPrompt = userPrompt.trim().slice(0, 420) || SAMPLE_CURATOR_PROMPT;

  const catalogLines = payload.photos
    .slice(0, 16)
    .map(
      (p) =>
        `${p.id} | ${p.title} | ${p.city}, ${p.country} | ${p.date} | ${p.camera} | tags:${p.tags.slice(0, 4).join(',')}${p.favorite ? ' | fav' : ''}`,
    )
    .join('\n');

  const systemText = [
    'You are Immich On-Device Album Curator running strictly locally (GPS stripped).',
    'Select 3-5 matching photo IDs from the local catalog and write warm 1-sentence memory captions.',
    'Return ONLY valid JSON with these exact keys:',
    '{"title":string,"description":string,"moodTags":string[],"photoIds":string[],"captions":[{"photoId":string,"caption":string}]}',
    'Use ONLY photo IDs that exist in the catalog. Keep description <= 2 sentences.',
  ].join('\n');

  const userText = [
    `Request: ${cleanPrompt}`,
    `Existing albums: ${payload.existingAlbumTitles.join(', ') || 'None'}`,
    'Local Photo Catalog (GPS coordinates stripped):',
    catalogLines || '(empty library)',
  ].join('\n');

  return {
    payload,
    messages: [
      { role: 'system', text: systemText },
      { role: 'user', text: userText },
    ],
  };
}

/**
 * Parses structured JSON from the on-device model with resilient malformed/truncated JSON
 * field extraction & Markdown fallback.
 * - Never displays raw `{"title":` braces in parsed fields.
 * - Returns `null` when rawText is empty (never fakes success).
 */
export function parseCuratorResponse(
  rawText: string,
  photos: readonly PhotoAsset[],
  promptHint?: string,
): ParsedCuratorProposal | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const activePhotos = photos.filter((p) => !p.trashed);
  const photoById = new Map(activePhotos.map((p) => [p.id, p]));

  const normalizeSelection = (
    rawIds: readonly string[],
    rawCaptions: readonly { photoId: string; caption: string }[],
  ): {
    readonly photoIds: readonly string[];
    readonly captions: readonly CuratedPhotoCaption[];
  } => {
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of rawIds) {
      if (photoById.has(id) && !seen.has(id)) {
        seen.add(id);
        validIds.push(id);
      }
    }
    for (const c of rawCaptions) {
      if (photoById.has(c.photoId) && !seen.has(c.photoId)) {
        seen.add(c.photoId);
        validIds.push(c.photoId);
      }
    }

    const finalPhotos =
      validIds.length > 0
        ? validIds.map((id) => photoById.get(id)!).slice(0, 6)
        : matchPhotosFromText(trimmed, activePhotos, promptHint);

    const captionMap = new Map<string, string>();
    for (const item of rawCaptions) {
      const cleaned = cleanHumanText(item.caption, 200);
      if (
        photoById.has(item.photoId) &&
        cleaned &&
        !looksLikeRawJsonLeak(cleaned)
      ) {
        captionMap.set(item.photoId, cleaned);
      }
    }

    const captions: CuratedPhotoCaption[] = finalPhotos.map((photo) => ({
      photoId: photo.id,
      caption: captionMap.get(photo.id) ?? defaultMemoryCaption(photo),
    }));

    return {
      photoIds: finalPhotos.map((p) => p.id),
      captions,
    };
  };

  // Attempt 1: Valid JSON (with or without markdown fences)
  try {
    const candidate = stripJsonFence(trimmed);
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? cleanHumanText(parsed.title, 72)
          : 'Curated Local Memories';
      const description =
        typeof parsed.description === 'string' && parsed.description.trim()
          ? cleanHumanText(parsed.description, 240)
          : 'An on-device curated collection highlighting light, mood, and place across your local photo library.';
      const moodTags = Array.isArray(parsed.moodTags)
        ? parsed.moodTags
            .map((t) => cleanHumanText(String(t ?? ''), 24))
            .filter(Boolean)
            .slice(0, 5)
        : ['golden-hour', 'memories', 'curated'];

      const rawIds = Array.isArray(parsed.photoIds)
        ? parsed.photoIds.map((id) => String(id ?? '').trim()).filter(Boolean)
        : [];

      const rawCaptions: { photoId: string; caption: string }[] = [];
      if (Array.isArray(parsed.captions)) {
        for (const item of parsed.captions) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const obj = item as Record<string, unknown>;
            const pid = String(obj.photoId ?? obj.id ?? '').trim();
            const cap = String(obj.caption ?? obj.text ?? '').trim();
            if (pid && cap) rawCaptions.push({ photoId: pid, caption: cap });
          }
        }
      } else if (
        parsed.captions &&
        typeof parsed.captions === 'object' &&
        !Array.isArray(parsed.captions)
      ) {
        for (const [pid, cap] of Object.entries(
          parsed.captions as Record<string, unknown>,
        )) {
          if (pid && typeof cap === 'string' && cap.trim()) {
            rawCaptions.push({ photoId: pid, caption: cap.trim() });
          }
        }
      }

      const normalized = normalizeSelection(rawIds, rawCaptions);
      return {
        title: title || 'Curated Local Memories',
        description,
        moodTags: moodTags.length > 0 ? moodTags : ['memories', 'curated'],
        photoIds: normalized.photoIds,
        captions: normalized.captions,
        rawText: trimmed,
      };
    }
  } catch {
    // Fall through to resilient malformed/truncated JSON extractor.
  }

  // Attempt 1.5: Resilient field extraction for truncated or slightly malformed JSON
  if (
    trimmed.includes('"title"') ||
    trimmed.includes('"description"') ||
    trimmed.includes('"photoIds"') ||
    trimmed.includes('"captions"')
  ) {
    const extractField = (key: string): string | null => {
      const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'u').exec(
        trimmed,
      );
      if (!m) return null;
      return m[1]
        .replace(/\\n/gu, ' ')
        .replace(/\\"/gu, '"')
        .replace(/\\\\/gu, '\\')
        .trim();
    };

    const extractArrayStrings = (key: string): string[] => {
      const block = new RegExp(
        `"${key}"\\s*:\\s*\\[([\\s\\S]*?)(?:\\]|"captions"|"moodTags"|$)`,
        'u',
      ).exec(trimmed);
      if (!block) return [];
      const items: string[] = [];
      const re = /"((?:[^"\\]|\\.)*)"/gu;
      let match: RegExpExecArray | null;
      while ((match = re.exec(block[1])) !== null) {
        const val = match[1]
          .replace(/\\"/gu, '"')
          .replace(/\\\\/gu, '\\')
          .trim();
        if (
          val &&
          !/^(?:title|description|moodTags|photoIds|captions|photoId|caption)$/u.test(
            val,
          )
        ) {
          items.push(val);
        }
      }
      return items;
    };

    const rawCaptions: { photoId: string; caption: string }[] = [];
    const capPairRe =
      /"photoId"\s*:\s*"([^"]+)"\s*,\s*"caption"\s*:\s*"((?:[^"\\]|\\.)*)"/gu;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = capPairRe.exec(trimmed)) !== null) {
      rawCaptions.push({
        photoId: pairMatch[1].trim(),
        caption: pairMatch[2]
          .replace(/\\"/gu, '"')
          .replace(/\\n/gu, ' ')
          .trim(),
      });
    }

    const jTitle = extractField('title');
    const jDesc = extractField('description');
    const jMood = extractArrayStrings('moodTags').slice(0, 5);
    const jIds = extractArrayStrings('photoIds');

    const normalized = normalizeSelection(jIds, rawCaptions);
    return {
      title:
        (jTitle && cleanHumanText(jTitle, 72)) || 'Curated Local Memories',
      description:
        (jDesc && cleanHumanText(jDesc, 240)) ||
        'An on-device curated collection gathered from your local photo library.',
      moodTags:
        jMood.length > 0 ? jMood : ['curated', 'memories', 'on-device'],
      photoIds: normalized.photoIds,
      captions: normalized.captions,
      rawText: trimmed,
    };
  }

  // Attempt 2: Clean Markdown / plain-text fallback (never leaks raw JSON braces)
  const lines = trimmed
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !/^```/u.test(l) && !/^[{}[\],]+$/u.test(l));

  const headingMatch = /^#{1,3}\s+(.+)$/mu.exec(trimmed);
  const titleLabelMatch = /(?:album\s*title|title)\s*[:\-]\s*(.+)/iu.exec(
    trimmed,
  );
  const rawTitle =
    titleLabelMatch?.[1] ??
    headingMatch?.[1] ??
    lines.find((l) => !looksLikeRawJsonLeak(l)) ??
    'Curated Local Memories';
  const title =
    cleanHumanText(rawTitle, 72) || 'Curated Local Memories';

  const proseLines = lines
    .filter(
      (l) =>
        !/^#{1,3}\s+|^[-*•]\s+|^\d+\.\s+/u.test(l) &&
        !looksLikeRawJsonLeak(l) &&
        cleanHumanText(l, 72) !== title,
    )
    .map((l) => cleanHumanText(l, 200))
    .filter(Boolean);

  const description =
    proseLines.slice(0, 2).join(' ').slice(0, 240) ||
    'A locally curated photo memory album assembled strictly on-device with GPS coordinates stripped.';

  // Extract inline bullet captions referencing photo IDs or titles
  const rawCaptions: { photoId: string; caption: string }[] = [];
  for (const line of lines) {
    for (const photo of activePhotos) {
      const idIdx = line.toLowerCase().indexOf(photo.id.toLowerCase());
      const titleIdx = line.toLowerCase().indexOf(photo.title.toLowerCase());
      if (idIdx !== -1 || titleIdx !== -1) {
        const afterColon = line.split(/[:—–-]\s+/u).slice(1).join(' — ').trim();
        const cleanedCap = cleanHumanText(afterColon, 180);
        if (cleanedCap.length >= 12 && !looksLikeRawJsonLeak(cleanedCap)) {
          rawCaptions.push({ photoId: photo.id, caption: cleanedCap });
        }
      }
    }
  }

  const normalized = normalizeSelection([], rawCaptions);

  return {
    title: looksLikeRawJsonLeak(title) ? 'Curated Local Memories' : title,
    description: looksLikeRawJsonLeak(description)
      ? 'A locally curated photo memory album assembled strictly on-device.'
      : description,
    moodTags: ['curated', 'memories', 'local-only'],
    photoIds: normalized.photoIds,
    captions: normalized.captions,
    rawText: trimmed,
  };
}

/**
 * Converts a parsed curator proposal into a persisted local PhotoAlbum and caption patch map.
 */
export function createAlbumAndCaptionsFromProposal(
  proposal: ParsedCuratorProposal,
  now: Date = new Date(),
): {
  readonly album: PhotoAlbum;
  readonly captionUpdates: Readonly<Record<string, string>>;
} {
  const iso = now.toISOString();
  const album: PhotoAlbum = {
    id: `album-ai-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    title: proposal.title.trim() || 'Curated Local Memories',
    description: proposal.description.trim(),
    photoIds: [...proposal.photoIds],
    createdAt: iso,
    updatedAt: iso,
    curatedByAi: true,
  };

  const captionUpdates: Record<string, string> = {};
  for (const entry of proposal.captions) {
    if (entry.photoId && entry.caption.trim()) {
      captionUpdates[entry.photoId] = entry.caption.trim();
    }
  }

  return { album, captionUpdates };
}

/**
 * Invokes the strictly local-only `local_photo_curator` AI slot on demand.
 * - Gates with `requireNimiRuntime({ feature: 'On-Device Album Curator', slotId: 'local_photo_curator' })`
 * - Strips exact GPS coordinates before prompting
 * - Calls `scope.client.ai.text.streamTurn` (`text.generate`) with `maxTokens: 1200`
 * - Never fakes success on runtime disconnect or empty/error output.
 */
export async function runLocalPhotoCurator(options: {
  readonly state: ImmichLibraryState;
  readonly userPrompt: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<CuratorOutcome> {
  const { messages, payload } = buildPhotoCuratorMessages(
    options.state,
    options.userPrompt,
  );

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'On-Device Album Curator',
    slotId: LOCAL_PHOTO_CURATOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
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
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: LOCAL_PHOTO_CURATOR_SLOT_ID },
      messages: [...messages],
      maxTokens: CURATOR_MAX_TOKENS,
      temperature: 0.35,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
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
          message: `${event.reasonCode || 'On-device album curation failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const parsed = parseCuratorResponse(
          accumulated,
          options.state.photos,
          options.userPrompt,
        );
        if (!parsed) {
          return {
            status: 'failed',
            message:
              'On-device model returned an empty curation response. Please verify a local model is loaded and try again.',
            partialText: '',
          };
        }
        return { status: 'completed', proposal: parsed, payload };
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const parsed = parseCuratorResponse(
      accumulated,
      options.state.photos,
      options.userPrompt,
    );
    if (!parsed) {
      return {
        status: 'failed',
        message: 'On-device model finished without returning album curation text.',
        partialText: '',
      };
    }

    return { status: 'completed', proposal: parsed, payload };
  } catch (cause) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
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
