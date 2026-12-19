export interface GeoCoordinates {
  readonly latitude: number;
  readonly longitude: number;
}

export interface PhotoLocation {
  readonly city: string;
  readonly region: string;
  readonly country: string;
  readonly coordinates: GeoCoordinates | null;
}

export interface ExifMetadata {
  readonly cameraMake: string;
  readonly cameraModel: string;
  readonly lensModel: string;
  readonly aperture: string;
  readonly shutterSpeed: string;
  readonly iso: number;
  readonly focalLength: string;
  readonly width: number;
  readonly height: number;
  readonly fileSizeBytes: number;
  readonly mimeType: string;
}

export type PhotoAspect = 'landscape' | 'portrait' | 'wide';

export type PhotoStatusFilter = 'all' | 'favorites' | 'archived' | 'trash';

export interface PhotoAsset {
  readonly id: string;
  readonly filename: string;
  readonly title: string;
  readonly caption: string;
  readonly takenAt: string; // ISO-8601 timestamp
  readonly createdAt: string;
  /** Built-in procedural scene key (hydrated cleanly from memory without bloating localStorage). */
  readonly sceneKey?: string;
  /** Resolved image URL or uploaded local data URL. */
  readonly imageUrl: string;
  readonly aspect: PhotoAspect;
  readonly exif: ExifMetadata;
  readonly location: PhotoLocation;
  readonly palette: readonly string[];
  readonly tags: readonly string[];
  readonly peopleIds: readonly string[];
  readonly favorite: boolean;
  readonly archived: boolean;
  readonly trashed: boolean;
  readonly source: 'seed' | 'upload' | 'import';
}

export interface PhotoAlbum {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly photoIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly curatedByAi?: boolean;
}

export interface PersonCluster {
  readonly id: string;
  readonly name: string;
  readonly avatarColor: string;
  readonly avatarInitials: string;
  readonly avatarSeed: string;
}

export interface LibraryPreferences {
  readonly stripGpsOnExport: boolean;
}

export interface ImmichLibraryState {
  readonly version: number;
  readonly photos: readonly PhotoAsset[];
  readonly albums: readonly PhotoAlbum[];
  readonly people: readonly PersonCluster[];
  readonly preferences: LibraryPreferences;
}

export interface TimelineGroup {
  readonly key: string; // YYYY-MM
  readonly year: number;
  readonly month: number;
  readonly label: string; // e.g. "March 2026"
  readonly locationHint: string;
  readonly photos: readonly PhotoAsset[];
}

export interface TimelineScrubberYear {
  readonly year: number;
  readonly months: readonly {
    readonly key: string;
    readonly shortLabel: string;
    readonly count: number;
  }[];
}

export interface MapPinCluster {
  readonly id: string;
  readonly label: string;
  readonly country: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly x: number;
  readonly y: number;
  readonly photos: readonly PhotoAsset[];
}

export interface ImmichLibraryExport {
  readonly schema: 'immich-local-library/v1';
  readonly exportedAt: string;
  readonly gpsStripped: boolean;
  readonly stats: {
    readonly photoCount: number;
    readonly albumCount: number;
    readonly peopleCount: number;
  };
  readonly people: readonly PersonCluster[];
  readonly albums: readonly PhotoAlbum[];
  readonly assets: readonly {
    readonly id: string;
    readonly filename: string;
    readonly title: string;
    readonly caption: string;
    readonly takenAt: string;
    readonly createdAt: string;
    readonly sceneKey?: string;
    readonly imageUrl?: string;
    readonly aspect: PhotoAspect;
    readonly exif: ExifMetadata;
    readonly location: PhotoLocation;
    readonly palette: readonly string[];
    readonly tags: readonly string[];
    readonly peopleIds: readonly string[];
    readonly favorite: boolean;
    readonly archived: boolean;
    readonly trashed: boolean;
  }[];
}
