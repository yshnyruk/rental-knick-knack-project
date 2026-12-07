import type { Tx } from '../db.js';

/**
 * Row locks that serialize changes to one booking or order. Take the lock first, then read and check the rules:
 * a second request waits here and then sees the new state. A status condition on the update would not be enough,
 * because a partial cancel leaves the status unchanged. Return requests are covered by their order's lock.
 * The lock is released when the transaction ends.
 */
export async function lockBooking(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE id = ${id} FOR UPDATE`;
}

export async function lockOrder(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Order" WHERE id = ${id} FOR UPDATE`;
}
