// src/lib/zipArchive.ts
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { downloadExportFile } from '../utils/fileDownloader';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  lastModified?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Pure TypeScript ZIP builder (Store / method 0 — zero overhead for already compressed JPEG images).
 */
export function createZipBlob(entries: ZipEntry[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const seenNames = new Map<string, number>();

  for (const entry of entries) {
    let safeName = entry.name.replace(/^\/+/, '');
    const prevCount = seenNames.get(safeName) || 0;
    seenNames.set(safeName, prevCount + 1);
    if (prevCount > 0) {
      const dotIdx = safeName.lastIndexOf('.');
      safeName =
        dotIdx > 0
          ? `${safeName.slice(0, dotIdx)}_${prevCount + 1}${safeName.slice(dotIdx)}`
          : `${safeName}_${prevCount + 1}`;
    }

    const nameBytes = encoder.encode(safeName);
    const crc = computeCrc32(entry.data);
    const size = entry.data.byteLength;
    const { dosTime, dosDate } = getDosTimeDate(entry.lastModified || new Date());

    // Local file header (30 bytes + filename)
    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lhv = new DataView(localHeader);
    lhv.setUint32(0, 0x04034b50, true); // Signature
    lhv.setUint16(4, 20, true); // Version needed
    lhv.setUint16(6, 0x0800, true); // UTF-8 flag
    lhv.setUint16(8, 0, true); // Compression method 0 (Store)
    lhv.setUint16(10, dosTime, true);
    lhv.setUint16(12, dosDate, true);
    lhv.setUint32(14, crc, true);
    lhv.setUint32(18, size, true);
    lhv.setUint32(22, size, true);
    lhv.setUint16(26, nameBytes.length, true);
    lhv.setUint16(28, 0, true); // Extra length

    const localBytes = new Uint8Array(localHeader);
    localBytes.set(nameBytes, 30);

    localParts.push(localBytes, entry.data);

    // Central directory header (46 bytes + filename)
    const centralHeader = new ArrayBuffer(46 + nameBytes.length);
    const chv = new DataView(centralHeader);
    chv.setUint32(0, 0x02014b50, true); // Signature
    chv.setUint16(4, 20, true); // Version made by
    chv.setUint16(6, 20, true); // Version needed
    chv.setUint16(8, 0x0800, true); // UTF-8 flag
    chv.setUint16(10, 0, true); // Compression method 0 (Store)
    chv.setUint16(12, dosTime, true);
    chv.setUint16(14, dosDate, true);
    chv.setUint32(16, crc, true);
    chv.setUint32(20, size, true);
    chv.setUint32(24, size, true);
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint16(30, 0, true); // Extra length
    chv.setUint16(32, 0, true); // Comment length
    chv.setUint16(34, 0, true); // Disk number start
    chv.setUint16(36, 0, true); // Internal attributes
    chv.setUint32(38, 0, true); // External attributes
    chv.setUint32(42, offset, true); // Relative offset of local header

    const centralBytes = new Uint8Array(centralHeader);
    centralBytes.set(nameBytes, 46);
    centralParts.push(centralBytes);

    offset += localBytes.length + size;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.byteLength;
  }

  // End of central directory record (22 bytes)
  const eocd = new ArrayBuffer(22);
  const eocdView = new DataView(eocd);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  return new Blob(
    [
      ...(localParts as BlobPart[]),
      ...(centralParts as BlobPart[]),
      new Uint8Array(eocd),
    ],
    { type: 'application/zip' }
  );
}

export function sanitizeArchiveEntryName(input: string, fallback = 'item'): string {
  const cleaned = String(input || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.94
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode JPEG image.'));
      },
      'image/jpeg',
      quality
    );
  });
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Exports either one or multiple individual JPEG files, or a single grouped ZIP archive.
 * Supports both Web browser downloads and native Capacitor Android file write + Share sheet.
 */
export async function exportJpegBundle(options: {
  files: Array<{ name: string; bytes: Uint8Array }>;
  mode: 'individual' | 'zip';
  zipFileName: string;
  shareTitle?: string;
}): Promise<void> {
  const { files, mode, zipFileName, shareTitle } = options;
  if (files.length === 0) return;

  if (mode === 'zip') {
    const zipBlob = createZipBlob(
      files.map((f) => ({ name: f.name, data: f.bytes }))
    );
    await downloadExportFile(zipBlob, zipFileName, 'application/zip');
    return;
  }

  // Individual mode
  if (files.length === 1) {
    await downloadExportFile(files[0].bytes, files[0].name, 'image/jpeg');
    return;
  }

  if (Capacitor.isNativePlatform()) {
    const uris: string[] = [];
    for (const file of files) {
      const base64Data = uint8ToBase64(file.bytes);
      try {
        const res = await Filesystem.writeFile({
          path: file.name,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        uris.push(res.uri);
      } catch {
        const res = await Filesystem.writeFile({
          path: file.name,
          data: base64Data,
          directory: Directory.Cache,
          recursive: true,
        });
        uris.push(res.uri);
      }
    }

    try {
      await Share.share({
        title: shareTitle || 'Exported JPEG Files',
        text: `Exported ${files.length} JPEG files from Wolf Palomar Gym`,
        files: uris,
        dialogTitle: shareTitle || `Save / Share ${files.length} JPEG Files`,
      });
    } catch (shareErr: any) {
      if (shareErr?.name !== 'AbortError') {
        console.warn('Multi-JPEG share sheet notice:', shareErr);
      }
    }
    return;
  }

  // Web browser sequential downloads with slight stagger so browsers don't block multiple downloads
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    await downloadExportFile(f.bytes, f.name, 'image/jpeg');
    if (i < files.length - 1) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }
}
