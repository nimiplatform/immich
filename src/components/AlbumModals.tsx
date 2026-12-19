import React, { useState } from 'react';
import { FolderPlus, Images, Loader2, X } from 'lucide-react';
import type { ImmichAlbum } from '@/api/immich-client';

interface CreateAlbumModalProps {
  readonly open: boolean;
  readonly selectedAssetCount: number;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly albumName: string;
    readonly description: string;
  }) => Promise<void>;
}

export const CreateAlbumModal: React.FC<CreateAlbumModalProps> = ({
  open,
  selectedAssetCount,
  onClose,
  onSubmit,
}) => {
  const [albumName, setAlbumName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!albumName.trim()) {
      setError('Enter an album name.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({ albumName: albumName.trim(), description: description.trim() });
      setAlbumName('');
      setDescription('');
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 19, 0.55)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Create Immich Album"
        className="im-card w-full max-w-md p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-5 h-5" style={{ color: 'var(--im-accent)' }} />
            <h2 className="text-base font-semibold m-0">Create Album on Immich</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-md border-0 bg-transparent cursor-pointer"
            style={{ color: 'var(--im-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="new-album-name" className="block text-xs font-medium mb-1">
              Album Name
            </label>
            <input
              id="new-album-name"
              type="text"
              required
              autoFocus
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              placeholder="e.g. Kyoto Autumn 2025"
              className="im-input w-full px-3 py-2 text-sm"
              disabled={submitting}
            />
          </div>

          <div>
            <label htmlFor="new-album-desc" className="block text-xs font-medium mb-1">
              Description (optional)
            </label>
            <textarea
              id="new-album-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short album note saved to your Immich server"
              className="im-input w-full px-3 py-2 text-sm resize-none"
              disabled={submitting}
            />
          </div>

          {selectedAssetCount > 0 && (
            <p className="text-xs m-0" style={{ color: 'var(--im-text-muted)' }}>
              Will include <strong>{selectedAssetCount}</strong> selected photo
              {selectedAssetCount === 1 ? '' : 's'}.
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--im-rose-soft)',
                color: 'var(--im-rose)',
              }}
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3.5 py-2 rounded-lg text-sm cursor-pointer bg-transparent"
              style={{
                color: 'var(--im-text-muted)',
                border: '1px solid var(--im-border)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !albumName.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white border-0 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--im-accent)' }}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Create Album
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddToAlbumModalProps {
  readonly open: boolean;
  readonly albums: readonly ImmichAlbum[];
  readonly assetIds: readonly string[];
  readonly onClose: () => void;
  readonly onSelectAlbum: (albumId: string) => Promise<void>;
  readonly onCreateNewWithSelection: () => void;
}

export const AddToAlbumModal: React.FC<AddToAlbumModalProps> = ({
  open,
  albums,
  assetIds,
  onClose,
  onSelectAlbum,
  onCreateNewWithSelection,
}) => {
  const [busyAlbumId, setBusyAlbumId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open || assetIds.length === 0) return null;

  const handlePick = async (albumId: string) => {
    setError(null);
    setBusyAlbumId(albumId);
    try {
      await onSelectAlbum(albumId);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAlbumId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 19, 0.55)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Add Photos to Album"
        className="im-card w-full max-w-md p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-base font-semibold m-0">Add to Album</h2>
            <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--im-text-subtle)' }}>
              Adding {assetIds.length} selected item{assetIds.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-md border-0 bg-transparent cursor-pointer"
            style={{ color: 'var(--im-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 p-2.5 rounded-lg text-xs"
            style={{
              backgroundColor: 'var(--im-rose-soft)',
              color: 'var(--im-rose)',
            }}
          >
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onCreateNewWithSelection();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium mb-3 cursor-pointer"
          style={{
            backgroundColor: 'var(--im-accent-soft)',
            color: 'var(--im-accent)',
            border: '1px solid var(--im-accent-border)',
          }}
        >
          <FolderPlus className="w-4 h-4" />
          Create New Album with Selected Photos
        </button>

        <div className="max-h-64 overflow-y-auto im-scrollbar space-y-1.5">
          {albums.length === 0 ? (
            <p className="text-xs text-center py-6 m-0" style={{ color: 'var(--im-text-subtle)' }}>
              No existing albums on your Immich server yet.
            </p>
          ) : (
            albums.map((album) => {
              const isBusy = busyAlbumId === album.id;
              return (
                <button
                  key={album.id}
                  type="button"
                  disabled={busyAlbumId !== null}
                  onClick={() => handlePick(album.id)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-left cursor-pointer transition-colors disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--im-surface-muted)',
                    color: 'var(--im-text)',
                    border: '1px solid var(--im-border)',
                  }}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <Images className="w-4 h-4 shrink-0" style={{ color: 'var(--im-accent)' }} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{album.albumName}</div>
                      <div className="text-xs" style={{ color: 'var(--im-text-subtle)' }}>
                        {album.assetCount} item{album.assetCount === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>
                  {isBusy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
