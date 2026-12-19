import { describe, expect, it } from 'vitest';
import {
  ingestLocalImageFile,
  parseImageDimensions,
  parseJpegExif,
} from './exif';

/**
 * Builds a minimal spec-compliant little-endian JPEG + APP1 Exif TIFF buffer
 * containing Make, Model, FNumber, ExposureTime, ISO, DateTimeOriginal, and GPS Lat/Lng.
 */
function buildSyntheticExifJpeg(): ArrayBuffer {
  const bytes = new Uint8Array(512);
  const view = new DataView(bytes.buffer);

  // JPEG SOI
  view.setUint16(0, 0xffd8, false);
  // APP1 marker
  view.setUint16(2, 0xffe1, false);
  const app1Length = 360;
  view.setUint16(4, app1Length, false);

  // "Exif\0\0"
  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  exifHeader.forEach((b, i) => bytes.set([b], 6 + i));

  const tiffStart = 12;
  // Little-endian 'II', magic 42, IFD0 offset 8
  view.setUint16(tiffStart, 0x4949, false);
  view.setUint16(tiffStart + 2, 42, true);
  view.setUint32(tiffStart + 4, 8, true);

  // Helper to write ASCII string at tiff-relative offset
  const writeStr = (relOffset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      bytes[tiffStart + relOffset + i] = text.charCodeAt(i);
    }
    bytes[tiffStart + relOffset + text.length] = 0;
  };

  // IFD0 at tiff+8: 4 entries (Make, Model, ExifIFD pointer, GPSIFD pointer)
  const ifd0 = tiffStart + 8;
  view.setUint16(ifd0, 4, true);

  const writeEntry = (
    base: number,
    index: number,
    tag: number,
    type: number,
    count: number,
    val: number,
  ) => {
    const off = base + 2 + index * 12;
    view.setUint16(off, tag, true);
    view.setUint16(off + 2, type, true);
    view.setUint32(off + 4, count, true);
    view.setUint32(off + 8, val, true);
  };

  // Strings at tiff+220+
  writeStr(220, 'FUJIFILM');
  writeStr(232, 'X100VI');
  writeStr(244, '2026:03:02 16:45:00');

  writeEntry(ifd0, 0, 0x010f, 2, 9, 220); // Make
  writeEntry(ifd0, 1, 0x0110, 2, 7, 232); // Model
  writeEntry(ifd0, 2, 0x8769, 4, 1, 70); // ExifIFD at tiff+70
  writeEntry(ifd0, 3, 0x8825, 4, 1, 140); // GPSIFD at tiff+140

  // ExifIFD at tiff+70: 4 entries (ExposureTime, FNumber, ISO, DateTimeOriginal)
  const exifIfd = tiffStart + 70;
  view.setUint16(exifIfd, 4, true);
  // Rationals at tiff+270+
  view.setUint32(tiffStart + 270, 1, true); // ExposureTime 1/500
  view.setUint32(tiffStart + 274, 500, true);
  view.setUint32(tiffStart + 278, 20, true); // FNumber 20/10 = f/2
  view.setUint32(tiffStart + 282, 10, true);

  writeEntry(exifIfd, 0, 0x829a, 5, 1, 270); // ExposureTime
  writeEntry(exifIfd, 1, 0x829d, 5, 1, 278); // FNumber
  writeEntry(exifIfd, 2, 0x8827, 3, 1, 400); // ISO 400 (inline)
  writeEntry(exifIfd, 3, 0x9003, 2, 20, 244); // DateTimeOriginal

  // GPSIFD at tiff+140: 4 entries (LatRef='N', Lat=35°41'22", LngRef='E', Lng=139°41'30")
  const gpsIfd = tiffStart + 140;
  view.setUint16(gpsIfd, 4, true);
  writeEntry(gpsIfd, 0, 0x0001, 2, 2, 0x0000004e); // 'N\0'
  writeEntry(gpsIfd, 1, 0x0002, 5, 3, 288);
  writeEntry(gpsIfd, 2, 0x0003, 2, 2, 0x00000045); // 'E\0'
  writeEntry(gpsIfd, 3, 0x0004, 5, 3, 312);

  // Latitude DMS at tiff+288: 35, 41, 22
  view.setUint32(tiffStart + 288, 35, true);
  view.setUint32(tiffStart + 292, 1, true);
  view.setUint32(tiffStart + 296, 41, true);
  view.setUint32(tiffStart + 300, 1, true);
  view.setUint32(tiffStart + 304, 22, true);
  view.setUint32(tiffStart + 308, 1, true);

  // Longitude DMS at tiff+312: 139, 41, 30
  view.setUint32(tiffStart + 312, 139, true);
  view.setUint32(tiffStart + 316, 1, true);
  view.setUint32(tiffStart + 320, 41, true);
  view.setUint32(tiffStart + 324, 1, true);
  view.setUint32(tiffStart + 328, 30, true);
  view.setUint32(tiffStart + 332, 1, true);

  // Append SOF0 marker right after APP1 for JPEG dimensions (4000 x 3000)
  const sofOffset = 4 + app1Length;
  view.setUint16(sofOffset, 0xffc0, false);
  view.setUint16(sofOffset + 2, 11, false);
  view.setUint8(sofOffset + 4, 8);
  view.setUint16(sofOffset + 5, 3000, false); // height
  view.setUint16(sofOffset + 7, 4000, false); // width
  view.setUint16(sofOffset + 13, 0xffd9, false); // EOI

  return bytes.buffer;
}

describe('Client-side binary EXIF & image ingestion', () => {
  it('parses binary JPEG APP1 EXIF camera, exposure, timestamp, GPS, and dimensions', () => {
    const buffer = buildSyntheticExifJpeg();
    const exif = parseJpegExif(buffer);

    expect(exif.cameraMake).toBe('FUJIFILM');
    expect(exif.cameraModel).toBe('X100VI');
    expect(exif.aperture).toBe('f/2');
    expect(exif.shutterSpeed).toBe('1/500s');
    expect(exif.iso).toBe(400);
    expect(exif.takenAt).toBe('2026-03-02T16:45:00.000Z');
    expect(exif.width).toBe(4000);
    expect(exif.height).toBe(3000);
    expect(exif.coordinates?.latitude).toBeCloseTo(35.6894, 3);
    expect(exif.coordinates?.longitude).toBeCloseTo(139.6917, 3);
  });

  it('extracts PNG header dimensions cleanly', () => {
    const png = new Uint8Array(32);
    const view = new DataView(png.buffer);
    view.setUint32(0, 0x89504e47, false);
    view.setUint32(4, 0x0d0a1a0a, false);
    view.setUint32(16, 1920, false);
    view.setUint32(20, 1080, false);

    expect(parseImageDimensions(png.buffer)).toEqual({ width: 1920, height: 1080 });
  });

  it('ingests a real local JPEG File into a PhotoAsset with extracted EXIF', async () => {
    const buffer = buildSyntheticExifJpeg();
    const file = new File([buffer], 'Shibuya_Sunset_Walk.jpg', {
      type: 'image/jpeg',
    });

    const asset = await ingestLocalImageFile(file);
    expect(asset.title).toBe('Shibuya Sunset Walk');
    expect(asset.source).toBe('upload');
    expect(asset.exif.cameraModel).toBe('X100VI');
    expect(asset.exif.shutterSpeed).toBe('1/500s');
    expect(asset.exif.width).toBe(4000);
    expect(asset.exif.height).toBe(3000);
    expect(asset.location.coordinates?.latitude).toBeCloseTo(35.6894, 3);
  });
});
