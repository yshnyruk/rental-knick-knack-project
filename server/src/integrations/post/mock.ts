import { prisma } from '../../db.js';
import { tableRate } from './rates.js';
import type { ParcelStatus, PostProvider } from './types.js';

/** Mock post service. Parcel state lives in MockParcel and is moved by hand on the dev page (/dev). */
export const mockPost: PostProvider = {
  name: 'mock',
  rate: tableRate,
  async registerParcel(service, trackingNumber) {
    await prisma.mockParcel.upsert({
      where: { trackingNumber },
      create: { trackingNumber, service },
      update: { service },
    });
  },
  async status(trackingNumber): Promise<ParcelStatus> {
    const p = await prisma.mockParcel.findUnique({ where: { trackingNumber } });
    return p?.state ?? 'UNKNOWN';
  },
};
