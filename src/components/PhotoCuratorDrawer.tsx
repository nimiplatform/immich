import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Filter,
  Loader2,
  PenLine,
  Search,
  Shield,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ImmichAlbum, ImmichAsset } from '@/api/immich-client';
import {
  DEFAULT_CURATOR_PROMPTS,
  runPhotoCurator,
  type CuratorMode,
  type SuggestedImmichSearch,
} from '@/nimi/photo-curator';

interface PhotoCuratorDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly assets: readonly ImmichAsset[];
  readonly albums: readonly ImmichAlbum[];
  readonly activeAlbumName: string | null;
  readonly resetNonce?: number;
  readonly sessionEpochRef?: React.RefObject<number>;
  readonly onApplySuggestedSearch: (suggestion: SuggestedImmichSearch) => void;
}

const MODE_TABS: readonly {
  readonly id: CuratorMode;
  readonly label: string;
  readonly icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'story', label: 'Album Story', icon: BookOpen },
  { id: 'captions', label: 'Captions & Journal', icon: PenLine },
  { id: 'filters', label: 'Search Filters', icon: Filter },
];

export const PhotoCuratorDrawer: React.FC<PhotoCuratorDrawerProps> = ({
  open,
  onClose,
  assets,
  albums,
  activeAlbumName,
  resetNonce = 0,
  sessionEpochRef,
  onApplySuggestedSearch,
}) => {
  const [mode, setMode] = useState<CuratorMode>('story');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedSearch, setSuggestedSearch] = useState<SuggestedImmichSearch | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const requestEpochRef = useRef(0);
  const outputRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setRunning(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (resetNonce === 0) return;
    requestEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setOutput('');
    setError(null);
    setSuggestedSearch(null);
    setCopied(false);
  }, [resetNonce]);

  useEffect(() => {
    return () => {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (outputRef.current && running) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output, running]);

  if (!open) {
    return null;
  }

  const handleGenerate = async () => {
    if (running || abortRef.current) return;
    setError(null);
    setOutput('');
    setSuggestedSearch(null);
    setCopied(false);

    const controller = new AbortController();
    abortRef.current = controller;
    const capturedSessionEpoch = sessionEpochRef?.current ?? 0;
    const capturedRequestEpoch = ++requestEpochRef.current;
    const isStale = () =>
      abortRef.current !== controller
      || requestEpochRef.current !== capturedRequestEpoch
      || (sessionEpochRef !== undefined && sessionEpochRef.current !== capturedSessionEpoch);
    setRunning(true);

    try {
      const outcome = await runPhotoCurator({
        mode,
        assets,
        albums,
        activeAlbumName,
        userPrompt: prompt,
        signal: controller.signal,
        isStale,
        onDelta: (_delta, accumulated) => {
          if (!isStale()) {
            setOutput(accumulated);
          }
        },
      });

      if (isStale()) {
        return;
      }

      if (outcome.status === 'completed') {
        setOutput(outcome.text);
        setSuggestedSearch(outcome.suggestedSearch);
      } else if (outcome.status === 'failed') {
        setError(outcome.message);
      } else if (outcome.status === 'cancelled') {
        if (outcome.partialText) {
          setOutput(outcome.partialText);
        }
      }
      // On 'connection-required', <nimi-shell> displays contextual Nimi Center guidance.
    } catch (cause) {
      if (isStale()) {
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Photo Curator request failed.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleCopy = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write unavailable.
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      style={{ backgroundColor: 'rgba(10, 12, 19, 0.45)' }}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label="Photo Curator"
        className="w-full max-w-md h-full flex flex-col p-5 shadow-2xl overflow-y-auto im-scrollbar"
        style={{
          backgroundColor: 'var(--im-surface)',
          borderLeft: '1px solid var(--im-border)',
          color: 'var(--im-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5" style={{ color: 'var(--im-accent)' }} />
            <div>
              <h2 className="text-base font-semibold m-0">Photo Curator</h2>
              <p className="text-xs m-0" style={{ color: 'var(--im-text-subtle)' }}>
                Choose a local or cloud model in Nimi Center · Alt+I
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Photo Curator"
            className="p-1.5 rounded-lg cursor-pointer border-0 bg-transparent"
            style={{ color: 'var(--im-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs mb-4"
          style={{
            backgroundColor: 'var(--im-surface-muted)',
            color: 'var(--im-text-muted)',
            border: '1px solid var(--im-border)',
          }}
        >
          <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--im-accent)' }} />
          <span>
            Grounded on <strong>{Math.min(assets.length, 24)}</strong> loaded photo
            {assets.length === 1 ? '' : 's'}
            {activeAlbumName ? ` in “${activeAlbumName}”` : ''} · <strong>{Math.min(albums.length, 12)}</strong>{' '}
            album{albums.length === 1 ? '' : 's'} · GPS fields and images excluded. Cloud requests ask for confirmation each time.
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                disabled={running}
                className="flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--im-accent-soft)' : 'var(--im-surface-muted)',
                  color: active ? 'var(--im-accent)' : 'var(--im-text-muted)',
                  border: active
                    ? '1px solid var(--im-accent-border)'
                    : '1px solid var(--im-border)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <label
          htmlFor="curator-prompt-input"
          className="text-xs font-medium mb-1.5"
          style={{ color: 'var(--im-text-muted)' }}
        >
          Prompt (optional — leave blank for default {MODE_TABS.find((t) => t.id === mode)?.label})
        </label>
        <textarea
          id="curator-prompt-input"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={DEFAULT_CURATOR_PROMPTS[mode]}
          disabled={running}
          className="im-input w-full p-3 text-sm resize-none mb-3"
        />

        <div className="flex items-center gap-2 mb-4">
          {!running ? (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={assets.length === 0 && albums.length === 0}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              <Sparkles className="w-4 h-4" />
              Generate
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCancel}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--im-rose-soft)',
                color: 'var(--im-rose)',
                border: '1px solid color-mix(in srgb, var(--im-rose) 35%, transparent)',
              }}
            >
              <Square className="w-3.5 h-3.5" />
              Stop Generation
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 p-3 rounded-lg text-xs"
            style={{
              backgroundColor: 'var(--im-rose-soft)',
              color: 'var(--im-rose)',
              border: '1px solid color-mix(in srgb, var(--im-rose) 35%, transparent)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-medium" style={{ color: 'var(--im-text-muted)' }}>
            {running ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Generating…
              </span>
            ) : (
              'Curator Output (AI-generated text)'
            )}
          </span>
          {output.trim() && !running && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded cursor-pointer bg-transparent"
              style={{
                color: 'var(--im-text-muted)',
                border: '1px solid var(--im-border)',
              }}
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        <div
          ref={outputRef}
          className="rounded-lg p-3.5 text-sm leading-relaxed whitespace-pre-wrap im-scrollbar"
          style={{
            flexShrink: 0,
            maxHeight: '280px',
            overflowY: 'auto',
            backgroundColor: 'var(--im-surface-muted)',
            border: '1px solid var(--im-border)',
            color: output ? 'var(--im-text)' : 'var(--im-text-subtle)',
            minHeight: '140px',
          }}
        >
          {output ||
            (assets.length === 0 && albums.length === 0
              ? 'Load photos or albums from your connected Immich server first, then run Photo Curator.'
              : 'Click "Generate" to generate a grounded album story, captions/journal draft, or Immich search filter suggestion.')}
        </div>

        {suggestedSearch && !running && (
          <div
            className="mt-3 p-3 rounded-lg flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--im-accent-soft)',
              border: '1px solid var(--im-accent-border)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate" style={{ color: 'var(--im-accent)' }}>
                {suggestedSearch.label}
              </div>
              <div className="text-xs truncate" style={{ color: 'var(--im-text-muted)' }}>
                {suggestedSearch.mode === 'smart'
                  ? `Smart Search: “${suggestedSearch.smartQuery}”`
                  : `Metadata Filter: ${Object.entries(suggestedSearch.metadataFilter ?? {})
                      .map(([k, v]) => `${k}=${String(v)}`)
                      .join(', ')}`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onApplySuggestedSearch(suggestedSearch);
                onClose();
              }}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white cursor-pointer border-0"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              <Search className="w-3.5 h-3.5" />
              Apply
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
