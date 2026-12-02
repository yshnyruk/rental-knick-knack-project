import type { Prisma, Settings } from '@prisma/client';
import type { Db } from '../db.js';
import { uah } from '../lib/money.js';

/**
 * Starting values for the single Settings row. Business name, address and contacts are
 * placeholders; the owner edits them in O-16. The seed uses the same values.
 */
export const DEFAULT_SETTINGS: Prisma.SettingsCreateInput = {
  id: 1,
  shopName: 'НАЗВА',
  costumePrice: uah(900),
  bookingFee: uah(150),
  deposit: uah(1000),
  pickupTime: '15:00',
  returnTime: '11:00',
  pickupAddress: 'вул. Прикладна, 1, Київ',
  contactPhone: '+380500000000',
  contactViber: '+380500000000',
  contactTelegram: 'nazva',
  contactWhatsapp: '+380500000000',
  contactEmail: 'hello@nazva.example',
};

/** Creates the Settings row on a fresh database; never changes an existing one. */
export async function ensureSettings(db: Db): Promise<void> {
  await db.settings.upsert({ where: { id: 1 }, create: DEFAULT_SETTINGS, update: {} });
}

export async function getSettings(db: Db): Promise<Settings> {
  const s = await db.settings.findUnique({ where: { id: 1 } });
  if (!s) throw new Error('Settings row missing — run the seed');
  return s;
}
