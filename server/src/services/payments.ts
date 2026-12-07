import { prisma } from '../db.js';
import { config } from '../config.js';
import { conflict, notFound } from '../lib/errors.js';
import { formatPhone } from '../lib/phone.js';
import { formatDayUk } from '../lib/time.js';
import { payments } from '../integrations/payments/index.js';
import type { CallbackResult, Checkout, PayMethod } from '../integrations/payments/types.js';
import { confirmBookingPaid } from './bookings.js';
import { confirmOrderPaid } from './orders.js';
import { log } from './history.js';
import { changeBooking, changeOrder, type Change, type FullBooking, type FullOrder } from './changes.js';
import { T } from './messages.js';
import { attemptRefund, createRefund } from './refunds.js';

const PAYMENT_TARGET = { booking: true, order: true } as const;
const TOKEN_WINDOW_MS = 24 * 3600_000;

/**
 * What the C-06 payment page shows. Amounts are fixed when payment starts (BR-54).
 * sync: the customer just came back from the provider's page; if our callback hasn't arrived yet,
 * ask the provider, so a late or lost callback doesn't leave a paid customer waiting.
 */
export async function checkoutInfo(paymentId: string, opts: { sync?: boolean } = {}) {
  let p = await prisma.payment.findUnique({ where: { id: paymentId }, include: PAYMENT_TARGET });
  if (!p) throw notFound('Оплату не знайдено');
  let lastAttempt: 'failure' | null = null;
  if (opts.sync && p.status === 'PENDING') {
    const r = await payments.fetchStatus(p.id).catch((e) => {
      console.error('payment status check failed', p!.id, e);
      return null;
    });
    if (r?.status === 'success') {
      await handlePaymentCallback(r);
      p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: PAYMENT_TARGET });
    } else if (r?.status === 'failure') lastAttempt = 'failure';
  }
  const target = p.booking ?? p.order;
  // Paid after the hold ran out: refunded automatically (BR-29), so the page must not show a confirmation.
  const late = p.status === 'PAID' && (await prisma.refund.count({ where: { paymentId: p.id, reason: 'LATE_PAYMENT' } })) > 0;
  // The payment ID needs no sign-in, so it hands out the booking/order link only during the
  // checkout itself; afterwards the customer has the link by email.
  const fresh = Date.now() - p.createdAt.getTime() < TOKEN_WINDOW_MS;
  return {
    id: p.id,
    kind: p.kind,
    amount: p.amount,
    status: p.status,
    late,
    lastAttempt,
    holdExpiresAt: target?.holdExpiresAt ?? null,
    bookingToken: fresh ? (p.booking?.accessToken ?? null) : null,
    bookingDate: p.booking?.date ?? null,
    orderToken: fresh ? (p.order?.accessToken ?? null) : null,
    orderNumber: p.order?.number ?? null,
  };
}

/** C-06 button pressed: how the browser gets to the provider's page for that method. */
export async function startCheckout(paymentId: string, method: PayMethod): Promise<Checkout> {
  const p = await prisma.payment.findUnique({ where: { id: paymentId }, include: PAYMENT_TARGET });
  if (!p) throw notFound('Оплату не знайдено');
  const target = p.booking ?? p.order;
  if (p.status !== 'PENDING' || target?.status !== 'AWAITING_PAYMENT') throw conflict('not_payable', 'Ця оплата вже неактуальна');
  if (target.holdExpiresAt && target.holdExpiresAt <= new Date()) throw conflict('hold_expired', 'Час на оплату вийшов');
  return payments.createCheckout({
    orderId: p.id,
    amount: p.amount,
    method,
    description: p.booking ? `Бронювання на ${formatDayUk(p.booking.date)}` : `Замовлення №${p.order!.number}`,
    resultUrl: `${config.publicUrl}/pay/${p.id}?returned=1`,
    serverUrl: `${config.publicUrl}/api/payments/callback`,
    expiresAt: target.holdExpiresAt,
  });
}

/** Provider callback (LiqPay server_url). Idempotent. */
export async function handlePaymentCallback(r: CallbackResult) {
  const ids = await prisma.payment.findUnique({ where: { id: r.orderId }, select: { bookingId: true, orderId: true } });
  if (!ids) throw notFound('Unknown payment');
  const lateRefundIds: string[] = [];
  // The payment is read under the lock of what it pays for, so a duplicate callback or a cancel can't interleave.
  const settle: Change<FullBooking | FullOrder, void> = async (target, tx, out) => {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: r.orderId }, include: { booking: true, order: true } });
    if (p.status === 'PAID') return; // duplicate callback
    if (r.status === 'pending') return; // not final yet (3-D Secure, processing…): wait for the final callback
    if (r.status !== 'success') {
      if (p.bookingId) await log(tx, 'BOOKING', p.bookingId, 'Оплата не пройшла', 'SYSTEM');
      if (p.orderId) await log(tx, 'ORDER', p.orderId, 'Оплата не пройшла', 'SYSTEM');
      return;
    }
    if (r.amount !== p.amount) throw conflict('amount_mismatch', 'Payment amount mismatch');

    await tx.payment.update({
      where: { id: p.id },
      data: { status: 'PAID', method: r.method, providerRef: r.providerRef, paidAt: new Date() },
    });

    const stillHeld = target.status === 'AWAITING_PAYMENT' && target.holdExpiresAt && target.holdExpiresAt > new Date();
    if (stillHeld) {
      if ('costumes' in target) await confirmBookingPaid(tx, target, out);
      else await confirmOrderPaid(tx, target, out);
      return;
    }

    // Late payment: the hold ran out — refund in full and tell the owner (BR-29, MT-07).
    const { customer } = target;
    const what = p.booking ? `бронювання на ${formatDayUk(p.booking.date)}` : `замовлення №${p.order!.number}`;
    const refund = await createRefund(tx, {
      amount: p.amount,
      reason: 'LATE_PAYMENT',
      description: `оплата після скасування: ${what}`,
      paymentId: p.id,
      bookingId: p.bookingId ?? undefined,
      orderId: p.orderId ?? undefined,
    });
    if (refund) lateRefundIds.push(refund.id);
    out.owner('MT-07', T.mt07({ amount: p.amount, name: customer.name, phone: formatPhone(customer.phone), what }));
    if (p.bookingId) await log(tx, 'BOOKING', p.bookingId, 'Оплата надійшла після скасування — повернуто', 'SYSTEM');
    if (p.orderId) await log(tx, 'ORDER', p.orderId, 'Оплата надійшла після скасування — повернуто', 'SYSTEM');
  };
  if (ids.bookingId) await changeBooking(ids.bookingId, settle);
  else await changeOrder(ids.orderId!, settle);
  for (const id of lateRefundIds) await attemptRefund(id);
}
