/**
 * End-to-end flows through the HTTP API against the nazva_test database.
 * Run: npm run test:int -w server   (Postgres from docker compose must be up)
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DateTime } from 'luxon';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { seed } from '../prisma/seed.js';
import { expireBookingHolds, markNoShows } from '../src/services/bookings.js';
import { cancelUncollectedPickups, pollTracking } from '../src/services/orders.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { ZONE } from '../src/lib/time.js';
import { encodeCallback } from '../src/integrations/payments/mockLiqpay.js';

let app: FastifyInstance;
const day = (plus: number) => DateTime.now().setZone(ZONE).plus({ days: plus }).toISODate()!;

async function call<T = any>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, cookie?: string) {
  const res = await app.inject({ method, url: `/api${url}`, payload: body as object, headers: cookie ? { cookie } : {} });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

async function ownerCookie() {
  const code = await call('POST', '/auth/code', { phone: config.ownerPhone, as: 'owner' });
  const v = await call('POST', '/auth/verify', { phone: config.ownerPhone, code: code.body.devCode, as: 'owner' });
  expect(v.status).toBe(200);
  return String(v.headers['set-cookie']).split(';')[0];
}

const messages = (template: string) => prisma.message.findMany({ where: { template }, orderBy: { createdAt: 'asc' } });
const pay = (paymentId: string, outcome: 'success' | 'failure' = 'success') => call('POST', '/dev/liqpay/pay', { paymentId, method: 'card', outcome });

async function costumeIds() {
  return (await prisma.costume.findMany({ where: { status: 'SHOWN' }, orderBy: { createdAt: 'asc' } })).map((c) => c.id);
}

async function book(date: string, ids: string[], phone = '0671234567') {
  const r = await call('POST', '/bookings', { date, costumeIds: ids, customer: { name: 'Олена', phone, email: 'o@example.com' } });
  expect(r.status).toBe(200);
  return r.body as { token: string; paymentId: string };
}

beforeAll(async () => {
  app = await buildApp();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  config.mockRefundFail = false;
  await seed(prisma);
});

describe('costume booking', () => {
  it('books, blocks double booking, confirms on payment, swaps and cancels with refund', async () => {
    const [a, b, c] = await costumeIds();
    const date = day(3);
    const { token, paymentId } = await book(date, [a, b]);

    // the hold blocks the costume for others (BR-01, BR-28)
    const dup = await call('POST', '/bookings', { date, costumeIds: [a], customer: { name: 'Інша', phone: '0501112233' } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('costume_taken');

    expect((await messages('MT-01')).length).toBe(0); // only after payment
    expect((await pay(paymentId)).body.status).toBe('PAID');
    let v = (await call('GET', `/bookings/${token}`)).body;
    expect(v.status).toBe('BOOKED');
    expect(v.feePaidBy).toBe('ONLINE');
    expect((await messages('MT-01')).length).toBe(2); // Viber + email copy
    expect((await messages('MT-04')).filter((m) => m.channel === 'VIBER')[0].recipient).toBe(config.ownerPhone);

    // swap the second costume for a free one
    const sw = await call('POST', `/bookings/${token}/swap`, { lineId: v.lines[1].id, costumeId: c });
    expect(sw.status).toBe(200);
    expect(sw.body.lines.map((l: any) => l.costume.id)).toEqual([a, c]);
    expect((await call('GET', `/costumes?date=${date}`)).body.costumes.find((x: any) => x.id === b).free).toBe(true);

    // cancel one costume before the day starts → its fee is refunded (BR-20)
    const cancel = await call('POST', `/bookings/${token}/cancel`, { lineIds: [v.lines[0].id] });
    expect(cancel.body).toEqual({ refunded: 15000, whole: false });
    await processDueRefunds();
    const refund = await prisma.refund.findFirstOrThrow();
    expect(refund.status).toBe('DONE');
    expect((await messages('MT-05'))[0].body).toContain('Повернемо 150 грн');
    v = (await call('GET', `/bookings/${token}`)).body;
    expect(v.activeCount).toBe(1);
  });

  it('cancels an unpaid booking after 20 minutes and refunds a late payment (BR-28, BR-29)', async () => {
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(2), [a]);
    await prisma.booking.update({ where: { accessToken: token }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await expireBookingHolds();
    expect((await call('GET', `/bookings/${token}`)).body.status).toBe('CANCELED');

    await pay(paymentId);
    await processDueRefunds();
    const r = await prisma.refund.findFirstOrThrow();
    expect(r.reason).toBe('LATE_PAYMENT');
    expect(r.status).toBe('DONE');
    expect((await messages('MT-07')).length).toBeGreaterThan(0);
  });

  it('flags a refund after four failed attempts and tells the owner (BR-30)', async () => {
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(4), [a]);
    await pay(paymentId);
    config.mockRefundFail = true;
    await call('POST', `/bookings/${token}/cancel`, { lineIds: 'ALL' });
    for (let i = 0; i < 4; i++) {
      await prisma.refund.updateMany({ data: { nextAttemptAt: new Date(0) } });
      await processDueRefunds();
    }
    const r = await prisma.refund.findFirstOrThrow();
    expect(r.status).toBe('FLAGGED');
    expect(r.attempts).toBe(4);
    expect((await messages('MT-08'))[0].body).toContain('після 4 спроб');
  });

  it('marks unpicked bookings as no-shows and frees the costume (BR-17)', async () => {
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(0), [a]);
    await pay(paymentId);
    const yesterday = day(-1);
    await prisma.booking.update({ where: { accessToken: token }, data: { date: yesterday } });
    await prisma.costumeDayLock.updateMany({ data: { date: yesterday } });
    await markNoShows();
    expect((await call('GET', `/bookings/${token}`)).body.status).toBe('NO_SHOW');
    expect(await prisma.costumeDayLock.count()).toBe(0);
  });

  it('owner enters a phone booking marked as paid; MT-01 goes out (BR-52)', async () => {
    const cookie = await ownerCookie();
    const [a] = await costumeIds();
    const r = await call('POST', '/admin/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Наталія', phone: '0503127705' }, markPaid: true }, cookie);
    expect(r.body.status).toBe('BOOKED');
    expect((await messages('MT-01')).length).toBe(1);
    expect((await messages('MT-04')).length).toBe(0);
    const b = await call('GET', `/admin/bookings/${r.body.id}`, undefined, cookie);
    expect(b.body.history[0].action).toBe('Створено');
  });
});

describe('knick-knack orders', () => {
  const itemId = async (name: string) => (await prisma.item.findFirstOrThrow({ where: { name } })).id;

  it('cash on delivery: prepayment, partial cancel, send, receive, return with card refund', async () => {
    const candles = await itemId('Свічки «Хвоя»');
    const cup = await itemId('Чашка «Сніжинка»');
    const lines = [{ itemId: candles, quantity: 2 }, { itemId: cup, quantity: 2 }];

    const q = await call('POST', '/orders/quote', { lines, fulfilment: 'POST', postService: 'NOVA_POST' });
    expect(q.body).toMatchObject({ itemsTotal: 154000, deliveryCharge: 9500, total: 163500, codPrepayment: 19000 });

    const o = await call('POST', '/orders', {
      lines,
      fulfilment: 'POST',
      postService: 'NOVA_POST',
      paymentMethod: 'CASH_ON_DELIVERY',
      city: 'Львів',
      branch: 'Відділення №12',
      customer: { name: 'Олена Коваль', phone: '+380671234567' },
    });
    expect(o.status).toBe(200);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: candles } })).stock).toBe(3); // 5 − 2 (BR-10)
    await pay(o.body.paymentId);
    let v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('PLACED');
    expect((await messages('MT-03'))[0].body).toContain('накладений платіж');

    // cancel the cups: delivery recalculated, prepayment kept (owner's decision)
    const cupLine = v.lines.find((l: any) => l.itemId === cup).id;
    const c = await call('POST', `/orders/${o.body.token}/cancel`, { lines: { [cupLine]: 2 } });
    expect(c.body).toEqual({ refunded: 0, whole: false });
    v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.deliveryCharge).toBe(7000);
    expect(v.prepayment).toBe(19000);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: cup } })).stock).toBe(2);

    // owner sends; tracking marks it received
    const cookie = await ownerCookie();
    const orderId = (await prisma.order.findFirstOrThrow()).id;
    expect((await call('POST', `/admin/orders/${orderId}/sent`, { trackingNumber: '20450000123456' }, cookie)).status).toBe(200);
    expect((await call('POST', `/orders/${o.body.token}/cancel`, { lines: 'ALL' })).status).toBe(409); // sent → no cancel
    await prisma.mockParcel.update({ where: { trackingNumber: '20450000123456' }, data: { state: 'RECEIVED' } });
    await pollTracking();
    v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('RECEIVED');
    expect(v.canReturn).toBe(true);

    // return by post, refund by card transfer (cash-paid order)
    const bad = await call('POST', `/orders/${o.body.token}/returns`, {
      lines: [{ orderLineId: cupLine, quantity: 1 }],
      reason: 'DID_NOT_FIT',
      returnMethod: 'POST',
      postService: 'NOVA_POST',
      cashRefundMethod: 'CARD_TRANSFER',
      cardNumber: '4111111111111111',
    });
    expect(bad.status).toBe(400); // canceled line has nothing to return
    const candleLine = v.lines.find((l: any) => l.itemId === candles).id;
    const rr = await call('POST', `/orders/${o.body.token}/returns`, {
      lines: [{ orderLineId: candleLine, quantity: 2 }],
      reason: 'DID_NOT_FIT',
      comment: 'Колір не пасує',
      returnMethod: 'POST',
      postService: 'NOVA_POST',
      cashRefundMethod: 'CARD_TRANSFER',
      cardNumber: '4111 1111 1111 1111',
    });
    expect(rr.status).toBe(200);
    const stored = await prisma.returnRequest.findUniqueOrThrow({ where: { id: rr.body.id } });
    expect(stored.cardNumberEnc).not.toContain('4111');
    expect(stored.cardLast4).toBe('1111');

    const detail = await call('GET', `/admin/returns/${rr.body.id}`, undefined, cookie);
    expect(detail.body.cardNumber).toBe('4111 1111 1111 1111');
    expect(detail.body.amount).toBe(84000);
    await call('POST', `/admin/returns/${rr.body.id}/approve`, {}, cookie);
    expect((await messages('MT-06'))[0].body).toContain('схвалено');
    await call('POST', `/admin/returns/${rr.body.id}/received`, {}, cookie);
    await call('POST', `/admin/returns/${rr.body.id}/cash-returned`, { how: 'CARD_TRANSFER' }, cookie);
    const done = await prisma.returnRequest.findUniqueOrThrow({ where: { id: rr.body.id } });
    expect(done.status).toBe('REFUNDED');
    expect(done.cardNumberEnc).toBeNull(); // erased once the money is returned
  });

  it('online pickup order not collected in 3 days is canceled and refunded (BR-24)', async () => {
    const angel = await itemId('Керамічний ангел');
    const o = await call('POST', '/orders', {
      lines: [{ itemId: angel, quantity: 2 }],
      fulfilment: 'PICKUP',
      paymentMethod: 'ONLINE',
      customer: { name: 'Олег', phone: '0631112233' },
    });
    await pay(o.body.paymentId);
    await prisma.order.updateMany({ data: { pickupDeadline: new Date(Date.now() - 1000) } });
    await cancelUncollectedPickups();
    await processDueRefunds();
    const v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('CANCELED');
    expect(v.refunds[0]).toMatchObject({ amount: 56000, status: 'DONE' });
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(4);
  });

  it('does not oversell (BR-10)', async () => {
    const cup = await itemId('Чашка «Сніжинка»'); // stock 2
    const r = await call('POST', '/orders', { lines: [{ itemId: cup, quantity: 3 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'А', phone: '0631112233' } });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('sold_out');
  });

  it('owner cancels for a wrong stock count: refund and stock set to 0 (FR-50)', async () => {
    const cookie = await ownerCookie();
    const angel = await itemId('Керамічний ангел');
    const o = await call('POST', '/orders', { lines: [{ itemId: angel, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олег', phone: '0631112233' } });
    await pay(o.body.paymentId);
    const id = (await prisma.order.findFirstOrThrow()).id;
    const r = await call('POST', `/admin/orders/${id}/cancel`, { reason: 'Товару немає в наявності' }, cookie);
    expect(r.body.refunded).toBe(28000);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(0);
  });
});

describe('access', () => {
  it('admin API needs the owner session', async () => {
    expect((await call('GET', '/admin/today')).status).toBe(401);
    const code = await call('POST', '/auth/code', { phone: '0671234567', as: 'customer' });
    const v = await call('POST', '/auth/verify', { phone: '0671234567', code: code.body.devCode, as: 'customer' });
    const customer = String(v.headers['set-cookie']).split(';')[0];
    expect((await call('GET', '/admin/today', undefined, customer)).status).toBe(403);
    expect((await call('GET', '/admin/today', undefined, await ownerCookie())).status).toBe(200);
  });

  it('a non-owner phone cannot request an owner code', async () => {
    expect((await call('POST', '/auth/code', { phone: '0671234567', as: 'owner' })).status).toBe(403);
  });
});

describe('payment provider wire format', () => {
  const callback = (payload: Record<string, unknown>) => {
    const { data, signature } = encodeCallback(payload);
    // Exactly how LiqPay posts: an HTML form, not JSON
    return app.inject({
      method: 'POST',
      url: '/api/payments/callback',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ data, signature }).toString(),
    });
  };

  it('accepts a form-encoded callback, ignores intermediate statuses, and refuses checkout once paid', async () => {
    const [a] = await costumeIds();
    const { paymentId, token } = await book(day(5), [a]);
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });

    const start = await call('POST', `/payments/${paymentId}/checkout`, { method: 'apay' });
    expect(start.body).toEqual({ mode: 'mock' });

    const base = { order_id: paymentId, amount: p.amount / 100, currency: 'UAH', paytype: 'apay', payment_id: 'lp-1' };
    expect((await callback({ ...base, status: '3ds_verify' })).statusCode).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PENDING');

    expect((await callback({ ...base, status: 'success' })).statusCode).toBe(200);
    const paid = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(paid).toMatchObject({ status: 'PAID', method: 'APPLE_PAY', providerRef: 'lp-1' });
    expect((await call('GET', `/bookings/${token}`)).body.status).not.toBe('AWAITING_PAYMENT');

    const info = await call('GET', `/payments/${paymentId}?sync=1`);
    expect(info.body).toMatchObject({ status: 'PAID', late: false });
    expect((await call('POST', `/payments/${paymentId}/checkout`, { method: 'card' })).status).toBe(409);
  });

  it('rejects a forged callback', async () => {
    const [a] = await costumeIds();
    const { paymentId } = await book(day(6), [a]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/callback',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ data: Buffer.from(JSON.stringify({ order_id: paymentId, status: 'success' })).toString('base64'), signature: 'forged' }).toString(),
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PENDING');
  });
});
