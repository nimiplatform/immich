import { getSceneArtworkUri } from './scenes';
import { createSeedLibraryState } from './seed';
import type { ImmichLibraryState, PhotoAsset } from './types';

export const STORAGE_KEY = 'immich-nimi-local-library-v1';

interface StoredPhotoAsset extends Omit<PhotoAsset, 'imageUrl'> {
  readonly imageUrl?: string;
}

interface StoredLibraryState extends Omit<ImmichLibraryState, 'photos'> {
  readonly photos: readonly StoredPhotoAsset[];
}

function hydratePhoto(stored: StoredPhotoAsset): PhotoAsset {
  const imageUrl = stored.sceneKey
    ? getSceneArtworkUri(stored.sceneKey)
    : stored.imageUrl || getSceneArtworkUri('kyoto-autumn-torii');
  return {
    ...stored,
    imageUrl,
  };
}

function dehydrateState(state: ImmichLibraryState): StoredLibraryState {
  return {
    ...state,
    photos: state.photos.map((photo) => {
      if (photo.sceneKey) {
        const { imageUrl: _omit, ...rest } = photo;
        return rest;
      }
      return photo;
    }),
  };
}

export function loadLibraryState(): ImmichLibraryState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedLibraryState();
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedLibraryState();
    const parsed = JSON.parse(raw) as Partial<StoredLibraryState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.photos) ||
      !Array.isArray(parsed.albums) ||
      !Array.isArray(parsed.people)
    ) {
      return createSeedLibraryState();
    }

    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      photos: parsed.photos.map(hydratePhoto),
      albums: parsed.albums,
      people: parsed.people,
      preferences: {
        stripGpsOnExport:
          parsed.preferences?.stripGpsOnExport !== undefined
            ? Boolean(parsed.preferences.stripGpsOnExport)
            : true,
      },
    };
  } catch {
    return createSeedLibraryState();
  }
}

export function saveLibraryState(state: ImmichLibraryState): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const serialized = JSON.stringify(dehydrateState(state));
    window.localStorage.setItem(STORAGE_KEY, serialized);
    return true;
  } catch {
    // Gracefully absorb localStorage quota errors without crashing the gallery.
    return false;
  }
}

export function resetLibraryState(): ImmichLibraryState {
  const fresh = createSeedLibraryState();
  saveLibraryState(fresh);
  return fresh;
}
