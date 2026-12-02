import { prisma } from '../db.js';
import { config } from '../config.js';
import { conflict, notFound } from '../lib/errors.js';
import { formatPhone } from '../lib/phone.js';
import { formatDayUk } from '../lib/time.js';
import { payments } from '../integrations/payments/index.js';
import type { CallbackResult } from '../integrations/payments/types.js';
import { confirmBookingPaid } from './bookings.js';
import { confirmOrderPaid } from './orders.js';
import { log } from './history.js';
import { Outbox, T } from './messages.js';
import { attemptRefund, createRefund } from './refunds.js';

/** What the C-06 payment page shows. Amounts are fixed when payment starts (BR-54). */
export async function checkoutInfo(paymentId: string) {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { booking: true, order: true },
  });
  if (!p) throw notFound('Оплату не знайдено');
  const target = p.booking ?? p.order;
  const { checkoutUrl } = await payments.createCheckout({
    orderId: p.id,
    amount: p.amount,
    description: p.booking ? `Бронювання на ${formatDayUk(p.booking.date)}` : `Замовлення №${p.order!.number}`,
    resultUrl: `${config.publicUrl}/pay/${p.id}`,
    serverUrl: `/api/payments/callback`,
  });
  return {
    id: p.id,
    kind: p.kind,
    amount: p.amount,
    status: p.status,
    holdExpiresAt: target?.holdExpiresAt ?? null,
    bookingToken: p.booking?.accessToken ?? null,
    bookingDate: p.booking?.date ?? null,
    orderToken: p.order?.accessToken ?? null,
    orderNumber: p.order?.number ?? null,
    checkoutUrl,
  };
}

/** Provider callback (LiqPay server_url). Idempotent. */
export async function handlePaymentCallback(r: CallbackResult) {
  const out = new Outbox();
  const lateRefundIds: string[] = [];
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: r.orderId }, include: { booking: { include: { customer: true } }, order: { include: { customer: true } } } });
    if (!p) throw notFound('Unknown payment');
    if (p.status === 'PAID') return; // duplicate callback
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

    const target = p.booking ?? p.order;
    const stillHeld = target && target.status === 'AWAITING_PAYMENT' && target.holdExpiresAt && target.holdExpiresAt > new Date();
    if (stillHeld) {
      if (p.booking) await confirmBookingPaid(tx, p.booking.id, out);
      else await confirmOrderPaid(tx, p.order!.id, out);
      return;
    }

    // Late payment: the hold ran out — refund in full and tell the owner (BR-29, MT-07).
    const customer = p.booking?.customer ?? p.order!.customer;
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
  });
  await out.flush();
  for (const id of lateRefundIds) await attemptRefund(id);
}
