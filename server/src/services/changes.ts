import type { Booking, BookingCostume, Costume, Customer, Item, Order, OrderLine } from '@prisma/client';
import { prisma, type Db, type Tx } from '../db.js';
import { notFound } from '../lib/errors.js';
import { Outbox } from './messages.js';

/**
 * The one way to change an existing booking or order (return requests go through their order).
 * The action runs in a transaction that holds the row lock and gets the record as read under it, so a second
 * change waits and then sees the new state. A status condition on the update would not be enough, because a
 * partial cancel leaves the status unchanged. Messages queued in `out` are sent only after the commit.
 */
export type Change<R, T> = (record: R, tx: Tx, out: Outbox) => Promise<T>;

export type FullBooking = Booking & { customer: Customer; costumes: (BookingCostume & { costume: Costume })[] };
export type FullOrder = Order & { customer: Customer; lines: (OrderLine & { item: Item })[] };

type Where = { id: string } | { accessToken: string };

export async function loadBooking(db: Db, where: Where): Promise<FullBooking> {
  // Lines in the order they were booked; without it Postgres may reorder them after a swap. IDs grow with creation.
  const b = await db.booking.findUnique({ where, include: { customer: true, costumes: { include: { costume: true }, orderBy: { id: 'asc' } } } });
  if (!b) throw notFound('Бронювання не знайдено');
  return b;
}

export async function loadOrder(db: Db, where: Where): Promise<FullOrder> {
  const o = await db.order.findUnique({ where, include: { customer: true, lines: { include: { item: true } } } });
  if (!o) throw notFound('Замовлення не знайдено');
  return o;
}

async function change<R, T>(lockAndLoad: (tx: Tx) => Promise<R>, run: Change<R, T>): Promise<T> {
  const out = new Outbox();
  const result = await prisma.$transaction(async (tx) => run(await lockAndLoad(tx), tx, out));
  await out.flush();
  return result;
}

export function changeBooking<T>(id: string, run: Change<FullBooking, T>) {
  return change(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE id = ${id} FOR UPDATE`;
    return loadBooking(tx, { id });
  }, run);
}

export function changeOrder<T>(id: string, run: Change<FullOrder, T>) {
  return change(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Order" WHERE id = ${id} FOR UPDATE`;
    return loadOrder(tx, { id });
  }, run);
}
