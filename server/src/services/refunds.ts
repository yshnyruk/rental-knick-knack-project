import type { RefundReason } from '@prisma/client';
import { prisma, type Db } from '../db.js';
import { payments } from '../integrations/payments/index.js';
import { formatPhone } from '../lib/phone.js';
import { lockOrder } from './locks.js';
import { Outbox, T } from './messages.js';

/**
 * Refunds (BP-08, BR-29, BR-30).
 * - Online payments are refunded through the provider; a failed refund is retried up to three more times,
 *   an hour apart, then flagged and the owner gets MT-08.
 * - Money that was never paid online (fee marked paid by the owner) becomes a manual refund the owner returns personally.
 */
export const MAX_ATTEMPTS = 4;
export const RETRY_DELAY_MS = 60 * 60 * 1000;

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

/** Attempts one refund through the provider. Safe to call repeatedly. */
export async function attemptRefund(id: string) {
  const r = await prisma.refund.findUnique({
    where: { id },
    include: {
      payment: true,
      booking: { include: { customer: true } },
      order: { include: { customer: true } },
    },
  });
  if (!r || r.status !== 'PENDING' || r.manual || !r.payment) return;

  const res = await payments.refund(r.payment.id, r.amount);
  const attempts = r.attempts + 1;
  if (res.ok) {
    await prisma.refund.update({ where: { id }, data: { status: 'DONE', attempts, completedAt: new Date() } });
    if (r.returnRequestId) await onReturnRefunded(r.returnRequestId);
    return;
  }
  if (attempts >= MAX_ATTEMPTS) {
    await prisma.refund.update({ where: { id }, data: { status: 'FLAGGED', attempts } });
    const c = r.booking?.customer ?? r.order?.customer;
    const out = new Outbox();
    out.owner('MT-08', T.mt08({ amount: r.amount, name: c?.name ?? '—', phone: c ? formatPhone(c.phone) : '—', what: r.description }));
    await out.flush();
  } else {
    await prisma.refund.update({
      where: { id },
      data: { attempts, nextAttemptAt: new Date(Date.now() + RETRY_DELAY_MS) },
    });
  }
}

async function onReturnRefunded(returnRequestId: string) {
  await prisma.$transaction(async (tx) => {
    const { orderId } = await tx.returnRequest.findUniqueOrThrow({ where: { id: returnRequestId }, select: { orderId: true } });
    await lockOrder(tx, orderId);
    const open = await tx.refund.count({ where: { returnRequestId, status: { in: ['PENDING', 'FLAGGED'] } } });
    if (open === 0) {
      await tx.returnRequest.update({ where: { id: returnRequestId }, data: { status: 'REFUNDED', refundedAt: new Date() } });
    }
  });
}

export async function processDueRefunds() {
  const due = await prisma.refund.findMany({
    where: { status: 'PENDING', manual: false, nextAttemptAt: { lte: new Date() } },
    select: { id: true },
    take: 50,
  });
  for (const r of due) await attemptRefund(r.id);
}

/** Owner returned the money personally (flagged or manual refunds). */
export async function markReturnedPersonally(id: string) {
  const r = await prisma.refund.update({
    where: { id },
    data: { status: 'RETURNED_PERSONALLY', completedAt: new Date() },
  });
  if (r.returnRequestId) await onReturnRefunded(r.returnRequestId);
  return r;
}
