import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Lock,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { buildPrivacySafeLibrarySummary } from '@/core/library';
import type { ImmichLibraryState, PhotoAlbum, PhotoAsset } from '@/core/types';
import {
  createAlbumAndCaptionsFromProposal,
  LOCAL_PHOTO_CURATOR_SLOT_ID,
  runLocalPhotoCurator,
  SAMPLE_CURATOR_PROMPT,
  type ParsedCuratorProposal,
} from '@/nimi/curator';
import type { RequireRuntimeFn } from '@/nimi/runtime';

interface CuratorDrawerProps {
  readonly open: boolean;
  readonly state: ImmichLibraryState;
  readonly onClose: () => void;
  readonly onSaveCuratedAlbum: (
    album: PhotoAlbum,
    captionUpdates: Readonly<Record<string, string>>,
  ) => void;
  readonly onOpenSavedAlbum?: (albumId: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const CuratorDrawer: React.FC<CuratorDrawerProps> = ({
  open,
  state,
  onClose,
  onSaveCuratedAlbum,
  onOpenSavedAlbum,
  requireRuntimeFn,
}) => {
  const [promptInput, setPromptInput] = useState('');
  const [showPayload, setShowPayload] = useState(false);
  const [running, setRunning] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [proposal, setProposal] = useState<ParsedCuratorProposal | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedAlbumId, setSavedAlbumId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const privacyPayload = useMemo(
    () => buildPrivacySafeLibrarySummary(state),
    [state],
  );

  const photoById = useMemo(
    () => new Map<string, PhotoAsset>(state.photos.map((p) => [p.id, p])),
    [state.photos],
  );

  if (!open) return null;

  const handleGenerate = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMessage(null);
    setSavedNotice(null);
    setSavedAlbumId(null);
    setStreamPreview('');
    setProposal(null);

    const outcome = await runLocalPhotoCurator({
      state,
      userPrompt: promptInput.trim() || SAMPLE_CURATOR_PROMPT,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        setStreamPreview(accumulated);
      },
      requireRuntimeFn,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setRunning(false);

    if (outcome.status === 'completed') {
      setProposal(outcome.proposal);
      setStreamPreview('');
      setErrorMessage(null);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      if (outcome.partialText) {
        setStreamPreview(outcome.partialText);
      }
    } else if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        setStreamPreview(outcome.partialText);
      }
    } else if (outcome.status === 'connection-required') {
      // `<nimi-shell>` slides out contextual local-model guidance cleanly.
      setErrorMessage(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleSave = () => {
    if (!proposal) return;
    const { album, captionUpdates } =
      createAlbumAndCaptionsFromProposal(proposal);
    onSaveCuratedAlbum(album, captionUpdates);
    setSavedAlbumId(album.id);
    setSavedNotice(
      `Created album “${album.title}” with ${album.photoIds.length} photos and saved ${Object.keys(captionUpdates).length} memory captions.`,
    );
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--im-surface)',
        borderColor: 'var(--im-border-strong)',
      }}
      data-testid="im-ai-drawer"
      role="dialog"
      aria-label="On-Device Album Curator & Memory Captioner"
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 border-b px-5 py-4"
        style={{
          borderColor: 'var(--im-border)',
          backgroundColor: 'var(--im-surface-muted)',
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
            <h2 className="text-sm font-semibold">
              On-Device Album Curator &amp; Memory Captioner
            </h2>
          </div>
          <div
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
            style={{
              borderColor: 'var(--im-accent-border)',
              backgroundColor: 'var(--im-accent-soft)',
              color: 'var(--im-accent)',
            }}
          >
            <Lock className="h-3 w-3" />
            <span>Strictly On-Device (local_only · GPS Stripped Before Prompting)</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            handleCancel();
            onClose();
          }}
          aria-label="Close On-Device Album Curator drawer"
          className="rounded-lg border p-1.5 transition hover:opacity-80"
          style={{ borderColor: 'var(--im-border-strong)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="im-scrollbar flex-1 space-y-4 overflow-y-auto p-5 text-xs">
        {/* On-Demand Local Model Pill */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
          style={{
            borderColor: 'var(--im-border)',
            backgroundColor: 'var(--im-surface-muted)',
          }}
        >
          <div>
            <div className="text-[11px] font-semibold">On-Device Inference Model</div>
            <div className="text-[11px]" style={{ color: 'var(--im-text-subtle)' }}>
              Slot <code className="im-mono">{LOCAL_PHOTO_CURATOR_SLOT_ID}</code> ·{' '}
              <code className="im-mono">local_only: true</code>
            </div>
          </div>
          <nimi-model-pill slot-id={LOCAL_PHOTO_CURATOR_SLOT_ID}></nimi-model-pill>
        </div>

        {/* Inspectable GPS-Stripped Library Payload */}
        <div className="rounded-xl border" style={{ borderColor: 'var(--im-border)' }}>
          <button
            type="button"
            onClick={() => setShowPayload((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[11px] font-medium"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--im-green)' }} />
              <span>
                Inspect GPS-Stripped Metadata ({privacyPayload.gpsCoordinatesStripped} exact GPS coords stripped)
              </span>
            </span>
            {showPayload ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
          {showPayload && (
            <pre
              className="im-mono max-h-44 overflow-auto border-t p-3 text-[10px] leading-relaxed"
              style={{
                borderColor: 'var(--im-border)',
                backgroundColor: 'var(--im-surface-muted)',
                color: 'var(--im-text-muted)',
              }}
            >
              {JSON.stringify(privacyPayload, null, 2)}
            </pre>
          )}
        </div>

        {/* Sample Prompt Chip & Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-semibold" htmlFor="im-ai-prompt">
              Curation Prompt
            </label>
            <button
              type="button"
              onClick={() => setPromptInput(SAMPLE_CURATOR_PROMPT)}
              data-testid="im-ai-sample-btn"
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition hover:border-[var(--im-accent)]"
              style={{
                borderColor: 'var(--im-accent-border)',
                backgroundColor: 'var(--im-accent-soft)',
                color: 'var(--im-accent)',
              }}
            >
              Use Sample Curation Prompt
            </button>
          </div>

          <textarea
            id="im-ai-prompt"
            data-testid="im-ai-input"
            rows={3}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Describe an album mood, trip theme, or captioning style for your local photos..."
            className="im-input w-full resize-none px-3 py-2 text-xs leading-relaxed"
            disabled={running}
          />
        </div>

        {/* Generate / Stop Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={running}
            data-testid="im-ai-generate-btn"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: 'var(--im-accent)' }}
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {running
                ? 'Curating Locally On-Device...'
                : 'Curate Album & Memory Captions'}
            </span>
          </button>

          {running && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-medium"
              style={{ borderColor: 'var(--im-border-strong)' }}
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          )}
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            data-testid="im-ai-error"
            role="alert"
            className="rounded-xl border px-3.5 py-2.5 text-xs"
            style={{
              borderColor: 'var(--im-rose)',
              backgroundColor: 'var(--im-rose-soft)',
              color: 'var(--im-rose)',
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Saved Confirmation */}
        {savedNotice && (
          <div
            className="flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              borderColor: 'var(--im-green)',
              backgroundColor: 'var(--im-green-soft)',
              color: 'var(--im-green)',
            }}
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
            {savedAlbumId && onOpenSavedAlbum && (
              <button
                type="button"
                onClick={() => {
                  onOpenSavedAlbum(savedAlbumId);
                  onClose();
                }}
                className="shrink-0 underline"
              >
                View
              </button>
            )}
          </div>
        )}

        {/* Live Streaming Preview */}
        {running && streamPreview && (
          <div
            className="rounded-xl border p-3.5"
            style={{
              borderColor: 'var(--im-border)',
              backgroundColor: 'var(--im-surface-muted)',
            }}
          >
            <div
              className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--im-accent)' }}
            >
              On-Device Output Stream
            </div>
            <pre
              className="im-mono whitespace-pre-wrap break-words text-[11px] leading-relaxed"
              style={{ color: 'var(--im-text-muted)' }}
            >
              {streamPreview}
            </pre>
          </div>
        )}

        {/* Parsed Proposal + 1-Click Create Curated Album & Captions */}
        {proposal && (
          <div className="space-y-3">
            <div
              className="space-y-3 rounded-xl border p-4"
              style={{
                borderColor: 'var(--im-border-strong)',
                backgroundColor: 'var(--im-surface-muted)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold">{proposal.title}</h3>
                <span className="shrink-0 text-[10px]" style={{ color: 'var(--im-text-subtle)' }}>
                  AI-generated · On-device
                </span>
              </div>

              <p className="leading-relaxed" style={{ color: 'var(--im-text-muted)' }}>
                {proposal.description}
              </p>

              {proposal.moodTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {proposal.moodTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--im-accent-soft)',
                        color: 'var(--im-accent)',
                      }}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Matched Local Photos & Drafted Memory Captions */}
              <div className="space-y-2 pt-1">
                <div
                  className="text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--im-text-subtle)' }}
                >
                  Selected Local Photos &amp; Memory Captions ({proposal.captions.length})
                </div>
                {proposal.captions.map((item) => {
                  const photo = photoById.get(item.photoId);
                  if (!photo) return null;
                  return (
                    <div
                      key={item.photoId}
                      className="flex gap-3 rounded-xl border p-2.5"
                      style={{
                        borderColor: 'var(--im-border)',
                        backgroundColor: 'var(--im-surface)',
                      }}
                    >
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        className="h-14 w-16 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {photo.title}
                          </span>
                          <span className="shrink-0 text-[10px]" style={{ color: 'var(--im-text-subtle)' }}>
                            {photo.location.city}
                          </span>
                        </div>
                        <p
                          className="text-[11px] leading-snug"
                          style={{ color: 'var(--im-text-muted)' }}
                        >
                          {item.caption}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={running}
              data-testid="im-ai-save-btn"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
              style={{
                borderColor: 'var(--im-accent-border)',
                backgroundColor: 'var(--im-accent-soft)',
                color: 'var(--im-text)',
              }}
            >
              <FolderPlus className="h-4 w-4" style={{ color: 'var(--im-accent)' }} />
              <span>Create Curated Album &amp; Captions</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
