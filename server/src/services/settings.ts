import type { Settings } from '@prisma/client';
import type { Db } from '../db.js';

export async function getSettings(db: Db): Promise<Settings> {
  const s = await db.settings.findUnique({ where: { id: 1 } });
  if (!s) throw new Error('Settings row missing — run the seed');
  return s;
}
