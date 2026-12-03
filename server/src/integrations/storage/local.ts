import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';
import { badRequest } from '../../lib/errors.js';

/** Local-disk photo storage served at /uploads. Swap for S3-compatible storage later. */

/**
 * The image type from the file's first bytes, not from its name or the browser's Content-Type,
 * so nothing but a real photo is ever stored and served from our origin.
 */
export function imageExt(data: Buffer): string | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return '.jpg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  if (data.length >= 12 && data.toString('latin1', 4, 8) === 'ftyp') {
    const brand = data.toString('latin1', 8, 12);
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return '.heic';
  }
  return null;
}

/** folder: '' for catalogue photos; 'returns' for customers' return photos (not publicly cached, see deploy/Caddyfile). */
export async function savePhoto(data: Buffer, folder: '' | 'returns' = ''): Promise<string> {
  const ext = imageExt(data);
  if (!ext) throw badRequest('Завантажте фото у форматі JPG, PNG, WEBP або HEIC');
  const dir = join(config.uploadsDir, folder);
  await mkdir(dir, { recursive: true });
  const name = `${randomUUID()}${ext}`;
  await writeFile(join(dir, name), data);
  return `/uploads/${folder ? `${folder}/` : ''}${name}`;
}

const OUR_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$/;
export const ORPHAN_AGE_MS = 48 * 3600_000;

/**
 * Deletes photos no record points to: return photos whose request was never sent, or a catalogue
 * upload cut off midway. Only files savePhoto named (UUID.ext) and older than ORPHAN_AGE_MS, so a
 * customer still filling in the return form keeps theirs. `referenced` must be the complete set of
 * stored paths: if loading it fails, call nothing.
 */
export async function deleteOrphanPhotos(referenced: Set<string>, dir = config.uploadsDir, nowMs = Date.now()) {
  let deleted = 0;
  for (const folder of ['', 'returns'] as const) {
    const names = await readdir(join(dir, folder)).catch(() => [] as string[]);
    for (const name of names) {
      if (!OUR_FILE.test(name)) continue;
      const path = `/uploads/${folder ? `${folder}/` : ''}${name}`;
      if (referenced.has(path)) continue;
      const file = join(dir, folder, name);
      const { mtimeMs } = await stat(file);
      if (nowMs - mtimeMs < ORPHAN_AGE_MS) continue;
      await unlink(file).catch(() => {});
      deleted++;
    }
  }
  return deleted;
}

export async function deletePhoto(path: string) {
  if (!path.startsWith('/uploads/')) return;
  await unlink(join(config.uploadsDir, path.slice('/uploads/'.length))).catch(() => {});
}
