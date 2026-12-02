import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';

/** Local-disk photo storage served at /uploads. Swap for S3-compatible storage later. */
const ALLOWED = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic']);

export async function savePhoto(filename: string, data: Buffer): Promise<string> {
  const ext = extname(filename).toLowerCase() || '.jpg';
  if (!ALLOWED.has(ext)) throw new Error('Unsupported image type');
  await mkdir(config.uploadsDir, { recursive: true });
  const name = `${randomUUID()}${ext}`;
  await writeFile(join(config.uploadsDir, name), data);
  return `/uploads/${name}`;
}

export async function deletePhoto(path: string) {
  if (!path.startsWith('/uploads/')) return;
  await unlink(join(config.uploadsDir, path.slice('/uploads/'.length))).catch(() => {});
}
