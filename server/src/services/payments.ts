import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, conflict, notFound } from '../lib/errors.js';
import { formatPhone } from '../lib/phone.js';
import { formatDayUk } from '../lib/time.js';
import { payments } from '../integrations/payments/index.js';
import type { CallbackResult, Checkout } from '../integrations/payments/types.js';
import { cancelBookingLines, confirmBookingPaid } from './bookings.js';
import { cancelOrder, confirmOrderPaid } from './orders.js';
import { log } from './history.js';
import { changeBooking, changeOrder, type Change, type FullBooking, type FullOrder } from './changes.js';
import { T } from './messages.js';
import { createRefund } from './refunds.js';
import type { PaymentInfo } from '../../../shared/wire.js';

/**
 * The payment of a hold (BP-08, BR-28, BR-29, BR-54), for bookings and orders alike: starting it, recording
 * what the provider reports, and ending the hold. Each payment has at most one invoice that can still be paid.
 */
const PAYMENT_TARGET = { booking: true, order: true } as const;
const TOKEN_WINDOW_MS = 24 * 3600_000;
/** How long past its end a hold is kept while the provider can't say whether it was paid. */
const UNSURE_GRACE_MS = 3600_000;
/** How long dead invoices are chased before giving up. */
const WITHDRAW_FOR_MS = 3 * 24 * 3600_000;

/** Makes an earlier invoice unpayable. A failed or expired one may refuse, which is fine; an unpaid one must not. */
async function withdraw(r: CallbackResult) {
  try {
    await payments.withdrawCheckout(r.providerRef);
  } catch (e) {
    if (r.unpaid) throw e;
    console.warn('invoice could not be withdrawn', r.providerRef, e);
  }
}

/**
 * What the C-06 payment page shows. Amounts are fixed when payment starts (BR-54).
 * sync: the customer just came back from the provider's page; if our callback hasn't arrived yet,
 * ask the provider, so a late or lost callback doesn't leave a paid customer waiting.
 */
export async function checkoutInfo(paymentId: string, opts: { sync?: boolean } = {}): Promise<PaymentInfo<Date>> {
  let p = await prisma.payment.findUnique({ where: { id: paymentId }, include: PAYMENT_TARGET });
  if (!p) throw notFound('Оплату не знайдено');
  let lastAttempt: 'failure' | null = null;
  if (opts.sync && p.status === 'PENDING' && p.providerRef) {
    const r = await payments.fetchStatus(p.providerRef).catch((e) => {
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

/**
 * C-06 button pressed: how the browser gets to the provider's page.
 * A payment keeps at most one payable invoice, so an earlier one is settled or withdrawn first.
 */
export async function startCheckout(paymentId: string): Promise<Checkout> {
  const p = await prisma.payment.findUnique({ where: { id: paymentId }, include: PAYMENT_TARGET });
  if (!p) throw notFound('Оплату не знайдено');
  const target = p.booking ?? p.order;
  if (p.status !== 'PENDING' || target?.status !== 'AWAITING_PAYMENT') throw conflict('not_payable', 'Ця оплата вже неактуальна');
  if (target.holdExpiresAt && target.holdExpiresAt <= new Date()) throw conflict('hold_expired', 'Час на оплату вийшов');
  const resultUrl = `${config.publicUrl}/pay/${p.id}?returned=1`;

  if (p.providerRef) {
    const earlier = await payments.fetchStatus(p.providerRef);
    // Already paid or being paid: show the waiting page rather than offer a second charge.
    if (earlier?.status === 'success') await handlePaymentCallback(earlier);
    if (earlier && (earlier.status === 'success' || (earlier.status === 'pending' && !earlier.unpaid))) {
      return { mode: 'redirect', url: resultUrl };
    }
    if (earlier) await withdraw(earlier);
  }

  const { checkout, providerRef } = await payments.createCheckout({
    reference: p.id,
    amount: p.amount,
    description: p.booking ? `Бронювання на ${formatDayUk(p.booking.date)}` : `Замовлення №${p.order!.number}`,
    resultUrl,
    callbackUrl: `${config.publicUrl}/api/payments/callback`,
    expiresAt: target.holdExpiresAt,
  });
  if (providerRef) await prisma.payment.update({ where: { id: p.id }, data: { providerRef } });
  return checkout;
}

/** Provider callback. Idempotent. */
export async function handlePaymentCallback(r: CallbackResult) {
  const ids = await prisma.payment.findUnique({ where: { id: r.reference }, select: { bookingId: true, orderId: true } });
  if (!ids) throw notFound('Unknown payment');
  // The payment is read under the lock of what it pays for, so a duplicate callback or a cancel can't interleave.
  const settle: Change<FullBooking | FullOrder, void> = async (target, tx, out) => {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: r.reference }, include: { booking: true, order: true } });
    if (p.status === 'PAID') return; // duplicate callback
    if (r.status === 'pending') return; // not final yet (3-D Secure, processing…): wait for the final callback
    if (r.status !== 'success') {
      if (p.bookingId) await log(tx, 'BOOKING', p.bookingId, 'Оплата не пройшла', 'SYSTEM');
      if (p.orderId) await log(tx, 'ORDER', p.orderId, 'Оплата не пройшла', 'SYSTEM');
      return;
    }
    if (r.amount !== p.amount) throw conflict('amount_mismatch', 'Payment amount mismatch');

    const paidAt = r.at ?? new Date();
    await tx.payment.update({
      where: { id: p.id },
      data: { status: 'PAID', method: r.method, providerRef: r.providerRef, paidAt },
    });

    // What counts is when the money was paid, not when we heard of it.
    const stillHeld = target.status === 'AWAITING_PAYMENT' && target.holdExpiresAt && paidAt <= target.holdExpiresAt;
    if (stillHeld) {
      if ('costumes' in target) await confirmBookingPaid(tx, target, out);
      else await confirmOrderPaid(tx, target, out);
      return;
    }

    // Late payment: the hold ran out — refund in full and tell the owner (BR-29, MT-07).
    const { customer } = target;
    const what = p.booking ? `бронювання на ${formatDayUk(p.booking.date)}` : `замовлення №${p.order!.number}`;
    await createRefund(tx, {
      amount: p.amount,
      reason: 'LATE_PAYMENT',
      description: `оплата після скасування: ${what}`,
      paymentId: p.id,
      bookingId: p.bookingId ?? undefined,
      orderId: p.orderId ?? undefined,
    });
    out.owner('MT-07', T.mt07({ amount: p.amount, name: customer.name, phone: formatPhone(customer.phone), what }));
    if (p.bookingId) await log(tx, 'BOOKING', p.bookingId, 'Оплата надійшла після скасування — повернуто', 'SYSTEM');
    if (p.orderId) await log(tx, 'ORDER', p.orderId, 'Оплата надійшла після скасування — повернуто', 'SYSTEM');
  };
  if (ids.bookingId) await changeBooking(ids.bookingId, settle);
  else await changeOrder(ids.orderId!, settle);
}

// ---------- ending holds (scheduled) ----------

interface Held {
  id: string;
  holdExpiresAt: Date | null;
  payments: { providerRef: string | null }[];
}

const lapsed = (t: { status: string; holdExpiresAt: Date | null }) => t.status === 'AWAITING_PAYMENT' && !!t.holdExpiresAt && t.holdExpiresAt < new Date();

/** Asks the provider before canceling, so a payment whose callback never came isn't lost. */
async function endHold(target: Held, cancel: () => Promise<unknown>) {
  try {
    for (const { providerRef } of target.payments) {
      if (!providerRef) continue;
      const r = await payments.fetchStatus(providerRef).catch((e) => {
        console.error('payment status check failed', providerRef, e);
        return 'unreachable' as const;
      });
      const unsure = r === 'unreachable' || (r?.status === 'pending' && !r.unpaid);
      if (unsure && Date.now() - target.holdExpiresAt!.getTime() < UNSURE_GRACE_MS) return;
      // Confirms a payment made in time; refunds a late one.
      if (r !== 'unreachable' && r?.status === 'success') await handlePaymentCallback(r);
    }
    await cancel();
  } catch (e) {
    // AppError: it changed since it was listed (paid, or canceled by hand), so there is nothing to do.
    if (!(e instanceof AppError) || e.code === 'amount_mismatch') console.error('ending the hold failed', target.id, e);
  }
}

/** Unpaid bookings and orders are canceled once their hold ends (BR-28). */
export async function expireHolds() {
  const where = { status: 'AWAITING_PAYMENT', holdExpiresAt: { lt: new Date() } } as const;
  const include = { payments: { where: { status: 'PENDING' } } } as const;
  const bookings = await prisma.booking.findMany({ where, include });
  const orders = await prisma.order.findMany({ where, include });
  const opts = { actor: 'SYSTEM', reason: 'Не сплачено за 20 хвилин', onlyIf: lapsed } as const;
  for (const b of bookings) await endHold(b, () => cancelBookingLines(b.id, 'ALL', { ...opts, refundOverride: false }));
  for (const o of orders) await endHold(o, () => cancelOrder(o.id, 'ALL', opts));
}

/**
 * Invoices of canceled or expired payments must not stay payable. If one turns out to be paid after all,
 * it is recorded and so refunded (BR-29). providerRef is cleared once there is nothing left to do.
 */
export async function withdrawDeadInvoices() {
  const dead = await prisma.payment.findMany({
    where: { status: 'EXPIRED', providerRef: { not: null }, createdAt: { gt: new Date(Date.now() - WITHDRAW_FOR_MS) } },
  });
  for (const p of dead) {
    try {
      const r = await payments.fetchStatus(p.providerRef!);
      if (r?.status === 'success') await handlePaymentCallback(r);
      if (r?.status === 'success' || (r?.status === 'pending' && !r.unpaid)) continue;
      if (r) await withdraw(r);
      await prisma.payment.updateMany({ where: { id: p.id, status: 'EXPIRED' }, data: { providerRef: null } });
    } catch (e) {
      console.error('withdrawing an invoice failed', p.id, e);
    }
  }
}
