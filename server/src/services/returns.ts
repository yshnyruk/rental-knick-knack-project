import type { CashRefundMethod, PostService, ReturnMethod, ReturnReason } from '@prisma/client';
import { prisma, type Db, type Tx } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { decrypt, encrypt, isValidCard } from '../lib/crypto.js';
import { kyiv, now, returnDeadline } from '../lib/time.js';
import { returnRefund } from '../domain/orderMoney.js';
import { contactOf } from './customers.js';
import { log } from './history.js';
import { deletePhoto, listReturnPhotos } from '../integrations/storage/local.js';
import { changeOrder, loadOrder, type Change, type FullOrder } from './changes.js';
import { T } from './messages.js';
import { createRefund } from './refunds.js';
import { getSettings } from './settings.js';
import { restock } from './stock.js';

/** BP-07, BR-27, BR-37, BR-46. */

const OPEN = ['REQUESTED', 'APPROVED', 'ITEMS_RECEIVED'] as const;

export function returnWindowEnd(o: { receivedAt: Date | null }) {
  return o.receivedAt ? returnDeadline(kyiv(o.receivedAt)) : null;
}

/** Quantity of each line still returnable: received, returnable, not already in a non-rejected request. */
export async function returnableQuantities(o: FullOrder, db: Db = prisma) {
  const used = await db.returnLine.findMany({
    where: { orderLine: { orderId: o.id }, returnRequest: { status: { not: 'REJECTED' } } },
  });
  const usedBy = new Map<string, number>();
  for (const u of used) usedBy.set(u.orderLineId, (usedBy.get(u.orderLineId) ?? 0) + u.quantity);
  return Object.fromEntries(
    o.lines.map((l) => [l.id, l.returnable ? Math.max(0, l.quantity - l.canceledQty - (usedBy.get(l.id) ?? 0)) : 0]),
  ) as Record<string, number>;
}

export async function returnEligibility(o: FullOrder, db: Db = prisma) {
  if (!['COLLECTED', 'RECEIVED'].includes(o.status) || !o.receivedAt) return { ok: false, why: 'not_received' as const };
  const end = returnWindowEnd(o)!;
  if (now() > end) return { ok: false, why: 'expired' as const, until: end.toISODate() };
  const open = await db.returnRequest.findFirst({ where: { orderId: o.id, status: { in: [...OPEN] } } });
  if (open) return { ok: false, why: 'open_request' as const, until: end.toISODate() };
  const q = await returnableQuantities(o, db);
  if (!Object.values(q).some((n) => n > 0)) return { ok: false, why: 'nothing_returnable' as const, until: end.toISODate() };
  return { ok: true as const, until: end.toISODate(), quantities: q };
}

export interface ReturnInput {
  lines: { orderLineId: string; quantity: number }[];
  reason: ReturnReason;
  comment?: string;
  photoPaths?: string[];
  returnMethod: ReturnMethod;
  postService?: PostService | null;
  cashRefundMethod?: CashRefundMethod | null;
  cardNumber?: string | null;
}

export async function requestReturn(orderToken: string, input: ReturnInput) {
  const { id: orderId } = await loadOrder(prisma, { accessToken: orderToken });
  // Eligibility depends on the requests that already exist, so it is checked under the order lock (BR-27).
  return changeOrder(orderId, async (o, tx) => {
    const el = await returnEligibility(o, tx);
    if (!el.ok) {
      const msg = {
        not_received: 'Повернення можливе після отримання замовлення.',
        expired: '14 днів з отримання минули — повернення недоступне.',
        open_request: 'Запит на повернення вже подано — дочекайтеся рішення.',
        nothing_returnable: 'У замовленні немає товарів, які можна повернути.',
      }[el.why];
      throw conflict(el.why, msg);
    }
    const lines = input.lines.filter((l) => l.quantity > 0);
    if (!lines.length) throw badRequest('Оберіть, що повертаєте');
    for (const l of lines) {
      const max = el.quantities?.[l.orderLineId];
      if (max === undefined || !Number.isInteger(l.quantity) || l.quantity > max) throw badRequest('Невірна кількість для повернення');
    }
    if ((input.photoPaths?.length ?? 0) > 6) throw badRequest('До 6 фото');
    if (input.returnMethod === 'POST' && !input.postService) throw badRequest('Оберіть службу доставки', { field: 'postService' });

    // Cash-paid orders (incl. cash on delivery): the owner returns the money in cash or by card transfer (BR-46).
    const paidOnline = o.paymentMethod === 'ONLINE';
    let cashRefundMethod: CashRefundMethod | null = null;
    let cardNumberEnc: string | null = null;
    let cardLast4: string | null = null;
    if (!paidOnline) {
      cashRefundMethod = input.cashRefundMethod ?? null;
      if (!cashRefundMethod) throw badRequest('Оберіть, як повернути кошти', { field: 'cashRefundMethod' });
      if (cashRefundMethod === 'CASH' && input.returnMethod !== 'IN_PERSON') throw badRequest('Готівкою — лише якщо принесете товари особисто');
      if (cashRefundMethod === 'CARD_TRANSFER') {
        const digits = (input.cardNumber ?? '').replace(/\D/g, '');
        if (!isValidCard(digits)) throw badRequest('Перевірте номер картки', { field: 'cardNumber' });
        cardNumberEnc = encrypt(digits);
        cardLast4 = digits.slice(-4);
      }
    }

    const rr = await tx.returnRequest.create({
      data: {
        orderId,
        reason: input.reason,
        comment: input.comment?.trim() || null,
        photoPaths: input.photoPaths ?? [],
        returnMethod: input.returnMethod,
        postService: input.returnMethod === 'POST' ? input.postService : null,
        cashRefundMethod,
        cardNumberEnc,
        cardLast4,
        lines: { create: lines.map((l) => ({ orderLineId: l.orderLineId, quantity: l.quantity })) },
      },
    });
    await log(tx, 'RETURN', rr.id, 'Подано', 'CUSTOMER');
    await log(tx, 'ORDER', orderId, 'Запит на повернення', 'CUSTOMER');
    return rr;
  });
}

const loadReturn = (tx: Tx, id: string) =>
  tx.returnRequest.findUniqueOrThrow({
    where: { id },
    include: { order: { include: { lines: true } }, lines: { include: { orderLine: true } } },
  });

/** Changes a return request under its order's lock. */
async function changeReturn<T>(id: string, run: Change<Awaited<ReturnType<typeof loadReturn>>, T>) {
  const found = await prisma.returnRequest.findUnique({ where: { id }, select: { orderId: true } });
  if (!found) throw notFound();
  return changeOrder(found.orderId, async (_, tx, out) => run(await loadReturn(tx, id), tx, out));
}

export async function decideReturn(id: string, approve: boolean, reason?: string) {
  await changeReturn(id, async (rr, tx, out) => {
    if (rr.status !== 'REQUESTED') throw conflict('bad_status', 'Запит уже розглянуто');
    if (!approve && !reason?.trim()) throw badRequest('Вкажіть причину відмови', { field: 'reason' });
    const settings = await getSettings(tx);
    await tx.returnRequest.update({
      where: { id },
      data: approve
        ? { status: 'APPROVED', decidedAt: new Date() }
        : { status: 'REJECTED', decidedAt: new Date(), rejectionReason: reason!.trim(), cardNumberEnc: null },
    });
    await log(tx, 'RETURN', id, approve ? 'Схвалено' : 'Відхилено', 'OWNER', { reason: approve ? undefined : reason });
    out.customer(
      'MT-06',
      contactOf(rr.order),
      T.mt06({ name: rr.order.contactName, number: rr.order.number, approved: approve, address: settings.pickupAddress, reason: reason?.trim() }),
    );
  });
}

/** Items arrived: online-paid orders are refunded automatically; cash-paid orders wait for the owner. */
export async function markItemsReceived(id: string) {
  await changeReturn(id, async (rr, tx) => {
    if (rr.status !== 'APPROVED') throw conflict('bad_status', 'Спочатку схваліть запит');
    const amount = returnRefund(rr.lines.map((l) => ({ unitPrice: l.orderLine.unitPrice, quantity: l.quantity })));
    await tx.returnRequest.update({ where: { id }, data: { status: 'ITEMS_RECEIVED', itemsReceivedAt: new Date() } });
    // returned items go back on sale
    for (const l of rr.lines) await restock(tx, l.orderLine.itemId, l.quantity);
    if (rr.order.paymentMethod === 'ONLINE') {
      const p = await tx.payment.findFirst({ where: { orderId: rr.orderId, kind: 'ORDER', status: 'PAID' } });
      await createRefund(tx, {
        amount,
        reason: 'RETURN_REQUEST',
        description: `повернення товарів, замовлення №${rr.order.number}`,
        paymentId: p?.id,
        orderId: rr.orderId,
        returnRequestId: id,
      });
    }
    await log(tx, 'RETURN', id, 'Товари отримано', 'OWNER');
  });
}

/** Cash-paid orders: the owner returned the money personally (FR-57). The stored card number is erased. */
export async function markCashReturned(id: string, how: CashRefundMethod) {
  await changeReturn(id, async (rr, tx) => {
    if (rr.status !== 'ITEMS_RECEIVED') throw conflict('bad_status', 'Спочатку позначте, що товари отримано');
    if (rr.order.paymentMethod === 'ONLINE') throw conflict('online', 'Онлайн-оплата повертається автоматично');
    await tx.returnRequest.update({
      where: { id },
      data: { status: 'REFUNDED', refundedAt: new Date(), returnedHow: how, cardNumberEnc: null },
    });
    await log(tx, 'RETURN', id, 'Кошти повернено особисто', 'OWNER', { details: how === 'CASH' ? 'готівкою' : 'переказом на картку' });
  });
}

const DAY_MS = 864e5;
/** BR-57: how long a photo waits to be sent with a request, and how long it stays after the request ends. */
const UNSENT_PHOTO_DAYS = 1;
const FINISHED_PHOTO_DAYS = 30;

/** The scheduled job (BR-57). Customers' own pictures aren't kept longer than they are needed. */
export async function purgeReturnPhotos() {
  const ago = (days: number) => new Date(Date.now() - days * DAY_MS);
  const finished = await prisma.returnRequest.findMany({
    where: {
      OR: [
        { status: 'REJECTED', decidedAt: { lt: ago(FINISHED_PHOTO_DAYS) } },
        { status: 'REFUNDED', refundedAt: { lt: ago(FINISHED_PHOTO_DAYS) } },
      ],
      NOT: { photoPaths: { isEmpty: true } },
    },
    select: { id: true },
  });
  // A finished request only forgets its photos here; the files then go with the unsent ones below.
  for (const { id } of finished) {
    await changeReturn(id, async (rr, tx) => {
      if (!rr.photoPaths.length) return;
      await tx.returnRequest.update({ where: { id }, data: { photoPaths: [] } });
      await log(tx, 'RETURN', id, 'Фото видалено', 'SYSTEM', { details: `минуло ${FINISHED_PHOTO_DAYS} днів` });
    });
  }

  const old = (await listReturnPhotos()).filter((f) => f.uploadedAt < ago(UNSENT_PHOTO_DAYS));
  if (!old.length) return;
  const kept = new Set((await prisma.returnRequest.findMany({ select: { photoPaths: true } })).flatMap((r) => r.photoPaths));
  for (const f of old) if (!kept.has(f.path)) await deletePhoto(f.path);
}

export function revealCard(enc: string | null) {
  if (!enc) return null;
  return decrypt(enc).replace(/(\d{4})(?=\d)/g, '$1 ');
}

export { returnRefund };
