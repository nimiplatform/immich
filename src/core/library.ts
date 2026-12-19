import { getSceneArtworkUri } from './scenes';
import type {
  ImmichLibraryExport,
  ImmichLibraryState,
  MapPinCluster,
  PersonCluster,
  PhotoAlbum,
  PhotoAsset,
  PhotoStatusFilter,
  TimelineGroup,
  TimelineScrubberYear,
} from './types';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatPhotoDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatCoordinates(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

export interface PhotoQueryOptions {
  readonly search: string;
  readonly status: PhotoStatusFilter;
  readonly personId?: string | null;
  readonly albumId?: string | null;
  readonly albums?: readonly PhotoAlbum[];
  readonly people?: readonly PersonCluster[];
}

/**
 * Filters local library photos by status (active/favorites/archived/trash),
 * optional person or album filter, and rich multi-field text search
 * (title, caption, city, region, country, camera model, lens, tags, people names, filename).
 */
export function filterPhotos(
  photos: readonly PhotoAsset[],
  options: PhotoQueryOptions,
): PhotoAsset[] {
  const query = options.search.trim().toLowerCase();
  const peopleById = new Map<string, string>(
    (options.people ?? []).map((p) => [p.id, p.name.toLowerCase()]),
  );
  const albumPhotoSet =
    options.albumId && options.albums
      ? new Set(
          options.albums.find((a) => a.id === options.albumId)?.photoIds ?? [],
        )
      : null;

  return photos
    .filter((photo) => {
      if (options.status === 'trash') {
        if (!photo.trashed) return false;
      } else if (options.status === 'archived') {
        if (photo.trashed || !photo.archived) return false;
      } else if (options.status === 'favorites') {
        if (photo.trashed || !photo.favorite) return false;
      } else {
        if (photo.trashed || photo.archived) return false;
      }

      if (options.personId && !photo.peopleIds.includes(options.personId)) {
        return false;
      }

      if (albumPhotoSet && !albumPhotoSet.has(photo.id)) {
        return false;
      }

      if (!query) return true;

      const peopleNames = photo.peopleIds
        .map((id) => peopleById.get(id) ?? '')
        .join(' ');
      const haystack = [
        photo.title,
        photo.caption,
        photo.filename,
        photo.location.city,
        photo.location.region,
        photo.location.country,
        photo.exif.cameraMake,
        photo.exif.cameraModel,
        photo.exif.lensModel,
        photo.tags.join(' '),
        peopleNames,
      ]
        .join(' ')
        .toLowerCase();

      return query.split(/\s+/u).every((token) => haystack.includes(token));
    })
    .sort((a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt));
}

/**
 * Groups photos chronologically by YYYY-MM (newest first) with a summary location hint.
 */
export function groupPhotosByDate(
  photos: readonly PhotoAsset[],
): TimelineGroup[] {
  const sorted = [...photos].sort(
    (a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt),
  );
  const map = new Map<string, PhotoAsset[]>();

  for (const photo of sorted) {
    const d = new Date(photo.takenAt);
    const year = Number.isNaN(d.getTime()) ? 2026 : d.getUTCFullYear();
    const month = Number.isNaN(d.getTime()) ? 0 : d.getUTCMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const list = map.get(key);
    if (list) {
      list.push(photo);
    } else {
      map.set(key, [photo]);
    }
  }

  const groups: TimelineGroup[] = [];
  for (const [key, groupPhotos] of map.entries()) {
    const [yearStr, monthStr] = key.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const places = Array.from(
      new Set(
        groupPhotos
          .map((p) => p.location.city)
          .filter((city) => city && city !== 'Local Library'),
      ),
    );
    groups.push({
      key,
      year,
      month,
      label: `${MONTH_NAMES[(month - 1) % 12]} ${year}`,
      locationHint: places.slice(0, 3).join(' · ') || 'Local Library',
      photos: groupPhotos,
    });
  }

  return groups;
}

/**
 * Builds the year/month hierarchy for the interactive Immich Timeline Scrubber rail.
 */
export function buildTimelineScrubber(
  groups: readonly TimelineGroup[],
): TimelineScrubberYear[] {
  const byYear = new Map<
    number,
    { key: string; shortLabel: string; count: number }[]
  >();
  for (const g of groups) {
    const list = byYear.get(g.year) ?? [];
    list.push({
      key: g.key,
      shortLabel: SHORT_MONTHS[(g.month - 1) % 12],
      count: g.photos.length,
    });
    byYear.set(g.year, list);
  }
  return Array.from(byYear.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => ({ year, months }));
}

/**
 * Strips exact GPS latitude/longitude coordinates from a PhotoAsset for privacy.
 */
export function stripPhotoGps(photo: PhotoAsset): PhotoAsset {
  return {
    ...photo,
    location: {
      ...photo.location,
      coordinates: null,
    },
  };
}

export interface PrivacySafePhotoSummaryItem {
  readonly id: string;
  readonly title: string;
  readonly date: string;
  readonly city: string;
  readonly country: string;
  readonly camera: string;
  readonly tags: readonly string[];
  readonly existingCaption: string;
  readonly favorite: boolean;
}

export interface PrivacySafeLibraryPayload {
  readonly totalActivePhotos: number;
  readonly gpsCoordinatesStripped: number;
  readonly existingAlbumTitles: readonly string[];
  readonly photos: readonly PrivacySafePhotoSummaryItem[];
}

/**
 * Builds the strictly GPS-stripped metadata payload sent to the on-device `local_photo_curator`.
 * Never includes latitude, longitude, raw base64 image pixels, or local filesystem paths.
 */
export function buildPrivacySafeLibrarySummary(
  state: ImmichLibraryState,
): PrivacySafeLibraryPayload {
  const activePhotos = state.photos.filter((p) => !p.trashed);
  let gpsCoordinatesStripped = 0;

  const photos: PrivacySafePhotoSummaryItem[] = activePhotos.map((p) => {
    if (p.location.coordinates !== null) {
      gpsCoordinatesStripped += 1;
    }
    return {
      id: p.id,
      title: p.title,
      date: p.takenAt.slice(0, 10),
      city: p.location.city,
      country: p.location.country,
      camera: p.exif.cameraModel,
      tags: [...p.tags],
      existingCaption: p.caption.slice(0, 140),
      favorite: p.favorite,
    };
  });

  return {
    totalActivePhotos: activePhotos.length,
    gpsCoordinatesStripped,
    existingAlbumTitles: state.albums.map((a) => a.title),
    photos,
  };
}

/**
 * Projects equirectangular (latitude, longitude) into a 1000x500 SVG World Map coordinate space.
 */
export function projectLatLngToSvg(
  latitude: number,
  longitude: number,
  width: number = 1000,
  height: number = 500,
): { readonly x: number; readonly y: number } {
  const clampedLat = Math.max(-85, Math.min(85, latitude));
  const clampedLng = Math.max(-180, Math.min(180, longitude));
  const x = ((clampedLng + 180) / 360) * width;
  const y = ((90 - clampedLat) / 180) * height;
  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
  };
}

/**
 * Clusters geotagged photos within ~6.5 degrees into interactive SVG World Map pin clusters.
 */
export function buildMapPinClusters(
  photos: readonly PhotoAsset[],
): MapPinCluster[] {
  const geotagged = photos.filter(
    (p) => !p.trashed && p.location.coordinates !== null,
  );
  const clusters: {
    latSum: number;
    lngSum: number;
    photos: PhotoAsset[];
  }[] = [];

  for (const photo of geotagged) {
    const coords = photo.location.coordinates!;
    const existing = clusters.find((c) => {
      const avgLat = c.latSum / c.photos.length;
      const avgLng = c.lngSum / c.photos.length;
      return (
        Math.hypot(coords.latitude - avgLat, coords.longitude - avgLng) < 6.5
      );
    });

    if (existing) {
      existing.latSum += coords.latitude;
      existing.lngSum += coords.longitude;
      existing.photos.push(photo);
    } else {
      clusters.push({
        latSum: coords.latitude,
        lngSum: coords.longitude,
        photos: [photo],
      });
    }
  }

  return clusters.map((cluster, idx) => {
    const latitude = Number((cluster.latSum / cluster.photos.length).toFixed(4));
    const longitude = Number((cluster.lngSum / cluster.photos.length).toFixed(4));
    const { x, y } = projectLatLngToSvg(latitude, longitude);
    const uniqueCities = Array.from(
      new Set(cluster.photos.map((p) => p.location.city).filter(Boolean)),
    );
    const country = cluster.photos[0]?.location.country ?? 'Unknown';
    return {
      id: `cluster-${idx + 1}`,
      label: uniqueCities.slice(0, 2).join(' & ') || country,
      country,
      latitude,
      longitude,
      x,
      y,
      photos: cluster.photos,
    };
  });
}

/**
 * Exports an authentic `.immich-library.json` metadata backup archive.
 * When `stripGps` is true (default), exact GPS latitude/longitude coordinates are scrubbed to `null`.
 */
export function exportImmichLibraryJson(
  state: ImmichLibraryState,
  options: { readonly stripGps?: boolean; readonly now?: Date } = {},
): string {
  const stripGps = options.stripGps ?? state.preferences.stripGpsOnExport;
  const now = options.now ?? new Date();

  const payload: ImmichLibraryExport = {
    schema: 'immich-local-library/v1',
    exportedAt: now.toISOString(),
    gpsStripped: stripGps,
    stats: {
      photoCount: state.photos.length,
      albumCount: state.albums.length,
      peopleCount: state.people.length,
    },
    people: state.people.map((p) => ({ ...p })),
    albums: state.albums.map((a) => ({ ...a, photoIds: [...a.photoIds] })),
    assets: state.photos.map((p) => {
      const sanitized = stripGps ? stripPhotoGps(p) : p;
      return {
        id: sanitized.id,
        filename: sanitized.filename,
        title: sanitized.title,
        caption: sanitized.caption,
        takenAt: sanitized.takenAt,
        createdAt: sanitized.createdAt,
        ...(sanitized.sceneKey ? { sceneKey: sanitized.sceneKey } : {}),
        ...(!sanitized.sceneKey ? { imageUrl: sanitized.imageUrl } : {}),
        aspect: sanitized.aspect,
        exif: { ...sanitized.exif },
        location: {
          ...sanitized.location,
          coordinates: sanitized.location.coordinates
            ? { ...sanitized.location.coordinates }
            : null,
        },
        palette: [...sanitized.palette],
        tags: [...sanitized.tags],
        peopleIds: [...sanitized.peopleIds],
        favorite: sanitized.favorite,
        archived: sanitized.archived,
        trashed: sanitized.trashed,
      };
    }),
  };

  return JSON.stringify(payload, null, 2);
}

export interface ParsedLibraryImport {
  readonly assets: readonly PhotoAsset[];
  readonly albums: readonly PhotoAlbum[];
  readonly people: readonly PersonCluster[];
  readonly gpsStripped: boolean;
}

/**
 * Validates and parses an imported `.immich-library.json` backup archive.
 */
export function parseImmichLibraryJson(rawJson: string): ParsedLibraryImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON syntax in .immich-library.json file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup root must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  if (record.schema !== 'immich-local-library/v1' && !Array.isArray(record.assets)) {
    throw new Error(
      'Unrecognized backup format. Expected schema "immich-local-library/v1" with an "assets" array.',
    );
  }

  const rawAssets = Array.isArray(record.assets) ? record.assets : [];
  const rawAlbums = Array.isArray(record.albums) ? record.albums : [];
  const rawPeople = Array.isArray(record.people) ? record.people : [];

  const assets: PhotoAsset[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'Imported Photo';
    if (!id) continue;

    const sceneKey =
      typeof obj.sceneKey === 'string' && obj.sceneKey.trim()
        ? obj.sceneKey.trim()
        : undefined;
    const imageUrl = sceneKey
      ? getSceneArtworkUri(sceneKey)
      : typeof obj.imageUrl === 'string' && obj.imageUrl.trim()
        ? obj.imageUrl.trim()
        : getSceneArtworkUri('kyoto-autumn-torii');

    const rawExif =
      obj.exif && typeof obj.exif === 'object'
        ? (obj.exif as Record<string, unknown>)
        : {};
    const rawLoc =
      obj.location && typeof obj.location === 'object'
        ? (obj.location as Record<string, unknown>)
        : {};
    const rawCoords =
      rawLoc.coordinates && typeof rawLoc.coordinates === 'object'
        ? (rawLoc.coordinates as Record<string, unknown>)
        : null;

    const coordinates =
      rawCoords &&
      typeof rawCoords.latitude === 'number' &&
      typeof rawCoords.longitude === 'number' &&
      Number.isFinite(rawCoords.latitude) &&
      Number.isFinite(rawCoords.longitude)
        ? { latitude: rawCoords.latitude, longitude: rawCoords.longitude }
        : null;

    const aspect =
      obj.aspect === 'portrait' || obj.aspect === 'wide' || obj.aspect === 'landscape'
        ? obj.aspect
        : 'landscape';

    assets.push({
      id,
      filename:
        typeof obj.filename === 'string' && obj.filename.trim()
          ? obj.filename.trim()
          : `${id}.jpg`,
      title,
      caption: typeof obj.caption === 'string' ? obj.caption : '',
      takenAt:
        typeof obj.takenAt === 'string' && !Number.isNaN(Date.parse(obj.takenAt))
          ? obj.takenAt
          : new Date().toISOString(),
      createdAt:
        typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
          ? obj.createdAt
          : new Date().toISOString(),
      ...(sceneKey ? { sceneKey } : {}),
      imageUrl,
      aspect,
      exif: {
        cameraMake: String(rawExif.cameraMake ?? 'Imported'),
        cameraModel: String(rawExif.cameraModel ?? 'Camera'),
        lensModel: String(rawExif.lensModel ?? 'Standard Lens'),
        aperture: String(rawExif.aperture ?? 'f/2.0'),
        shutterSpeed: String(rawExif.shutterSpeed ?? '1/250s'),
        iso:
          typeof rawExif.iso === 'number' && Number.isFinite(rawExif.iso)
            ? rawExif.iso
            : 200,
        focalLength: String(rawExif.focalLength ?? '35mm'),
        width:
          typeof rawExif.width === 'number' && rawExif.width > 0
            ? rawExif.width
            : 4000,
        height:
          typeof rawExif.height === 'number' && rawExif.height > 0
            ? rawExif.height
            : 3000,
        fileSizeBytes:
          typeof rawExif.fileSizeBytes === 'number' && rawExif.fileSizeBytes >= 0
            ? rawExif.fileSizeBytes
            : 2_500_000,
        mimeType: String(rawExif.mimeType ?? 'image/jpeg'),
      },
      location: {
        city: String(rawLoc.city ?? 'Local Library'),
        region: String(rawLoc.region ?? ''),
        country: String(rawLoc.country ?? 'Local'),
        coordinates,
      },
      palette: Array.isArray(obj.palette)
        ? obj.palette.map((c) => String(c)).filter(Boolean).slice(0, 6)
        : ['#4250af', '#6878e8', '#94a3b8'],
      tags: Array.isArray(obj.tags)
        ? obj.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
      peopleIds: Array.isArray(obj.peopleIds)
        ? obj.peopleIds.map((idVal) => String(idVal)).filter(Boolean)
        : [],
      favorite: Boolean(obj.favorite),
      archived: Boolean(obj.archived),
      trashed: Boolean(obj.trashed),
      source: 'import',
    });
  }

  const albums: PhotoAlbum[] = [];
  for (const item of rawAlbums) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const title =
      typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '';
    if (!id || !title) continue;
    albums.push({
      id,
      title,
      description: typeof obj.description === 'string' ? obj.description : '',
      photoIds: Array.isArray(obj.photoIds)
        ? obj.photoIds.map((pid) => String(pid)).filter(Boolean)
        : [],
      createdAt:
        typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
      updatedAt:
        typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
      ...(obj.curatedByAi ? { curatedByAi: true } : {}),
    });
  }

  const people: PersonCluster[] = [];
  for (const item of rawPeople) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const name =
      typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
    if (!id || !name) continue;
    const initials =
      typeof obj.avatarInitials === 'string' && obj.avatarInitials.trim()
        ? obj.avatarInitials.trim().slice(0, 2).toUpperCase()
        : name
            .split(/\s+/u)
            .map((w) => w[0] ?? '')
            .join('')
            .slice(0, 2)
            .toUpperCase() || 'IM';
    people.push({
      id,
      name,
      avatarColor:
        typeof obj.avatarColor === 'string' ? obj.avatarColor : '#4250af',
      avatarInitials: initials,
      avatarSeed: typeof obj.avatarSeed === 'string' ? obj.avatarSeed : id,
    });
  }

  if (assets.length === 0 && albums.length === 0) {
    throw new Error('Backup file contained no valid photo assets or albums.');
  }

  return {
    assets,
    albums,
    people,
    gpsStripped: record.gpsStripped === true,
  };
}

/**
 * Merges imported `.immich-library.json` assets, albums, and people into current library state.
 */
export function mergeImportedLibrary(
  current: ImmichLibraryState,
  imported: ParsedLibraryImport,
): {
  readonly nextState: ImmichLibraryState;
  readonly addedPhotos: number;
  readonly updatedPhotos: number;
  readonly addedAlbums: number;
} {
  const photoMap = new Map<string, PhotoAsset>(
    current.photos.map((p) => [p.id, p]),
  );
  let addedPhotos = 0;
  let updatedPhotos = 0;

  for (const asset of imported.assets) {
    if (photoMap.has(asset.id)) {
      updatedPhotos += 1;
    } else {
      addedPhotos += 1;
    }
    photoMap.set(asset.id, asset);
  }

  const albumMap = new Map<string, PhotoAlbum>(
    current.albums.map((a) => [a.id, a]),
  );
  let addedAlbums = 0;
  for (const album of imported.albums) {
    if (!albumMap.has(album.id)) {
      addedAlbums += 1;
    }
    albumMap.set(album.id, album);
  }

  const peopleMap = new Map<string, PersonCluster>(
    current.people.map((p) => [p.id, p]),
  );
  for (const person of imported.people) {
    peopleMap.set(person.id, person);
  }

  return {
    nextState: {
      ...current,
      photos: Array.from(photoMap.values()),
      albums: Array.from(albumMap.values()),
      people: Array.from(peopleMap.values()),
    },
    addedPhotos,
    updatedPhotos,
    addedAlbums,
  };
}
