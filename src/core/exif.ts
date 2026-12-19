import type { ExifMetadata, GeoCoordinates, PhotoAspect, PhotoAsset } from './types';

export interface ParsedBinaryExif {
  readonly cameraMake?: string;
  readonly cameraModel?: string;
  readonly lensModel?: string;
  readonly aperture?: string;
  readonly shutterSpeed?: string;
  readonly iso?: number;
  readonly focalLength?: string;
  readonly takenAt?: string;
  readonly coordinates?: GeoCoordinates;
  readonly width?: number;
  readonly height?: number;
}

function readAscii(view: DataView, offset: number, count: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + count);
  for (let i = offset; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean,
): number | null {
  if (offset + 8 > view.byteLength) return null;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return null;
  return num / den;
}

function formatExposureTime(seconds: number): string {
  if (seconds <= 0 || !Number.isFinite(seconds)) return '1/125s';
  if (seconds >= 1) {
    return `${Math.round(seconds * 10) / 10}s`;
  }
  const denom = Math.max(1, Math.round(1 / seconds));
  return `1/${denom}s`;
}

function parseExifDateString(raw: string): string | undefined {
  // Standard EXIF format: "YYYY:MM:DD HH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/u.exec(raw.trim());
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

interface IfdEntry {
  readonly tag: number;
  readonly type: number;
  readonly count: number;
  readonly valueOffset: number;
  readonly rawFieldOffset: number;
}

function readIfdEntries(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
): IfdEntry[] {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset + 2 > view.byteLength) return [];
  const count = view.getUint16(absOffset, littleEndian);
  const entries: IfdEntry[] = [];
  for (let i = 0; i < count; i++) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const valueCount = view.getUint32(entryOffset + 4, littleEndian);
    const valueOrOffset = view.getUint32(entryOffset + 8, littleEndian);
    entries.push({
      tag,
      type,
      count: valueCount,
      valueOffset: valueOrOffset,
      rawFieldOffset: entryOffset + 8,
    });
  }
  return entries;
}

function readEntryString(
  view: DataView,
  tiffStart: number,
  entry: IfdEntry,
): string {
  const byteSize = entry.count;
  const start = byteSize <= 4 ? entry.rawFieldOffset : tiffStart + entry.valueOffset;
  return readAscii(view, start, byteSize);
}

function readEntryUint16(
  view: DataView,
  entry: IfdEntry,
  littleEndian: boolean,
): number {
  return view.getUint16(entry.rawFieldOffset, littleEndian);
}

/**
 * Extracts PNG or JPEG pixel dimensions directly from binary file headers.
 */
export function parseImageDimensions(buffer: ArrayBuffer): {
  readonly width: number;
  readonly height: number;
} | null {
  const view = new DataView(buffer);
  if (view.byteLength < 24) return null;

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at bytes 16..23
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a
  ) {
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
  }

  // JPEG signature: FF D8
  if (view.getUint16(0, false) === 0xffd8) {
    let offset = 2;
    while (offset + 9 < view.byteLength) {
      if (view.getUint8(offset) !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = view.getUint8(offset + 1);
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (offset + 4 > view.byteLength) break;
      const segLength = view.getUint16(offset + 2, false);
      if (segLength < 2) break;
      // SOF0..SOF3 (baseline / progressive JPEG dimensions)
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb)
      ) {
        if (offset + 9 <= view.byteLength) {
          const height = view.getUint16(offset + 5, false);
          const width = view.getUint16(offset + 7, false);
          if (width > 0 && height > 0) return { width, height };
        }
      }
      offset += 2 + segLength;
    }
  }

  return null;
}

/**
 * Pure client-side binary JPEG EXIF (APP1 / TIFF) metadata parser.
 * Reads camera Make/Model, LensModel, ExposureTime, FNumber, ISO, FocalLength,
 * DateTimeOriginal, and GPS Latitude/Longitude completely offline.
 */
export function parseJpegExif(buffer: ArrayBuffer): ParsedBinaryExif {
  const view = new DataView(buffer);
  const dims = parseImageDimensions(buffer);
  const result: {
    cameraMake?: string;
    cameraModel?: string;
    lensModel?: string;
    aperture?: string;
    shutterSpeed?: string;
    iso?: number;
    focalLength?: string;
    takenAt?: string;
    coordinates?: GeoCoordinates;
    width?: number;
    height?: number;
  } = {
    ...(dims ? { width: dims.width, height: dims.height } : {}),
  };

  if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
    return result;
  }

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    if (marker === 0xd9 || marker === 0xda) break;
    const segLength = view.getUint16(offset + 2, false);
    if (segLength < 2) break;

    if (marker === 0xe1 && offset + 10 < view.byteLength) {
      const header = readAscii(view, offset + 4, 6);
      if (header === 'Exif') {
        const tiffStart = offset + 10;
        if (tiffStart + 8 <= view.byteLength) {
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949; // 'II'
          if (littleEndian || byteOrder === 0x4d4d) {
            const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
            const ifd0 = readIfdEntries(view, tiffStart, firstIfdOffset, littleEndian);

            let exifIfdOffset: number | null = null;
            let gpsIfdOffset: number | null = null;

            for (const entry of ifd0) {
              if (entry.tag === 0x010f) {
                result.cameraMake = readEntryString(view, tiffStart, entry);
              } else if (entry.tag === 0x0110) {
                result.cameraModel = readEntryString(view, tiffStart, entry);
              } else if (entry.tag === 0x0132 && !result.takenAt) {
                result.takenAt = parseExifDateString(
                  readEntryString(view, tiffStart, entry),
                );
              } else if (entry.tag === 0x8769) {
                exifIfdOffset = entry.valueOffset;
              } else if (entry.tag === 0x8825) {
                gpsIfdOffset = entry.valueOffset;
              }
            }

            if (exifIfdOffset !== null) {
              const exifEntries = readIfdEntries(
                view,
                tiffStart,
                exifIfdOffset,
                littleEndian,
              );
              for (const entry of exifEntries) {
                if (entry.tag === 0x829a) {
                  const val = readRational(
                    view,
                    tiffStart + entry.valueOffset,
                    littleEndian,
                  );
                  if (val !== null) result.shutterSpeed = formatExposureTime(val);
                } else if (entry.tag === 0x829d) {
                  const val = readRational(
                    view,
                    tiffStart + entry.valueOffset,
                    littleEndian,
                  );
                  if (val !== null && val > 0) {
                    result.aperture = `f/${Math.round(val * 10) / 10}`;
                  }
                } else if (entry.tag === 0x8827) {
                  const iso = readEntryUint16(view, entry, littleEndian);
                  if (iso > 0) result.iso = iso;
                } else if (entry.tag === 0x920a) {
                  const fl = readRational(
                    view,
                    tiffStart + entry.valueOffset,
                    littleEndian,
                  );
                  if (fl !== null && fl > 0) {
                    result.focalLength = `${Math.round(fl)}mm`;
                  }
                } else if (entry.tag === 0x9003) {
                  result.takenAt =
                    parseExifDateString(readEntryString(view, tiffStart, entry)) ??
                    result.takenAt;
                } else if (entry.tag === 0xa434) {
                  result.lensModel = readEntryString(view, tiffStart, entry);
                }
              }
            }

            if (gpsIfdOffset !== null) {
              const gpsEntries = readIfdEntries(
                view,
                tiffStart,
                gpsIfdOffset,
                littleEndian,
              );
              let latRef = 'N';
              let lngRef = 'E';
              let latVals: number[] | null = null;
              let lngVals: number[] | null = null;

              const readDms = (entry: IfdEntry): number[] | null => {
                if (entry.count < 3) return null;
                const base = tiffStart + entry.valueOffset;
                const d = readRational(view, base, littleEndian);
                const m = readRational(view, base + 8, littleEndian);
                const s = readRational(view, base + 16, littleEndian);
                if (d === null || m === null || s === null) return null;
                return [d, m, s];
              };

              for (const entry of gpsEntries) {
                if (entry.tag === 0x0001) {
                  latRef = readEntryString(view, tiffStart, entry).toUpperCase() || 'N';
                } else if (entry.tag === 0x0002) {
                  latVals = readDms(entry);
                } else if (entry.tag === 0x0003) {
                  lngRef = readEntryString(view, tiffStart, entry).toUpperCase() || 'E';
                } else if (entry.tag === 0x0004) {
                  lngVals = readDms(entry);
                }
              }

              if (latVals && lngVals) {
                const rawLat = latVals[0] + latVals[1] / 60 + latVals[2] / 3600;
                const rawLng = lngVals[0] + lngVals[1] / 60 + lngVals[2] / 3600;
                const latitude = Number(
                  ((latRef === 'S' ? -1 : 1) * rawLat).toFixed(4),
                );
                const longitude = Number(
                  ((lngRef === 'W' ? -1 : 1) * rawLng).toFixed(4),
                );
                if (
                  Math.abs(latitude) <= 90 &&
                  Math.abs(longitude) <= 180
                ) {
                  result.coordinates = { latitude, longitude };
                }
              }
            }
          }
        }
        break;
      }
    }

    offset += 2 + segLength;
  }

  return result;
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read file'));
    reader.readAsArrayBuffer(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read image'));
    reader.readAsDataURL(file);
  });
}

function inferAspect(width: number, height: number): PhotoAspect {
  if (height <= 0 || width <= 0) return 'landscape';
  const ratio = width / height;
  if (ratio < 0.88) return 'portrait';
  if (ratio >= 1.52) return 'wide';
  return 'landscape';
}

function cleanPhotoTitle(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/u, '');
  const normalized = withoutExt.replace(/[_-]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  return normalized || 'Local Upload';
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Best-effort compact preview resize + 5-color palette extraction using HTMLCanvasElement.
 * Falls back cleanly in headless/jsdom environments.
 */
async function createCompactPreviewAndPalette(dataUrl: string): Promise<{
  readonly previewUrl: string;
  readonly width?: number;
  readonly height?: number;
  readonly palette: readonly string[];
}> {
  const defaultPalette = ['#4250af', '#5868d8', '#7c85a3', '#d4d8e8', '#1f2438'];
  if (
    typeof window === 'undefined' ||
    typeof Image === 'undefined' ||
    /jsdom/i.test(window.navigator?.userAgent ?? '')
  ) {
    return { previewUrl: dataUrl, palette: defaultPalette };
  }

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finishFallback = () => {
      if (settled) return;
      settled = true;
      resolve({ previewUrl: dataUrl, palette: defaultPalette });
    };
    const timer = window.setTimeout(finishFallback, 1500);

    img.onload = () => {
      window.clearTimeout(timer);
      if (settled) return;
      settled = true;

      const natW = img.naturalWidth || img.width || 1200;
      const natH = img.naturalHeight || img.height || 900;
      try {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(natW, natH));
        const targetW = Math.max(1, Math.round(natW * scale));
        const targetH = Math.max(1, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ previewUrl: dataUrl, width: natW, height: natH, palette: defaultPalette });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const palette: string[] = [];
        const samplePoints = [
          [0.2, 0.25],
          [0.5, 0.25],
          [0.8, 0.3],
          [0.3, 0.72],
          [0.7, 0.75],
        ];
        for (const [fx, fy] of samplePoints) {
          const px = Math.min(targetW - 1, Math.max(0, Math.floor(targetW * fx)));
          const py = Math.min(targetH - 1, Math.max(0, Math.floor(targetH * fy)));
          const pixel = ctx.getImageData(px, py, 1, 1).data;
          palette.push(rgbToHex(pixel[0], pixel[1], pixel[2]));
        }
        const compactUrl =
          dataUrl.length > 280_000 ? canvas.toDataURL('image/jpeg', 0.82) : dataUrl;
        resolve({
          previewUrl: compactUrl || dataUrl,
          width: natW,
          height: natH,
          palette,
        });
      } catch {
        resolve({ previewUrl: dataUrl, width: natW, height: natH, palette: defaultPalette });
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finishFallback();
    };
    img.src = dataUrl;
  });
}

/**
 * Ingests a real user-uploaded image File completely locally inside the browser.
 * Extracts JPEG binary EXIF metadata, pixel dimensions, color palette, and compact preview URL.
 */
export async function ingestLocalImageFile(
  file: File,
  now: Date = new Date(),
): Promise<PhotoAsset> {
  const [buffer, dataUrl] = await Promise.all([
    readFileAsArrayBuffer(file),
    readFileAsDataUrl(file),
  ]);

  const parsedExif = parseJpegExif(buffer);
  const preview = await createCompactPreviewAndPalette(dataUrl);

  const width = parsedExif.width ?? preview.width ?? 1600;
  const height = parsedExif.height ?? preview.height ?? 1200;
  const takenAt =
    parsedExif.takenAt ??
    (file.lastModified > 0 ? new Date(file.lastModified).toISOString() : now.toISOString());

  const exif: ExifMetadata = {
    cameraMake: parsedExif.cameraMake || 'Local Import',
    cameraModel: parsedExif.cameraModel || 'Local Device Camera',
    lensModel: parsedExif.lensModel || 'Standard Lens',
    aperture: parsedExif.aperture || 'f/2.0',
    shutterSpeed: parsedExif.shutterSpeed || '1/125s',
    iso: parsedExif.iso ?? 200,
    focalLength: parsedExif.focalLength || '28mm',
    width,
    height,
    fileSizeBytes: file.size || buffer.byteLength,
    mimeType: file.type || 'image/jpeg',
  };

  return {
    id: `im-upload-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    filename: file.name || 'local-photo.jpg',
    title: cleanPhotoTitle(file.name),
    caption: '',
    takenAt,
    createdAt: now.toISOString(),
    imageUrl: preview.previewUrl,
    aspect: inferAspect(width, height),
    exif,
    location: {
      city: parsedExif.coordinates ? 'Geotagged Local Photo' : 'Local Library',
      region: parsedExif.coordinates ? 'EXIF GPS' : 'On-Device',
      country: parsedExif.coordinates ? 'GPS Tagged' : 'Local',
      coordinates: parsedExif.coordinates ?? null,
    },
    palette: preview.palette,
    tags: ['local-upload'],
    peopleIds: [],
    favorite: false,
    archived: false,
    trashed: false,
    source: 'upload',
  };
}
