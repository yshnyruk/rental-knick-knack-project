import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteOrphanPhotos, ORPHAN_AGE_MS } from '../src/integrations/storage/local.js';
import { redactTokens } from '../src/lib/redact.js';
import { randomToken } from '../src/lib/crypto.js';

describe('redactTokens', () => {
  it('hides access tokens in URLs and keeps database IDs', () => {
    const token = randomToken(24);
    expect(token).toHaveLength(32);
    expect(redactTokens(`/api/bookings/${token}/cancel`)).toBe('/api/bookings/***/cancel');
    expect(redactTokens(`/api/payments/${token}?sync=1`)).toBe('/api/payments/***?sync=1');
    expect(redactTokens('/api/admin/bookings/cmh3k2x9a0000abcd1234efgh')).toBe('/api/admin/bookings/cmh3k2x9a0000abcd1234efgh');
  });
});

describe('deleteOrphanPhotos', () => {
  let dir: string;
  const now = Date.now();
  const old = (now - ORPHAN_AGE_MS - 60_000) / 1000;
  const uuid = (n: number) => `0000000${n}-aaaa-bbbb-cccc-dddddddddddd`;

  async function put(rel: string, ageSec = old) {
    await writeFile(join(dir, rel), 'x');
    await utimes(join(dir, rel), ageSec, ageSec);
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'uploads-'));
    await mkdir(join(dir, 'returns'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('deletes only old, unreferenced files that savePhoto named', async () => {
    await put(`${uuid(1)}.jpg`); // old orphan → deleted
    await put(`returns/${uuid(2)}.png`); // old orphan return photo → deleted
    await put(`${uuid(3)}.jpg`); // old but referenced → kept
    await put(`returns/${uuid(4)}.webp`); // old but referenced → kept
    await put(`returns/${uuid(5)}.heic`, now / 1000); // fresh orphan (form still open) → kept
    await put('logo.png'); // not ours → kept
    const referenced = new Set([`/uploads/${uuid(3)}.jpg`, `/uploads/returns/${uuid(4)}.webp`]);

    expect(await deleteOrphanPhotos(referenced, dir, now)).toBe(2);
    expect((await readdir(dir)).sort()).toEqual([`${uuid(3)}.jpg`, 'logo.png', 'returns'].sort());
    expect((await readdir(join(dir, 'returns'))).sort()).toEqual([`${uuid(4)}.webp`, `${uuid(5)}.heic`].sort());
  });

  it('copes with a missing folder', async () => {
    await rm(join(dir, 'returns'), { recursive: true });
    expect(await deleteOrphanPhotos(new Set(), dir, now)).toBe(0);
  });
});
