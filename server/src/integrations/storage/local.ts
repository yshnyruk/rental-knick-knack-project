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

/** Every stored return photo and when it arrived. */
export async function listReturnPhotos(): Promise<{ path: string; uploadedAt: Date }[]> {
  const dir = join(config.uploadsDir, 'returns');
  const names = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  return Promise.all(names.map(async (name) => ({ path: `/uploads/returns/${name}`, uploadedAt: (await stat(join(dir, name))).mtime })));
}

export async function deletePhoto(path: string) {
  if (!path.startsWith('/uploads/')) return;
  await unlink(join(config.uploadsDir, path.slice('/uploads/'.length))).catch(() => {});
}
