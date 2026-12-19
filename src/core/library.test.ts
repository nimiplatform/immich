import { describe, expect, it } from 'vitest';
import {
  buildMapPinClusters,
  buildPrivacySafeLibrarySummary,
  buildTimelineScrubber,
  exportImmichLibraryJson,
  filterPhotos,
  groupPhotosByDate,
  mergeImportedLibrary,
  parseImmichLibraryJson,
  stripPhotoGps,
} from './library';
import { createSeedLibraryState } from './seed';

describe('Immich core library operations', () => {
  it('groups photos chronologically by month and builds a descending year/month scrubber', () => {
    const state = createSeedLibraryState();
    const groups = groupPhotosByDate(state.photos);

    expect(groups.length).toBeGreaterThanOrEqual(5);
    expect(groups[0].key).toBe('2026-03');
    expect(groups[0].label).toBe('March 2026');
    expect(groups[0].photos.map((p) => p.title)).toContain('Kyoto Autumn Torii');

    const scrubber = buildTimelineScrubber(groups);
    expect(scrubber.map((y) => y.year)).toEqual([2026, 2025, 2024]);
    expect(scrubber[0].months[0].shortLabel).toBe('Mar');
  });

  it('filters photos across location, camera, tag, caption, person, and status views', () => {
    const state = createSeedLibraryState();

    const kyotoMatches = filterPhotos(state.photos, {
      search: 'Kyoto Fujifilm',
      status: 'all',
      people: state.people,
    });
    expect(kyotoMatches).toHaveLength(1);
    expect(kyotoMatches[0].id).toBe('im-photo-01');

    const personMatches = filterPhotos(state.photos, {
      search: '',
      status: 'all',
      personId: 'person-elena',
      people: state.people,
    });
    expect(personMatches.length).toBeGreaterThanOrEqual(3);
    expect(personMatches.every((p) => p.peopleIds.includes('person-elena'))).toBe(true);

    const favs = filterPhotos(state.photos, {
      search: '',
      status: 'favorites',
    });
    expect(favs.every((p) => p.favorite)).toBe(true);
    expect(favs.length).toBeGreaterThan(0);

    // Search by person name text
    const byPersonName = filterPhotos(state.photos, {
      search: 'Hana Sato',
      status: 'all',
      people: state.people,
    });
    expect(byPersonName.length).toBeGreaterThanOrEqual(2);
  });

  it('strips exact GPS coordinates for privacy summaries and single-asset stripping', () => {
    const state = createSeedLibraryState();
    const kyoto = state.photos[0];
    expect(kyoto.location.coordinates).not.toBeNull();

    const stripped = stripPhotoGps(kyoto);
    expect(stripped.location.coordinates).toBeNull();
    expect(stripped.location.city).toBe('Kyoto');

    const summary = buildPrivacySafeLibrarySummary(state);
    expect(summary.totalActivePhotos).toBe(12);
    expect(summary.gpsCoordinatesStripped).toBe(12);
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('34.9671');
    expect(serialized).not.toContain('135.7727');
    expect(serialized).not.toContain('latitude');
    expect(serialized).not.toContain('longitude');
  });

  it('clusters geotagged photos for the offline SVG world photo map', () => {
    const state = createSeedLibraryState();
    const clusters = buildMapPinClusters(state.photos);

    // Kyoto + Tokyo are within 6.5 deg and merge into a Japan cluster
    const japanCluster = clusters.find((c) => c.country === 'Japan');
    expect(japanCluster).toBeDefined();
    expect(japanCluster?.photos.length).toBe(2);
    expect(japanCluster?.x).toBeGreaterThan(800);
    expect(japanCluster?.y).toBeGreaterThan(100);
  });

  it('exports and re-imports .immich-library.json with optional GPS coordinate stripping', () => {
    const state = createSeedLibraryState();

    // Default privacy export: strips GPS
    const strippedJson = exportImmichLibraryJson(state, { stripGps: true });
    const parsedStripped = parseImmichLibraryJson(strippedJson);
    expect(parsedStripped.gpsStripped).toBe(true);
    expect(parsedStripped.assets).toHaveLength(12);
    expect(
      parsedStripped.assets.every((a) => a.location.coordinates === null),
    ).toBe(true);

    // Full EXIF export: preserves GPS
    const fullJson = exportImmichLibraryJson(state, { stripGps: false });
    const parsedFull = parseImmichLibraryJson(fullJson);
    expect(parsedFull.gpsStripped).toBe(false);
    expect(parsedFull.assets[0].location.coordinates).toEqual({
      latitude: 34.9671,
      longitude: 135.7727,
    });

    // Merge imported backup with a brand-new album and photo
    const customBackup = JSON.stringify({
      schema: 'immich-local-library/v1',
      gpsStripped: true,
      assets: [
        {
          id: 'im-imported-99',
          filename: 'Lisbon_Tram.jpg',
          title: 'Lisbon Tram Dawn',
          caption: 'Yellow tram climbing Alfama.',
          takenAt: '2026-02-04T07:30:00.000Z',
          sceneKey: 'harbor-fishing-boats',
          aspect: 'landscape',
          exif: { cameraModel: 'Leica M11', aperture: 'f/2.0', shutterSpeed: '1/500s', iso: 100 },
          location: { city: 'Lisbon', country: 'Portugal', coordinates: null },
          tags: ['lisbon', 'tram'],
        },
      ],
      albums: [
        {
          id: 'album-portugal',
          title: 'Portugal Mornings',
          description: 'Warm coastal trams and hills.',
          photoIds: ['im-imported-99'],
        },
      ],
      people: [],
    });

    const parsedCustom = parseImmichLibraryJson(customBackup);
    const merged = mergeImportedLibrary(state, parsedCustom);
    expect(merged.addedPhotos).toBe(1);
    expect(merged.addedAlbums).toBe(1);
    expect(merged.nextState.photos).toHaveLength(13);
    expect(merged.nextState.albums).toHaveLength(5);

    expect(() => parseImmichLibraryJson('{not-json')).toThrow(/Invalid JSON/i);
    expect(() => parseImmichLibraryJson('{"schema":"other"}')).toThrow(
      /Unrecognized backup format/i,
    );
  });
});
