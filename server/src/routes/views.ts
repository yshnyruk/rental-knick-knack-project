import { prisma } from '../db.js';
import { isBeforeDayStart } from '../lib/time.js';
import { maskEmail } from '../lib/privacy.js';
import { activeLines } from '../services/bookings.js';
import type { FullBooking, FullOrder } from '../services/changes.js';
import { returnEligibility, returnWindowEnd } from '../services/returns.js';
import { itemsTotal, orderTotal, returnRefund } from '../domain/orderMoney.js';
import { getSettings } from '../services/settings.js';
import type { BookingView, OrderView } from '../../../shared/wire.js';

// These two answer the guest link, so they carry no name or phone, and only a masked email.
// The owner's screens add the contact details themselves (admin.ts).
const sentTo = (r: { contactEmail: string | null }) => r.contactEmail && maskEmail(r.contactEmail);

/** C-08 */
export async function bookingView(b: FullBooking): Promise<BookingView<Date>> {
  const photos = await prisma.photo.findMany({ where: { costumeId: { in: b.costumes.map((l) => l.costumeId) }, sortOrder: 0 } });
  const cover = new Map(photos.map((p) => [p.costumeId, p.path]));
  const pending = b.status === 'AWAITING_PAYMENT' ? await prisma.payment.findFirst({ where: { bookingId: b.id, status: 'PENDING' } }) : null;
  const active = activeLines(b);
  const settings = await getSettings(prisma);
  return {
    token: b.accessToken,
    number: b.number,
    date: b.date,
    status: b.status,
    source: b.source,
    sentTo: sentTo(b),
    price: b.price,
    bookingFee: b.bookingFee,
    deposit: b.deposit,
    pickupTime: settings.pickupTime,
    returnTime: settings.returnTime,
    pickupAddress: settings.pickupAddress,
    plannedPickupSlot: b.plannedPickupSlot,
    plannedReturnSlot: b.plannedReturnSlot,
    feePaidBy: b.feePaidBy,
    holdExpiresAt: b.holdExpiresAt,
    pendingPaymentId: pending?.id ?? null,
    canChange: b.status === 'BOOKED' || b.status === 'AWAITING_PAYMENT',
    feeRefundable: isBeforeDayStart(b.date),
    lines: b.costumes.map((l) => ({
      id: l.id,
      status: l.status,
      costume: {
        id: l.costume.id,
        name: l.costume.name,
        ageMin: l.costume.ageMin,
        ageMax: l.costume.ageMax,
        heightMin: l.costume.heightMin,
        heightMax: l.costume.heightMax,
        status: l.costume.status,
        cover: cover.get(l.costumeId) ?? null,
      },
    })),
    activeCount: active.length,
  };
}

/** C-16 */
export async function orderView(o: FullOrder): Promise<OrderView<Date>> {
  const covers = await prisma.photo.findMany({ where: { itemId: { in: o.lines.map((l) => l.itemId) }, sortOrder: 0 } });
  const cover = new Map(covers.map((p) => [p.itemId, p.path]));
  const pending = o.status === 'AWAITING_PAYMENT' ? await prisma.payment.findFirst({ where: { orderId: o.id, status: 'PENDING' } }) : null;
  const refunds = await prisma.refund.findMany({ where: { orderId: o.id }, orderBy: { createdAt: 'asc' } });
  const returns = await prisma.returnRequest.findMany({ where: { orderId: o.id }, include: { lines: true }, orderBy: { createdAt: 'desc' } });
  const el = await returnEligibility(o);
  return {
    token: o.accessToken,
    number: o.number,
    status: o.status,
    fulfilment: o.fulfilment,
    postService: o.postService,
    city: o.city,
    branch: o.branch,
    sentTo: sentTo(o),
    paymentMethod: o.paymentMethod,
    itemsTotal: itemsTotal(o.lines),
    deliveryCharge: o.deliveryCharge,
    total: orderTotal(o),
    prepayment: o.prepayment,
    trackingNumber: o.trackingNumber,
    createdAt: o.createdAt,
    placedAt: o.placedAt,
    sentAt: o.sentAt,
    receivedAt: o.receivedAt,
    pickupDeadline: o.pickupDeadline,
    holdExpiresAt: o.holdExpiresAt,
    pendingPaymentId: pending?.id ?? null,
    canCancel: o.status === 'PLACED',
    returnUntil: returnWindowEnd(o)?.toISODate() ?? null,
    canReturn: el.ok,
    returnBlockedWhy: el.ok ? null : el.why,
    lines: o.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      name: l.name,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      canceledQty: l.canceledQty,
      returnable: l.returnable,
      weightGrams: l.weightGrams,
      cover: cover.get(l.itemId) ?? null,
    })),
    refunds: refunds.map((r) => ({ amount: r.amount, status: r.status, reason: r.reason, manual: r.manual, createdAt: r.createdAt })),
    returns: returns.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      comment: r.comment,
      rejectionReason: r.rejectionReason,
      returnMethod: r.returnMethod,
      cashRefundMethod: r.cashRefundMethod,
      cardLast4: r.cardLast4,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
      itemsReceivedAt: r.itemsReceivedAt,
      refundedAt: r.refundedAt,
      lines: r.lines.map((x) => ({ orderLineId: x.orderLineId, quantity: x.quantity })),
      amount: returnRefund(r.lines.map((x) => ({ quantity: x.quantity, unitPrice: o.lines.find((l) => l.id === x.orderLineId)?.unitPrice ?? 0 }))),
    })),
  };
}
