import type { Booking, Order, Payment } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { formatDayUk } from '../lib/time.js';
import { cancelBookingLines, confirmBookingPaid } from './bookings.js';
import { changeBooking, changeOrder, type Change, type FullBooking, type FullOrder } from './changes.js';
import { log } from './history.js';
import type { Outbox } from './messages.js';
import { cancelOrder, confirmOrderPaid } from './orders.js';

/**
 * The hold (BR-28): the 20 minutes a booking or an order is kept for its customer while its payment is pending.
 * The payment module deals with holds, never with bookings or orders; each of those is one adapter here.
 */
export type Held = FullBooking | FullOrder;

export interface Hold {
  kind: 'BOOKING' | 'ORDER';
  id: string;
  /** For inside a sentence: "бронювання на 12 грудня", "замовлення №1001". */
  label: string;
  /** What the provider's invoice says. */
  description: string;
  /** Runs `run` on the held record under its row lock (services/changes.ts). */
  change<T>(run: Change<Held, T>): Promise<T>;
  /** The payment arrived in time: the booking or order is confirmed. */
  confirmPaid(tx: Tx, record: Held, out: Outbox): Promise<void>;
  /** Writes to the history of the booking or order (FR-49), as the system. */
  note(tx: Tx, text: string): Promise<void>;
}

type PaymentWithTarget = Payment & { booking: Booking | null; order: Order | null };

/** The hold a payment is for. */
export function holdOf(p: PaymentWithTarget): Hold {
  if (p.booking) {
    const { id, date } = p.booking;
    return {
      kind: 'BOOKING',
      id,
      label: `бронювання на ${formatDayUk(date)}`,
      description: `Бронювання на ${formatDayUk(date)}`,
      change: (run) => changeBooking(id, run as Change<FullBooking, never>),
      confirmPaid: (tx, record, out) => confirmBookingPaid(tx, record as FullBooking, out),
      note: async (tx, text) => void (await log(tx, 'BOOKING', id, text, 'SYSTEM')),
    };
  }
  if (p.order) {
    const { id, number } = p.order;
    return {
      kind: 'ORDER',
      id,
      label: `замовлення №${number}`,
      description: `Замовлення №${number}`,
      change: (run) => changeOrder(id, run as Change<FullOrder, never>),
      confirmPaid: (tx, record, out) => confirmOrderPaid(tx, record as FullOrder, out),
      note: async (tx, text) => void (await log(tx, 'ORDER', id, text, 'SYSTEM')),
    };
  }
  throw new Error(`Payment ${p.id} is for nothing`);
}

/** A hold whose time has run out. */
export interface OverdueHold {
  id: string;
  holdExpiresAt: Date;
  /** The payments still open on it, with their invoices. */
  payments: { providerRef: string | null }[];
  /** Cancels it as the system, unless it changed since it was listed (then it throws an AppError). */
  cancel(): Promise<unknown>;
}

const lapsed = (t: { status: string; holdExpiresAt: Date | null }) => t.status === 'AWAITING_PAYMENT' && !!t.holdExpiresAt && t.holdExpiresAt < new Date();

/** Every booking and order whose hold has ended and is still unpaid (BR-28). */
export async function overdueHolds(): Promise<OverdueHold[]> {
  const where = { status: 'AWAITING_PAYMENT', holdExpiresAt: { lt: new Date() } } as const;
  const include = { payments: { where: { status: 'PENDING' } } } as const;
  const [bookings, orders] = await Promise.all([prisma.booking.findMany({ where, include }), prisma.order.findMany({ where, include })]);
  const opts = { actor: 'SYSTEM', reason: 'Не сплачено за 20 хвилин', onlyIf: lapsed } as const;
  return [
    ...bookings.map((b) => ({ id: b.id, holdExpiresAt: b.holdExpiresAt!, payments: b.payments, cancel: () => cancelBookingLines(b.id, 'ALL', { ...opts, refundOverride: false }) })),
    ...orders.map((o) => ({ id: o.id, holdExpiresAt: o.holdExpiresAt!, payments: o.payments, cancel: () => cancelOrder(o.id, 'ALL', opts) })),
  ];
}
