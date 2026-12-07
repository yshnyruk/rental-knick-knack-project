import type { Refund, RefundReason } from '@prisma/client';
import { prisma, type Db, type Tx } from '../db.js';
import { payments } from '../integrations/payments/index.js';
import { conflict, notFound } from '../lib/errors.js';
import { formatPhone } from '../lib/phone.js';
import { changeBooking, changeOrder } from './changes.js';
import { log } from './history.js';
import { T, type Outbox } from './messages.js';

/**
 * Refunds (BP-08, BR-29, BR-30): everything from "this money is owed" (createRefund) to "it is returned".
 * Callers do nothing after createRefund: the scheduled job is the only sender.
 * - Online payments are refunded through the provider; a failed refund is retried up to three more times,
 *   an hour apart, then flagged and the owner gets MT-08. Retrying is safe: the provider adapter looks
 *   the refund up by its id before sending it.
 * - Money that was never paid online (fee marked paid by the owner) becomes a manual refund the owner returns personally.
 */
export const MAX_ATTEMPTS = 4;
export const RETRY_DELAY_MS = 60 * 60 * 1000;
/** How soon to look again at a refund the provider is still processing. */
const PENDING_RECHECK_MS = 5 * 60 * 1000;

export interface RefundInput {
  amount: number;
  reason: RefundReason;
  description: string;
  paymentId?: string | null;
  bookingId?: string;
  orderId?: string;
  returnRequestId?: string;
}

export async function createRefund(db: Db, r: RefundInput) {
  if (r.amount <= 0) return null;
  const payment = r.paymentId ? await db.payment.findUnique({ where: { id: r.paymentId } }) : null;
  const manual = !payment || payment.method === 'OWNER_MARKED' || !payment.providerRef;
  return db.refund.create({
    data: {
      amount: r.amount,
      reason: r.reason,
      description: r.description,
      paymentId: payment?.id ?? null,
      bookingId: r.bookingId,
      orderId: r.orderId,
      returnRequestId: r.returnRequestId,
      manual,
    },
  });
}

/** Changes a refund under the lock of the order or booking it belongs to. */
function changeRefund<T>(r: Refund, run: (tx: Tx, out: Outbox) => Promise<T>) {
  return r.orderId ? changeOrder(r.orderId, (_, tx, out) => run(tx, out)) : changeBooking(r.bookingId!, (_, tx, out) => run(tx, out));
}

/** The money is back with the customer. Closes the return request once nothing is owed on it. */
async function complete(tx: Tx, r: Refund, status: 'DONE' | 'RETURNED_PERSONALLY') {
  await tx.refund.update({ where: { id: r.id }, data: { status, completedAt: new Date() } });
  if (!r.returnRequestId) return;
  const open = await tx.refund.count({ where: { returnRequestId: r.returnRequestId, status: { in: ['PENDING', 'FLAGGED'] } } });
  if (open > 0) return;
  const closed = await tx.returnRequest.updateMany({
    where: { id: r.returnRequestId, status: 'ITEMS_RECEIVED' },
    data: { status: 'REFUNDED', refundedAt: new Date() },
  });
  if (closed.count && status === 'DONE') await log(tx, 'RETURN', r.returnRequestId, 'Кошти повернено', 'SYSTEM');
  if (closed.count && status === 'RETURNED_PERSONALLY') await log(tx, 'RETURN', r.returnRequestId, 'Кошти повернено особисто', 'OWNER');
}

/** One attempt through the provider. */
async function send(id: string) {
  const r = await prisma.refund.findUnique({
    where: { id },
    include: {
      payment: true,
      booking: { include: { customer: true } },
      order: { include: { customer: true } },
    },
  });
  if (!r || r.status !== 'PENDING' || r.manual || !r.payment) return;

  const res = await payments.refund(r.payment.providerRef!, r.amount, r.id);
  if (res.state === 'pending') {
    await prisma.refund.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() + PENDING_RECHECK_MS) } });
    return;
  }
  const attempts = r.attempts + 1;
  await changeRefund(r, async (tx, out) => {
    await tx.refund.update({ where: { id }, data: { attempts } });
    if (res.state === 'done') return complete(tx, r, 'DONE');
    console.warn('refund attempt failed', id, res.error);
    if (attempts < MAX_ATTEMPTS) {
      await tx.refund.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() + RETRY_DELAY_MS) } });
      return;
    }
    await tx.refund.update({ where: { id }, data: { status: 'FLAGGED' } });
    const c = r.booking?.customer ?? r.order?.customer;
    out.owner('MT-08', T.mt08({ amount: r.amount, name: c?.name ?? '—', phone: c ? formatPhone(c.phone) : '—', what: r.description }));
  });
}

/** The scheduled job. It never overlaps itself and there is one API instance, so each refund has one sender. */
export async function processDueRefunds() {
  const due = await prisma.refund.findMany({
    where: { status: 'PENDING', manual: false, nextAttemptAt: { lte: new Date() } },
    select: { id: true },
    orderBy: { nextAttemptAt: 'asc' },
    take: 50,
  });
  for (const { id } of due) {
    try {
      await send(id);
    } catch (e) {
      console.error('refund processing failed', id, e);
    }
  }
}

/** Owner returned the money personally (flagged or manual refunds). */
export async function markReturnedPersonally(id: string) {
  const found = await prisma.refund.findUnique({ where: { id } });
  if (!found) throw notFound();
  await changeRefund(found, async (tx) => {
    const r = await tx.refund.findUniqueOrThrow({ where: { id } });
    if (!(r.status === 'FLAGGED' || (r.status === 'PENDING' && r.manual))) throw conflict('bad_status', 'Це повернення не потребує дій');
    await complete(tx, r, 'RETURNED_PERSONALLY');
    const [type, targetId] = r.orderId ? (['ORDER', r.orderId] as const) : (['BOOKING', r.bookingId!] as const);
    await log(tx, type, targetId, 'Кошти повернено особисто', 'OWNER', { details: `${r.amount / 100} ₴` });
  });
}
