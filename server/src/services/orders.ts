import type { Actor, Order, RefundReason } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { AppError, badRequest, conflict } from '../lib/errors.js';
import { newPaymentId, randomToken } from '../lib/crypto.js';
import { formatPhone } from '../lib/phone.js';
import { now, pickupDeadline, kyiv } from '../lib/time.js';
import { deliveryCharge, MAX_PARCEL_GRAMS, parseRates, POST_SERVICE_NAMES } from '../domain/deliveryRates.js';
import {
  amountDueOnline,
  activeQty,
  cancelLines,
  codPrepayment,
  orderTotal,
  parcelReturnedRefund,
  totalWeight,
  type OrderMoneyState,
} from '../domain/orderMoney.js';
import { log } from './history.js';
import { changeOrder, loadOrder, type FullOrder } from './changes.js';
import { Outbox, T, orderLink } from './messages.js';
import { createRefund } from './refunds.js';
import { getSettings } from './settings.js';
import { MAX_OPEN_CASH_ORDERS } from '../domain/checkout.js';
import { contactFor, contactOf, type CustomerInput } from './customers.js';
import { reserve, restock, writeOff } from './stock.js';
import { HOLD_MINUTES } from './bookings.js';

export const moneyState = (o: FullOrder): OrderMoneyState => ({
  fulfilment: o.fulfilment,
  paymentMethod: o.paymentMethod,
  lines: o.lines,
  deliveryCharge: o.deliveryCharge,
  prepayment: o.prepayment,
});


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
    if (weight > MAX_PARCEL_GRAMS) throw badRequest('Посилка важча за 30 кг — розділіть замовлення');
    delivery = deliveryCharge(parseRates((await getSettings(db)).deliveryRates), weight);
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

/** BR-56. The lock lasts until commit, so orders placed at the same moment are counted too. */
async function limitOpenCashOrders(tx: Tx, c: { contactEmail: string | null; contactPhone: string }) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cash-on-pickup'))`;
  const open = await tx.order.count({
    where: {
      paymentMethod: 'CASH_ON_PICKUP',
      status: 'PLACED',
      OR: [{ contactPhone: c.contactPhone }, ...(c.contactEmail ? [{ contactEmail: c.contactEmail }] : [])],
    },
  });
  if (open >= MAX_OPEN_CASH_ORDERS) {
    throw conflict('too_many_cash_orders', `У вас уже ${MAX_OPEN_CASH_ORDERS} замовлення з оплатою готівкою чекають на отримання. Заберіть їх або сплатіть це замовлення онлайн.`);
  }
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
    const contact = await contactFor(tx, input.customer, { accountId: input.sessionCustomerId });
    if (input.paymentMethod === 'CASH_ON_PICKUP') await limitOpenCashOrders(tx, contact);
    // Stock goes down when ordered (BR-10)
    for (const l of q.lines) await reserve(tx, l.item, l.quantity);
    const due = amountDueOnline(input.paymentMethod, q.itemsTotal, q.deliveryCharge);
    const placedNow = due === 0;
    const order = await tx.order.create({
      data: {
        ...contact,
        status: placedNow ? 'PLACED' : 'AWAITING_PAYMENT',
        fulfilment: input.fulfilment,
        postService: input.fulfilment === 'POST' ? 'NOVA_POST' : null,
        city: input.city?.trim() || null,
        branch: input.branch?.trim() || null,
        recipientName: input.recipientName?.trim() || contact.contactName,
        recipientPhone: input.recipientPhone?.trim() || contact.contactPhone,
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
    contactOf(o),
    T.mt03({
      name: o.contactName,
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
      name: o.contactName,
      phone: formatPhone(o.contactPhone),
      // The owner sends the parcel herself, so she gets the address and who collects it (FR-18).
      ...(o.fulfilment === 'POST'
        ? {
            delivery: {
              service: POST_SERVICE_NAMES[o.postService ?? 'NOVA_POST'],
              branch: `${o.city}, ${o.branch}`,
              recipient: o.recipientName ? `${o.recipientName}, ${formatPhone(o.recipientPhone ?? '')}` : null,
            },
          }
        : {}),
    }),
  );
}

export async function confirmOrderPaid(tx: Tx, o: FullOrder, out: Outbox) {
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
  /** Recorded on the refund when the actor alone doesn't say why (an uncollected pickup). */
  refundReason?: RefundReason;
}

export async function cancelOrder(orderId: string, cancel: Record<string, number> | 'ALL', opts: OrderCancelOptions) {
  return changeOrder(orderId, async (o, tx, out) => {
    if (opts.onlyIf && !opts.onlyIf(o)) throw conflict('changed', 'Замовлення вже змінилося.');
    if (!isCancelable(o)) {
      throw conflict('not_cancelable', o.status === 'SENT' ? 'Замовлення вже надіслано — скасувати не можна.' : 'Замовлення вже не можна скасувати.');
    }
    const unpaid = o.status === 'AWAITING_PAYMENT';
    const state = moneyState(o);
    const rates = parseRates((await getSettings(tx)).deliveryRates);
    const outcome = cancelLines(unpaid ? { ...state, paymentMethod: 'CASH_ON_PICKUP' } : state, cancel, (w) => (o.fulfilment === 'POST' ? deliveryCharge(rates, w) : 0));

    // A payment that has started keeps its amount (BR-54), so an unpaid order can't shrink.
    if (unpaid && !outcome.wholeOrder) throw conflict('unpaid_partial', 'Спочатку сплатіть замовлення або скасуйте його повністю.');

    const canceledNow: { line: FullOrder['lines'][number]; qty: number }[] = [];
    for (const l of o.lines) {
      const qty = outcome.newCanceled[l.id] - l.canceledQty;
      if (qty <= 0) continue;
      canceledNow.push({ line: l, qty });
      await tx.orderLine.update({ where: { id: l.id }, data: { canceledQty: outcome.newCanceled[l.id] } });
      if (opts.stockWasWrong) await writeOff(tx, l.itemId);
      else await restock(tx, l.itemId, qty);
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
    if (unpaid) await tx.payment.updateMany({ where: { orderId: o.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    const what = `замовлення №${o.number}` + (outcome.wholeOrder ? '' : `: ${itemsText(canceledNow.map((c) => ({ name: c.line.name, quantity: c.qty })))}`);
    if (outcome.refund > 0) {
      const p = await paidPayment(tx, o.id);
      await createRefund(tx, {
        amount: outcome.refund,
        reason: opts.refundReason ?? (opts.actor === 'OWNER' ? 'OWNER_CANCEL' : o.paymentMethod === 'CASH_ON_DELIVERY' && !outcome.wholeOrder ? 'COD_EXCESS' : 'CUSTOMER_CANCEL'),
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
    // As for bookings: no email about an order nobody paid for, unless the owner cancels it (FR-59).
    if (!unpaid || opts.actor === 'OWNER') {
      out.customer('MT-05', contactOf(o), T.mt05({ name: o.contactName, what, refund: outcome.refund, link: orderLink(o.accessToken) }));
    }
    return { refunded: outcome.refund, whole: outcome.wholeOrder };
  });
}

// ---------- owner actions (BP-04, UC-11) ----------

export async function markCollected(orderId: string) {
  return changeOrder(orderId, async (o, tx) => {
    if (o.fulfilment !== 'PICKUP' || o.status !== 'PLACED') throw conflict('bad_status', 'Це замовлення не чекає на самовивіз');
    await tx.order.update({ where: { id: o.id }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    await log(tx, 'ORDER', o.id, 'Видано', 'OWNER', { details: o.paymentMethod === 'CASH_ON_PICKUP' ? `отримано готівкою ${orderTotal(o) / 100} ₴` : undefined });
  });
}

export async function markSent(orderId: string, trackingNumber: string) {
  const ttn = trackingNumber.replace(/\s/g, '');
  if (!/^[A-Za-z0-9]{6,30}$/.test(ttn)) throw badRequest('Вкажіть номер для відстеження', { field: 'trackingNumber' });
  await changeOrder(orderId, async (o, tx) => {
    if (o.fulfilment !== 'POST' || o.status !== 'PLACED') throw conflict('bad_status', 'Це замовлення не чекає на відправлення');
    await tx.order.update({ where: { id: o.id }, data: { status: 'SENT', sentAt: new Date(), trackingNumber: ttn } });
    await log(tx, 'ORDER', o.id, 'Надіслано', 'OWNER', { details: `ТТН ${ttn}` });
  });
  // The post service sends the customer the tracking number itself; the shop sends no shipping notice (BR-13).
}

/** The customer collected the parcel, which only the owner can know now that nothing follows the parcel for her (FR-43). */
export async function markReceived(orderId: string) {
  return changeOrder(orderId, async (o, tx) => {
    if (o.fulfilment !== 'POST' || o.status !== 'SENT') throw conflict('bad_status', 'Позначити отриманою можна лише надіслану посилку');
    await tx.order.update({ where: { id: o.id }, data: { status: 'RECEIVED', receivedAt: new Date() } });
    await log(tx, 'ORDER', o.id, 'Отримано', 'OWNER');
  });
}

/** Parcel never collected came back (BR-47). */
export async function markParcelReturned(orderId: string) {
  return changeOrder(orderId, async (o, tx) => {
    if (o.status !== 'SENT') throw conflict('bad_status', 'Позначити як повернуту можна лише надіслану посилку');
    for (const l of o.lines) {
      const q = activeQty(l);
      if (q > 0) await restock(tx, l.itemId, q);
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
async function cancelDue(due: { id: string }[], reason: string, onlyIf: (o: FullOrder) => boolean, refundReason?: RefundReason) {
  for (const { id } of due) {
    try {
      await cancelOrder(id, 'ALL', { actor: 'SYSTEM', reason, onlyIf, refundReason });
    } catch (e) {
      // AppError: the order changed since it was listed, so there is nothing to do.
      if (!(e instanceof AppError)) console.error('scheduled cancel failed for order', id, e);
    }
  }
  return due.length;
}

/** Pickup orders not collected within 3 days are canceled and refunded (BR-24). */
export async function cancelUncollectedPickups() {
  const due = await prisma.order.findMany({
    where: { status: 'PLACED', fulfilment: 'PICKUP', pickupDeadline: { lt: new Date() } },
    select: { id: true },
  });
  const isUncollected = (o: FullOrder) => o.status === 'PLACED' && o.fulfilment === 'PICKUP' && !!o.pickupDeadline && o.pickupDeadline < new Date();
  return cancelDue(due, 'Не забрали протягом 3 днів', isUncollected, 'PICKUP_EXPIRED');
}

export { totalWeight };

/** As replaceBookingLink: a new guest link for the order, the old one stops working. */
export async function replaceOrderLink(orderId: string) {
  return changeOrder(orderId, async (o, tx) => {
    const { accessToken } = await tx.order.update({ where: { id: o.id }, data: { accessToken: randomToken(), linkReplacedAt: new Date() } });
    await log(tx, 'ORDER', o.id, 'Посилання для клієнта замінено', 'OWNER');
    return orderLink(accessToken);
  });
}
