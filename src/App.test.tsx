import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope } from '@nimiplatform/app-shell';
import { createSeedLibraryState } from '@/core/seed';
import { App } from './App';

describe('Immich Local Photo & Memory Library Studio', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('boots cleanly in guest preview with timeline, search, lightbox EXIF, and zero permanent Nimi chrome', () => {
    render(<App initialState={createSeedLibraryState()} />);

    expect(screen.getByTestId('im-nav-photos')).toBeInTheDocument();
    expect(screen.getByTestId('im-nav-albums')).toBeInTheDocument();
    expect(screen.getByTestId('im-album-count')).toHaveTextContent('4');
    expect(screen.getByTestId('im-open-ai-btn')).toBeInTheDocument();
    // Drawer stays closed until requested
    expect(screen.queryByTestId('im-ai-drawer')).not.toBeInTheDocument();

    // Chronological photos visible immediately
    expect(screen.getByText('Kyoto Autumn Torii')).toBeInTheDocument();
    expect(screen.getByText('Swiss Alps Golden Ridge')).toBeInTheDocument();

    // Instant search filters by camera or city
    fireEvent.change(screen.getByTestId('im-search-input'), {
      target: { value: 'Kyoto' },
    });
    expect(screen.getByText('Kyoto Autumn Torii')).toBeInTheDocument();
    expect(screen.queryByText('Swiss Alps Golden Ridge')).not.toBeInTheDocument();

    // Open Lightbox & verify EXIF inspector
    fireEvent.click(
      screen.getByRole('button', { name: /Open Kyoto Autumn Torii in lightbox/i }),
    );
    expect(screen.getByTestId('im-lightbox')).toBeInTheDocument();
    expect(screen.getByTestId('im-exif-panel')).toBeInTheDocument();
    expect(screen.getByText('XF 23mm f/1.4 R LM WR')).toBeInTheDocument();
  });

  it('switches to Albums, renames People clusters, and renders World Photo Map & Backup controls', () => {
    render(<App initialState={createSeedLibraryState()} />);

    fireEvent.click(screen.getByTestId('im-nav-albums'));

    expect(screen.getByText('Japan After Rain')).toBeInTheDocument();
    expect(screen.getByText('People')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /Interactive world photo map/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('im-strip-gps-toggle')).toBeChecked();
    expect(screen.getByTestId('im-export-library-btn')).toBeInTheDocument();

    // Rename a client-side People cluster
    fireEvent.click(screen.getByRole('button', { name: /Edit name for Hana Sato/i }));
    const renameInput = screen.getByRole('textbox', { name: /Rename Hana Sato/i });
    fireEvent.change(renameInput, { target: { value: 'Hana Watanabe' } });
    fireEvent.click(screen.getByRole('button', { name: /Save person name/i }));

    expect(screen.getByText('Hana Watanabe')).toBeInTheDocument();
  });

  it('curates an album on-device in the drawer and increments im-album-count on 1-click save', async () => {
    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'delta',
          text: JSON.stringify({
            title: 'Golden Twilight Memories',
            description: 'Warm sunset light from Kyoto shrines to alpine peaks.',
            moodTags: ['golden-hour', 'sunset'],
            photoIds: ['im-photo-01', 'im-photo-03', 'im-photo-05'],
            captions: [
              {
                photoId: 'im-photo-01',
                caption: 'Autumn dusk settling softly through vermilion Kyoto gates.',
              },
              {
                photoId: 'im-photo-03',
                caption: 'First golden alpenglow illuminating high Swiss ridges.',
              },
            ],
          }),
        };
        yield { type: 'completed' };
      },
    });

    const requireRuntimeFn = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    });

    render(
      <App
        initialState={createSeedLibraryState()}
        requireRuntimeFn={requireRuntimeFn}
      />,
    );

    expect(screen.getByTestId('im-album-count')).toHaveTextContent('4');

    fireEvent.click(screen.getByTestId('im-open-ai-btn'));
    expect(screen.getByTestId('im-ai-drawer')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('im-ai-sample-btn'));
    expect(
      (screen.getByTestId('im-ai-input') as HTMLTextAreaElement).value,
    ).toContain('golden-hour');

    fireEvent.click(screen.getByTestId('im-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByText('Golden Twilight Memories')).toBeInTheDocument();
    });

    expect(screen.getByTestId('im-ai-save-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('im-ai-save-btn'));

    expect(screen.getByTestId('im-album-count')).toHaveTextContent('5');
  });

  it('displays im-ai-error when local model inference fails and never fakes success', async () => {
    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'failed',
          reasonCode: 'LOCAL_MODEL_UNAVAILABLE',
          actionHint: 'Select an installed local model',
        };
      },
    });

    const requireRuntimeFn = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    });

    render(
      <App
        initialState={createSeedLibraryState()}
        requireRuntimeFn={requireRuntimeFn}
      />,
    );

    fireEvent.click(screen.getByTestId('im-open-ai-btn'));
    fireEvent.click(screen.getByTestId('im-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('im-ai-error')).toBeInTheDocument();
    });
    expect(screen.getByTestId('im-ai-error')).toHaveTextContent(
      'LOCAL_MODEL_UNAVAILABLE',
    );
    expect(screen.queryByTestId('im-ai-save-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('im-album-count')).toHaveTextContent('4');
  });

  it('supports multi-select add-to-album, favorites filtering, and lightbox caption saving', () => {
    render(<App initialState={createSeedLibraryState()} />);

    // Multi-select a photo and create a new album from the floating selection bar
    fireEvent.click(
      screen.getByRole('button', { name: /Select Kyoto Autumn Torii/i }),
    );
    expect(screen.getByTestId('im-selection-bar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add to Album/i }));
    fireEvent.change(screen.getByPlaceholderText(/New album name/i), {
      target: { value: 'Kyoto Highlights' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));

    expect(screen.getByTestId('im-album-count')).toHaveTextContent('5');

    // Open Lightbox and edit caption
    fireEvent.click(
      screen.getByRole('button', { name: /Open Kyoto Autumn Torii in lightbox/i }),
    );
    const captionBox = screen.getByLabelText(/Memory Caption/i);
    fireEvent.change(captionBox, {
      target: { value: 'Updated autumn sunset note in Kyoto.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Details/i }));
    expect(screen.getByText(/Saved to local library/i)).toBeInTheDocument();

    // Close lightbox and filter Favorites
    fireEvent.click(screen.getByRole('button', { name: /Close lightbox/i }));
    fireEvent.click(screen.getByTestId('im-filter-favorites'));
    expect(screen.getByText('Kyoto Autumn Torii')).toBeInTheDocument();
    expect(screen.queryByText('Botanical Conservatory')).not.toBeInTheDocument();
  });
});
