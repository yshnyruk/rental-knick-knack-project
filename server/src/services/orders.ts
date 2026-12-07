import type { Actor, Customer, Item, Order, OrderLine, PostService } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { newPaymentId, randomToken } from '../lib/crypto.js';
import { formatPhone } from '../lib/phone.js';
import { now, pickupDeadline, kyiv } from '../lib/time.js';
import { post, POST_SERVICE_NAMES } from '../integrations/post/index.js';
import { MAX_PARCEL_GRAMS } from '../integrations/post/rates.js';
import {
  amountDueOnline,
  activeQty,
  cancelLines,
  codPrepayment,
  itemsTotal,
  parcelReturnedRefund,
  totalWeight,
  type OrderMoneyState,
} from '../domain/orderMoney.js';
import { log } from './history.js';
import { lockOrder } from './locks.js';
import { Outbox, T, orderLink } from './messages.js';
import { createRefund } from './refunds.js';
import { getSettings } from './settings.js';
import { upsertCustomer, type CustomerInput } from './customers.js';
import { HOLD_MINUTES } from './bookings.js';

export type FullOrder = Order & { customer: Customer; lines: (OrderLine & { item: Item })[] };
const fullInclude = { customer: true, lines: { include: { item: true } } } as const;

export async function loadOrder(db: Tx | typeof prisma, where: { id: string } | { accessToken: string }): Promise<FullOrder> {
  const o = await db.order.findUnique({ where, include: fullInclude });
  if (!o) throw notFound('Замовлення не знайдено');
  return o;
}

export const moneyState = (o: FullOrder): OrderMoneyState => ({
  fulfilment: o.fulfilment,
  paymentMethod: o.paymentMethod,
  lines: o.lines,
  deliveryCharge: o.deliveryCharge,
  prepayment: o.prepayment,
});

export const orderTotal = (o: FullOrder) => itemsTotal(o.lines) + o.deliveryCharge;

const itemsText = (lines: { name: string; quantity: number; canceledQty?: number }[]) =>
  lines
    .map((l) => ({ n: l.name, q: l.quantity - (l.canceledQty ?? 0) }))
    .filter((l) => l.q > 0)
    .map((l) => (l.q > 1 ? `${l.n} × ${l.q}` : l.n))
    .join(', ');

const PAYMENT_TEXT = { ONLINE: 'оплачено онлайн', CASH_ON_PICKUP: 'готівкою при отриманні', CASH_ON_DELIVERY: 'накладений платіж' } as const;

// ---------- quote (C-14) ----------

export interface QuoteInput {
  lines: { itemId: string; quantity: number }[];
  fulfilment: 'PICKUP' | 'POST';
  postService?: PostService | null;
}

export async function quote(db: Tx | typeof prisma, q: QuoteInput) {
  if (!q.lines.length) throw badRequest('Кошик порожній');
  const items = await db.item.findMany({ where: { id: { in: q.lines.map((l) => l.itemId) } } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = q.lines.map((l) => {
    const item = byId.get(l.itemId);
    if (!item || item.status !== 'SHOWN') throw conflict('item_unavailable', 'Виріб більше недоступний', { itemId: l.itemId });
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw badRequest('Невірна кількість');
    return { item, quantity: l.quantity };
  });
  const items_ = lines.reduce((s, l) => s + l.item.price * l.quantity, 0);
  const weight = lines.reduce((s, l) => s + l.item.weightGrams * l.quantity, 0);
  let delivery = 0;
  if (q.fulfilment === 'POST') {
    if (!q.postService) throw badRequest('Оберіть службу доставки', { field: 'postService' });
    if (weight > MAX_PARCEL_GRAMS) throw badRequest('Посилка важча за 30 кг — розділіть замовлення');
    delivery = post.rate(q.postService, weight);
  }
  return {
    lines,
    itemsTotal: items_,
    weightGrams: weight,
    deliveryCharge: delivery,
    total: items_ + delivery,
    codPrepayment: q.fulfilment === 'POST' ? codPrepayment(delivery, items_ + delivery) : 0,
  };
}

// ---------- create (BP-04, UC-03) ----------

export interface CreateOrderInput extends QuoteInput {
  customer: CustomerInput;
  sessionCustomerId?: string | null;
  paymentMethod: 'ONLINE' | 'CASH_ON_PICKUP' | 'CASH_ON_DELIVERY';
  city?: string;
  branch?: string;
  recipientName?: string;
  recipientPhone?: string;
}

export async function createOrder(input: CreateOrderInput) {
  if (input.fulfilment === 'PICKUP' && input.paymentMethod === 'CASH_ON_DELIVERY') throw badRequest('Накладений платіж — лише для доставки поштою');
  if (input.fulfilment === 'POST' && input.paymentMethod === 'CASH_ON_PICKUP') throw badRequest('Готівкою при отриманні — лише для самовивозу');
  if (input.fulfilment === 'POST') {
    if (!input.city?.trim()) throw badRequest('Вкажіть місто', { field: 'city' });
    if (!input.branch?.trim()) throw badRequest('Оберіть відділення для доставки', { field: 'branch' });
  }

  const out = new Outbox();
  const res = await prisma.$transaction(async (tx) => {
    const q = await quote(tx, input);
    // Stock goes down when ordered (BR-10); a conditional update makes overselling impossible.
    for (const l of q.lines) {
      const r = await tx.item.updateMany({ where: { id: l.item.id, stock: { gte: l.quantity } }, data: { stock: { decrement: l.quantity } } });
      if (r.count === 0) throw conflict('sold_out', `«${l.item.name}» — залишилось менше, ніж ви обрали`, { itemId: l.item.id });
    }
    const customer = await upsertCustomer(tx, input.customer, input.sessionCustomerId);
    const due = amountDueOnline(input.paymentMethod, q.itemsTotal, q.deliveryCharge);
    const placedNow = due === 0;
    const order = await tx.order.create({
      data: {
        customerId: customer.id,
        status: placedNow ? 'PLACED' : 'AWAITING_PAYMENT',
        fulfilment: input.fulfilment,
        postService: input.fulfilment === 'POST' ? input.postService : null,
        city: input.city?.trim() || null,
        branch: input.branch?.trim() || null,
        recipientName: input.recipientName?.trim() || customer.name,
        recipientPhone: input.recipientPhone?.trim() || customer.phone,
        deliveryCharge: q.deliveryCharge,
        paymentMethod: input.paymentMethod,
        prepayment: input.paymentMethod === 'CASH_ON_DELIVERY' ? q.codPrepayment : 0,
        holdExpiresAt: placedNow ? null : now().plus({ minutes: HOLD_MINUTES }).toJSDate(),
        placedAt: placedNow ? new Date() : null,
        pickupDeadline: input.fulfilment === 'PICKUP' ? pickupDeadline(now()).toJSDate() : null,
        accessToken: randomToken(),
        lines: {
          create: q.lines.map((l) => ({
            itemId: l.item.id,
            name: l.item.name,
            unitPrice: l.item.price,
            weightGrams: l.item.weightGrams,
            returnable: l.item.returnable,
            quantity: l.quantity,
          })),
        },
      },
    });
    let paymentId: string | null = null;
    if (!placedNow) {
      const p = await tx.payment.create({
        data: { id: newPaymentId(), kind: input.paymentMethod === 'CASH_ON_DELIVERY' ? 'COD_PREPAYMENT' : 'ORDER', orderId: order.id, amount: due },
      });
      paymentId = p.id;
    }
    await log(tx, 'ORDER', order.id, 'Оформлено', 'CUSTOMER', { details: PAYMENT_TEXT[input.paymentMethod] });
    const full = await loadOrder(tx, { id: order.id });
    if (placedNow) await queuePlaced(tx, full, out);
    return { order: full, paymentId };
  });
  await out.flush();
  return res;
}

async function queuePlaced(tx: Tx, o: FullOrder, out: Outbox) {
  const settings = await getSettings(tx);
  out.customer(
    'MT-03',
    o.customer,
    T.mt03({
      name: o.customer.name,
      number: o.number,
      items: itemsText(o.lines),
      total: orderTotal(o),
      paymentMethod: PAYMENT_TEXT[o.paymentMethod],
      pickup: o.fulfilment === 'PICKUP' ? { address: settings.pickupAddress } : undefined,
      post: o.fulfilment === 'POST' ? { service: POST_SERVICE_NAMES[o.postService!], branch: `${o.city}, ${o.branch}` } : undefined,
      link: orderLink(o.accessToken),
    }),
  );
  out.owner(
    'MT-04',
    T.mt04Order({
      number: o.number,
      items: itemsText(o.lines),
      mode: o.fulfilment === 'PICKUP' ? 'самовивіз' : 'доставка',
      name: o.customer.name,
      phone: formatPhone(o.customer.phone),
    }),
  );
}

export async function confirmOrderPaid(tx: Tx, orderId: string, out: Outbox) {
  const o = await loadOrder(tx, { id: orderId });
  await tx.order.update({
    where: { id: o.id },
    data: {
      status: 'PLACED',
      holdExpiresAt: null,
      placedAt: new Date(),
      // 3 days count from ordering (BR-24)
      pickupDeadline: o.fulfilment === 'PICKUP' ? pickupDeadline(kyiv(o.createdAt)).toJSDate() : null,
    },
  });
  await log(tx, 'ORDER', o.id, o.paymentMethod === 'CASH_ON_DELIVERY' ? `Передоплату ${o.prepayment / 100} ₴ отримано` : 'Оплату отримано', 'CUSTOMER');
  await queuePlaced(tx, o, out);
}

// ---------- cancel (BP-06, BR-33, BR-34, BR-44, BR-53) ----------

export function isCancelable(o: Order) {
  return o.status === 'PLACED' || o.status === 'AWAITING_PAYMENT';
}

async function paidPayment(tx: Tx, orderId: string) {
  return tx.payment.findFirst({ where: { orderId, status: 'PAID' } });
}

export interface OrderCancelOptions {
  actor: Actor;
  reason?: string;
  /** FR-50: the stock count was wrong — the canceled items' stock is set to 0 instead of restored. */
  stockWasWrong?: boolean;
  /** For jobs: the condition they selected the order by, checked again under the lock. */
  onlyIf?: (o: FullOrder) => boolean;
}

export async function cancelOrder(orderId: string, cancel: Record<string, number> | 'ALL', opts: OrderCancelOptions) {
  const out = new Outbox();
  const res = await prisma.$transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const o = await loadOrder(tx, { id: orderId });
    if (opts.onlyIf && !opts.onlyIf(o)) throw conflict('changed', 'Замовлення вже змінилося.');
    if (!isCancelable(o)) {
      throw conflict('not_cancelable', o.status === 'SENT' ? 'Замовлення вже надіслано — скасувати не можна.' : 'Замовлення вже не можна скасувати.');
    }
    const unpaid = o.status === 'AWAITING_PAYMENT';
    const state = moneyState(o);
    const svc = o.postService;
    const outcome = cancelLines(unpaid ? { ...state, paymentMethod: 'CASH_ON_PICKUP' } : state, cancel, (w) => (svc ? post.rate(svc, w) : 0));

    const canceledNow: { line: FullOrder['lines'][number]; qty: number }[] = [];
    for (const l of o.lines) {
      const qty = outcome.newCanceled[l.id] - l.canceledQty;
      if (qty <= 0) continue;
      canceledNow.push({ line: l, qty });
      await tx.orderLine.update({ where: { id: l.id }, data: { canceledQty: outcome.newCanceled[l.id] } });
      if (opts.stockWasWrong) await tx.item.update({ where: { id: l.itemId }, data: { stock: 0 } });
      else await tx.item.update({ where: { id: l.itemId }, data: { stock: { increment: qty } } });
    }
    if (canceledNow.length === 0) throw badRequest('Нічого не обрано для скасування');

    await tx.order.update({
      where: { id: o.id },
      data: {
        deliveryCharge: outcome.newDeliveryCharge,
        prepayment: outcome.newPrepayment,
        ...(outcome.wholeOrder ? { status: 'CANCELED', holdExpiresAt: null, cancelReason: opts.reason ?? null } : {}),
      },
    });
    if (unpaid) {
      if (outcome.wholeOrder) {
        await tx.payment.updateMany({ where: { orderId: o.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      } else {
        // the pending payment shrinks with the order
        const after = o.lines.map((l) => ({ ...l, canceledQty: outcome.newCanceled[l.id] }));
        const due = amountDueOnline(o.paymentMethod, itemsTotal(after), outcome.newDeliveryCharge);
        await tx.payment.updateMany({ where: { orderId: o.id, status: 'PENDING' }, data: { amount: due } });
        if (o.paymentMethod === 'CASH_ON_DELIVERY') await tx.order.update({ where: { id: o.id }, data: { prepayment: due } });
      }
    }
    const what = `замовлення №${o.number}` + (outcome.wholeOrder ? '' : `: ${itemsText(canceledNow.map((c) => ({ name: c.line.name, quantity: c.qty })))}`);
    if (outcome.refund > 0) {
      const p = await paidPayment(tx, o.id);
      await createRefund(tx, {
        amount: outcome.refund,
        reason: opts.actor === 'OWNER' ? 'OWNER_CANCEL' : o.paymentMethod === 'CASH_ON_DELIVERY' && !outcome.wholeOrder ? 'COD_EXCESS' : 'CUSTOMER_CANCEL',
        description: `скасовано ${what}`,
        paymentId: p?.id,
        orderId: o.id,
      });
    }
    await log(tx, 'ORDER', o.id, outcome.wholeOrder ? 'Скасовано' : `Скасовано частково: ${itemsText(canceledNow.map((c) => ({ name: c.line.name, quantity: c.qty })))}`, opts.actor, {
      reason: opts.reason,
      details: [
        outcome.refund > 0 ? `повернення ${outcome.refund / 100} ₴` : 'без повернення коштів',
        opts.stockWasWrong ? 'залишок обнулено' : 'залишок відновлено',
      ].join('; '),
    });
    if (!unpaid || opts.actor !== 'SYSTEM') {
      out.customer('MT-05', o.customer, T.mt05({ name: o.customer.name, what, refund: outcome.refund, link: orderLink(o.accessToken) }));
    }
    return { refunded: outcome.refund, whole: outcome.wholeOrder };
  });
  await out.flush();
  return res;
}

// ---------- owner actions (BP-04, UC-11) ----------

export async function markCollected(orderId: string) {
  return prisma.$transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const o = await loadOrder(tx, { id: orderId });
    if (o.fulfilment !== 'PICKUP' || o.status !== 'PLACED') throw conflict('bad_status', 'Це замовлення не чекає на самовивіз');
    await tx.order.update({ where: { id: o.id }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    await log(tx, 'ORDER', o.id, 'Видано', 'OWNER', { details: o.paymentMethod === 'CASH_ON_PICKUP' ? `отримано готівкою ${orderTotal(o) / 100} ₴` : undefined });
  });
}

export async function markSent(orderId: string, trackingNumber: string) {
  const ttn = trackingNumber.replace(/\s/g, '');
  if (!/^[A-Za-z0-9]{6,30}$/.test(ttn)) throw badRequest('Вкажіть номер для відстеження', { field: 'trackingNumber' });
  const o = await prisma.$transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const o = await loadOrder(tx, { id: orderId });
    if (o.fulfilment !== 'POST' || o.status !== 'PLACED') throw conflict('bad_status', 'Це замовлення не чекає на відправлення');
    await tx.order.update({ where: { id: o.id }, data: { status: 'SENT', sentAt: new Date(), trackingNumber: ttn } });
    await log(tx, 'ORDER', o.id, 'Надіслано', 'OWNER', { details: `ТТН ${ttn}` });
    return o;
  });
  // The post service sends the customer the tracking number itself; the shop sends no shipping notice (BR-13).
  await post.registerParcel(o.postService!, ttn);
}

/** Parcel never collected came back (BR-47). */
export async function markParcelReturned(orderId: string) {
  return prisma.$transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const o = await loadOrder(tx, { id: orderId });
    if (o.status !== 'SENT') throw conflict('bad_status', 'Позначити як повернуту можна лише надіслану посилку');
    for (const l of o.lines) {
      const q = activeQty(l);
      if (q > 0) await tx.item.update({ where: { id: l.itemId }, data: { stock: { increment: q } } });
    }
    const refund = parcelReturnedRefund(moneyState(o));
    const p = await paidPayment(tx, o.id);
    if (refund > 0) {
      await createRefund(tx, { amount: refund, reason: 'PARCEL_RETURNED', description: `посилка не отримана, замовлення №${o.number}`, paymentId: p?.id, orderId: o.id });
    }
    if (o.paymentMethod === 'CASH_ON_DELIVERY' && p) await tx.payment.update({ where: { id: p.id }, data: { kept: true } });
    await tx.order.update({ where: { id: o.id }, data: { status: 'RETURNED' } });
    await log(tx, 'ORDER', o.id, 'Посилка повернулась', 'OWNER', {
      details: o.paymentMethod === 'CASH_ON_DELIVERY' ? `передоплату ${o.prepayment / 100} ₴ залишено` : refund > 0 ? `повернення ${refund / 100} ₴ без доставки` : undefined,
    });
  });
}

// ---------- scheduled ----------

/** Cancels each listed order that still matches `onlyIf` once it is locked. */
async function cancelDue(due: { id: string }[], reason: string, onlyIf: (o: FullOrder) => boolean) {
  for (const { id } of due) {
    try {
      await cancelOrder(id, 'ALL', { actor: 'SYSTEM', reason, onlyIf });
    } catch (e) {
      // AppError: the order changed since it was listed, so there is nothing to do.
      if (!(e instanceof AppError)) console.error('scheduled cancel failed for order', id, e);
    }
  }
  return due.length;
}

export async function expireOrderHolds() {
  const due = await prisma.order.findMany({ where: { status: 'AWAITING_PAYMENT', holdExpiresAt: { lt: new Date() } }, select: { id: true } });
  return cancelDue(due, 'Не сплачено за 20 хвилин', (o) => o.status === 'AWAITING_PAYMENT' && !!o.holdExpiresAt && o.holdExpiresAt < new Date());
}

/** Pickup orders not collected within 3 days are canceled and refunded (BR-24). */
export async function cancelUncollectedPickups() {
  const due = await prisma.order.findMany({
    where: { status: 'PLACED', fulfilment: 'PICKUP', pickupDeadline: { lt: new Date() } },
    select: { id: true },
  });
  return cancelDue(due, 'Не забрали протягом 3 днів', (o) => o.status === 'PLACED' && o.fulfilment === 'PICKUP' && !!o.pickupDeadline && o.pickupDeadline < new Date());
}

/** Orders become received when tracking shows the customer collected the parcel (FR-43). */
export async function pollTracking() {
  const sent = await prisma.order.findMany({ where: { status: 'SENT', trackingNumber: { not: null } } });
  for (const { id, trackingNumber } of sent) {
    try {
      if ((await post.status(trackingNumber!)) !== 'RECEIVED') continue;
      await prisma.$transaction(async (tx) => {
        await lockOrder(tx, id);
        const o = await loadOrder(tx, { id });
        if (o.status !== 'SENT' || o.trackingNumber !== trackingNumber) return;
        await tx.order.update({ where: { id }, data: { status: 'RECEIVED', receivedAt: new Date() } });
        await log(tx, 'ORDER', id, 'Отримано', 'SYSTEM', { details: 'за даними відстеження' });
      });
    } catch (e) {
      console.error('tracking check failed for order', id, e);
    }
  }
}

export { totalWeight };
