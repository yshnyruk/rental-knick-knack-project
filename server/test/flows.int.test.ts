/**
 * End-to-end flows through the HTTP API against the nazva_test database.
 * Run: npm run test:int -w server   (Postgres from docker compose must be up)
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DateTime } from 'luxon';
import type { Prisma } from '@prisma/client';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { seed } from '../prisma/seed.js';
import { markNoShows } from '../src/services/bookings.js';
import { cancelUncollectedPickups } from '../src/services/orders.js';
import { expireHolds, handlePaymentCallback, withdrawDeadInvoices } from '../src/services/payments.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { ZONE } from '../src/lib/time.js';
import { changeBooking } from '../src/services/changes.js';
import { purgeSignIns } from '../src/services/sessions.js';
import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { deletePhoto, listReturnPhotos, savePhoto } from '../src/integrations/storage/local.js';
import { purgeReturnPhotos } from '../src/services/returns.js';
import { contactOf } from '../src/services/customers.js';
import { payments } from '../src/integrations/payments/index.js';
import { bank, encodeCallback } from '../src/integrations/payments/mockPlata.js';

let app: FastifyInstance;
const day = (plus: number) => DateTime.now().setZone(ZONE).plus({ days: plus }).toISODate()!;

let clients = 0;
/** Each request comes from its own address unless `from` says otherwise, so per-address limits stay out of the way. */
async function call<T = any>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, cookie?: string, from = `10.0.${++clients >> 8}.${clients & 255}`) {
  const res = await app.inject({ method, url: `/api${url}`, payload: body as object, headers: { 'x-forwarded-for': from, ...(cookie ? { cookie } : {}) } });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

async function ownerCookie() {
  const code = await call('POST', '/auth/code', { email: config.ownerEmail, as: 'owner' });
  const v = await call('POST', '/auth/verify', { email: config.ownerEmail, code: code.body.devCode, as: 'owner' });
  expect(v.status).toBe(200);
  return String(v.headers['set-cookie']).split(';')[0];
}

const messages = (template: string) => prisma.message.findMany({ where: { template }, orderBy: { createdAt: 'asc' } });
const pay = (paymentId: string, outcome: 'success' | 'failure' = 'success') => call('POST', '/dev/bank/pay', { paymentId, scenario: outcome === 'success' ? 'pay' : 'decline' });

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
  bank.reset();
  await seed(prisma);
});

describe('costume booking', () => {
  it('books, blocks double booking, confirms on payment, swaps and cancels with refund', async () => {
    const [a, b, c] = await costumeIds();
    const date = day(3);
    const { token, paymentId } = await book(date, [a, b]);

    // the hold blocks the costume for others (BR-01, BR-28)
    const dup = await call('POST', '/bookings', { date, costumeIds: [a], customer: { name: 'Інша', phone: '0501112233', email: 'i@example.com' } });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('costume_taken');

    expect((await messages('MT-01')).length).toBe(0); // only after payment
    expect((await pay(paymentId)).body.status).toBe('PAID');
    let v = (await call('GET', `/bookings/${token}`)).body;
    expect(v.status).toBe('BOOKED');
    expect(v.feePaidBy).toBe('ONLINE');
    // Email only (FR-21, FR-18): one MT-01 to the customer, one MT-04 to the owner
    expect((await messages('MT-01')).map((m) => [m.channel, m.recipient])).toEqual([['EMAIL', 'o@example.com']]);
    expect((await messages('MT-04')).map((m) => [m.channel, m.recipient])).toEqual([['EMAIL', config.ownerEmail]]);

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
    await expireHolds();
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
    bank.setRefundMode('declined');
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
    const [a, b2] = await costumeIds();
    const r = await call('POST', '/admin/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Наталія', phone: '0503127705', email: 'n@example.com' }, markPaid: true }, cookie);
    expect(r.body.status).toBe('BOOKED');
    expect((await messages('MT-01')).map((m) => m.recipient)).toEqual(['n@example.com']);
    // Without an email the owner may still enter it; there is just nobody to message
    const noEmail = await call('POST', '/admin/bookings', { date: day(6), costumeIds: [b2], customer: { name: 'Ігор', phone: '0503127706' }, markPaid: true }, cookie);
    expect(noEmail.body.status).toBe('BOOKED');
    expect((await messages('MT-01')).length).toBe(1);
    expect((await messages('MT-04')).length).toBe(0);
    const b = await call('GET', `/admin/bookings/${r.body.id}`, undefined, cookie);
    expect(b.body.history[0].action).toBe('Створено');
  });
});

describe('contact details belong to each booking (BR-31)', () => {
  it('an owner-entered booking without an email messages nobody, even if the phone booked online before', async () => {
    const [a, b] = await costumeIds();
    await book(day(5), [a]); // website guest: phone 0671234567, email o@example.com
    const cookie = await ownerCookie();
    const r = await call('POST', '/admin/bookings', { date: day(6), costumeIds: [b], customer: { name: 'Олена', phone: '0671234567' }, markPaid: true }, cookie);
    expect(r.body.status).toBe('BOOKED');
    expect(await messages('MT-01')).toEqual([]);
  });

  const activity = async (cookie: string) => (await call('GET', '/me/activity', undefined, cookie)).body;
  const bookedDays = async (cookie: string) => (await activity(cookie)).bookings.map((x: any) => x.date);

  it('a later booking does not change the details of an earlier one', async () => {
    const [a, b] = await costumeIds();
    const first = await book(day(5), [a]);
    await call('POST', '/bookings', { date: day(6), costumeIds: [b], customer: { name: 'Інше імʼя', phone: '0671234567', email: 'o@example.com' } });
    expect((await prisma.booking.findUniqueOrThrow({ where: { accessToken: first.token } })).contactName).toBe('Олена');
  });

  it('an account shows everything made with its email, before and after it exists', async () => {
    const [a, b, c] = await costumeIds();
    await pay((await book(day(5), [a])).paymentId); // before the first sign-in
    const cookie = await customerCookie('O@example.com');
    expect((await call('GET', '/me', undefined, cookie)).body.customer).toEqual({ name: 'Олена', phone: '+380671234567', email: 'o@example.com' });

    await pay((await book(day(6), [b])).paymentId); // later, while signed out
    const owner = await ownerCookie();
    await call('POST', '/admin/bookings', { date: day(7), costumeIds: [c], customer: { name: 'Олена', phone: '0671234567', email: 'o@example.com' }, markPaid: true }, owner);
    expect(await bookedDays(cookie)).toEqual([day(7), day(6), day(5)]);
  });

  it('a phone claims nothing, and a signed-in customer books with their own email', async () => {
    const [a, b] = await costumeIds();
    await pay((await book(day(5), [a])).paymentId); // phone 0671234567, email o@example.com
    const stranger = await customerCookie('stranger@example.com');
    const r = await call('POST', '/bookings', { date: day(6), costumeIds: [b], customer: { name: 'Чужий', phone: '0671234567', email: 'o@example.com' } }, stranger);
    await pay(r.body.paymentId);
    expect(await bookedDays(stranger)).toEqual([day(6)]);
    expect(await bookedDays(await customerCookie('o@example.com'))).toEqual([day(5)]);
  });

  it('editing the profile changes only what new forms start with', async () => {
    const [a] = await costumeIds();
    const { token } = await book(day(5), [a]);
    const cookie = await customerCookie('o@example.com');
    const put = await call('PUT', '/me', { name: 'Олена К.', phone: '0509998877' }, cookie);
    expect(put.body).toEqual({ name: 'Олена К.', phone: '+380509998877', email: 'o@example.com' });
    expect(await prisma.booking.findUniqueOrThrow({ where: { accessToken: token } })).toMatchObject({ contactName: 'Олена', contactPhone: '+380671234567' });
  });
});

describe('guest links', () => {
  it('show no name or phone and only a masked email, while the owner sees them all', async () => {
    const [a] = await costumeIds();
    const booking = await book(day(5), [a]);
    const item = (await prisma.item.findFirstOrThrow({ where: { stock: { gt: 0 } } })).id;
    const order = await call('POST', '/orders', {
      lines: [{ itemId: item, quantity: 1 }], fulfilment: 'POST', postService: 'NOVA_POST', paymentMethod: 'ONLINE', city: 'Львів', branch: '№1',
      recipientName: 'Отримувач', recipientPhone: '0509998877', customer: { name: 'Олена', phone: '0671234567', email: 'olena@example.com' },
    });
    for (const url of [`/bookings/${booking.token}`, `/orders/${order.body.token}`, `/orders/${order.body.token}/return`]) {
      const r = await call('GET', url);
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(r.body)).not.toMatch(/Олена|Отримувач|671234567|509998877|olena@|"o@/);
    }
    expect((await call('GET', `/orders/${order.body.token}`)).body.sentTo).toBe('o•••@example.com');

    const cookie = await ownerCookie();
    const { id } = await prisma.order.findUniqueOrThrow({ where: { accessToken: order.body.token } });
    const owned = (await call('GET', `/admin/orders/${id}`, undefined, cookie)).body;
    expect(owned).toMatchObject({ customer: { name: 'Олена', email: 'olena@example.com' }, recipientName: 'Отримувач' });
  });

  it('stay out of the logs', async () => {
    const lines: string[] = [];
    const logged = await buildApp({ logTo: { write: (line) => void lines.push(line) } });
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(5), [a]);
    for (const url of [`/api/bookings/${token}`, `/api/payments/${paymentId}?sync=1`, `/api/bookings/${token}/no-such-page`]) {
      await logged.inject({ method: 'GET', url });
    }
    await logged.close();
    expect(lines.join('')).toContain('/api/bookings/…');
    expect(lines.join('')).not.toContain(token);
    expect(lines.join('')).not.toContain(paymentId);
  });
});

describe('checkout without sign-in is hard to misuse', () => {
  const customer = { name: 'Олена', phone: '0671234567', email: 'o@example.com' };
  const cashOrder = async (over: Partial<typeof customer> = {}, from?: string) => {
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    return call('POST', '/orders', { lines: [{ itemId: item, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { ...customer, ...over } }, undefined, from);
  };

  it('takes a name, not a message, from the website; the owner may add a note (BR-55)', async () => {
    const r = await cashOrder({ name: 'Приз тут: example.com' });
    expect([r.status, r.body.error.details.field]).toEqual([400, 'name']);
    expect(await prisma.message.count()).toBe(0);
    const [a] = await costumeIds();
    const owner = await ownerCookie();
    const noted = await call('POST', '/admin/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Наталія (мама Ані)', phone: '0503127705' }, markPaid: true }, owner);
    expect(noted.status).toBe(200);
  });

  it('holds at most two cash-on-pickup orders for one email or phone (BR-56)', async () => {
    const both = await Promise.all([cashOrder(), cashOrder()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await cashOrder({ phone: '0500000001' })).body.error.code).toBe('too_many_cash_orders'); // same email
    expect((await cashOrder({ email: 'x@example.com' })).body.error.code).toBe('too_many_cash_orders'); // same phone
    expect((await cashOrder({ phone: '0500000001', email: 'x@example.com' })).status).toBe(200);
  });

  it('limits bookings and orders from one address', async () => {
    const attempt = () => call('POST', '/bookings', { date: day(5), costumeIds: ['none'], customer }, undefined, '203.0.113.20');
    for (let i = 0; i < 15; i++) expect((await attempt()).status).not.toBe(429);
    expect((await attempt()).status).toBe(429);
    expect((await cashOrder({}, '203.0.113.20')).status).toBe(429); // orders share the count
    expect((await cashOrder({}, '203.0.113.21')).status).toBe(200);
  });

  it('refuses to start with a public write that names no guard', async () => {
    const fresh = await buildApp();
    expect(() => fresh.post('/api/unguarded', async () => ({}))).toThrow(/without a guard/);
    await fresh.close();
  });
});

describe('return photos are not kept for good (BR-57)', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const onDisk = async () => (await listReturnPhotos()).map((f) => f.path).sort();
  const upload = async (ageDays: number) => {
    const path = await savePhoto(jpeg, 'returns');
    await utimes(join(config.uploadsDir, path.slice('/uploads/'.length)), daysAgo(ageDays), daysAgo(ageDays));
    return path;
  };

  it('drops unsent photos after a day, and a finished request keeps its own for 30 days', async () => {
    for (const p of await onDisk()) await deletePhoto(p);
    const [a, b] = [await upload(40), await upload(40)];
    const [fresh, forgotten] = [await upload(0), await upload(2)];
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    const o = await call('POST', '/orders', { lines: [{ itemId: item, quantity: 2 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олена', phone: '0671234567', email: 'o@example.com' } });
    await prisma.order.update({ where: { accessToken: o.body.token }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    const line = (await prisma.orderLine.findFirstOrThrow()).id;
    const send = async (photo: string) => (await call('POST', `/orders/${o.body.token}/returns`, { lines: [{ orderLineId: line, quantity: 1 }], reason: 'OTHER', returnMethod: 'IN_PERSON', cashRefundMethod: 'CASH', photoPaths: [photo] })).body.id as string;
    const rejected = await send(a);
    await prisma.returnRequest.update({ where: { id: rejected }, data: { status: 'REJECTED', decidedAt: daysAgo(29) } });
    const open = await send(b);

    await purgeReturnPhotos();
    expect(await onDisk()).toEqual([a, b, fresh].sort());
    expect(await onDisk()).not.toContain(forgotten);

    await prisma.returnRequest.update({ where: { id: rejected }, data: { decidedAt: daysAgo(31) } });
    await purgeReturnPhotos();
    expect(await onDisk()).toEqual([b, fresh].sort()); // the open request keeps its photo however old
    expect((await prisma.returnRequest.findUniqueOrThrow({ where: { id: rejected } })).photoPaths).toEqual([]);
    expect((await prisma.returnRequest.findUniqueOrThrow({ where: { id: open } })).photoPaths).toEqual([b]);
    expect(await prisma.changeLog.count({ where: { action: 'Фото видалено' } })).toBe(1);
  });
});

describe('website checkout needs an email', () => {
  it('refuses a booking and an order without one, naming the field', async () => {
    const [a] = await costumeIds();
    const b = await call('POST', '/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Олена', phone: '0671234567', email: ' ' } });
    expect(b.status).toBe(400);
    expect(b.body.error.details.field).toBe('email');
    const item = (await prisma.item.findFirstOrThrow()).id;
    const o = await call('POST', '/orders', { lines: [{ itemId: item, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олена', phone: '0671234567' } });
    expect(o.status).toBe(400);
    expect(o.body.error.details.field).toBe('email');
  });
});

describe('knick-knack orders', () => {
  const itemId = async (name: string) => (await prisma.item.findFirstOrThrow({ where: { name } })).id;

  it('cash on delivery: prepayment, partial cancel, send, receive, return with card refund', async () => {
    const candles = await itemId('Свічки «Хвоя»');
    const cup = await itemId('Чашка «Сніжинка»');
    const lines = [{ itemId: candles, quantity: 2 }, { itemId: cup, quantity: 2 }];

    const q = await call('POST', '/orders/quote', { lines, fulfilment: 'POST' });
    expect(q.body).toMatchObject({ itemsTotal: 154000, deliveryCharge: 9500, total: 163500, codPrepayment: 19000 });

    const o = await call('POST', '/orders', {
      lines,
      fulfilment: 'POST',
      postService: 'NOVA_POST',
      paymentMethod: 'CASH_ON_DELIVERY',
      city: 'Львів',
      branch: 'Відділення №12',
      customer: { name: 'Олена Коваль', phone: '+380671234567', email: 'o@example.com' },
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

    // owner sends and marks it received herself
    const cookie = await ownerCookie();
    const orderId = (await prisma.order.findFirstOrThrow()).id;
    expect((await call('POST', `/admin/orders/${orderId}/sent`, { trackingNumber: '20450000123456' }, cookie)).status).toBe(200);
    expect((await call('POST', `/orders/${o.body.token}/cancel`, { lines: 'ALL' })).status).toBe(409); // sent → no cancel
    expect((await call('POST', `/admin/orders/${orderId}/received`, {}, cookie)).status).toBe(200);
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
      customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' },
    });
    await pay(o.body.paymentId);
    await prisma.order.updateMany({ data: { pickupDeadline: new Date(Date.now() - 1000) } });
    await cancelUncollectedPickups();
    expect((await prisma.refund.findFirstOrThrow()).reason).toBe('PICKUP_EXPIRED');
    await processDueRefunds();
    const v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('CANCELED');
    expect(v.refunds[0]).toMatchObject({ amount: 56000, status: 'DONE' });
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(4);
  });

  it('does not oversell (BR-10)', async () => {
    const cup = await itemId('Чашка «Сніжинка»'); // stock 2
    const r = await call('POST', '/orders', { lines: [{ itemId: cup, quantity: 3 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'А', phone: '0631112233', email: 'a@example.com' } });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('sold_out');
  });

  it('owner cancels for a wrong stock count: refund and stock set to 0 (FR-50)', async () => {
    const cookie = await ownerCookie();
    const angel = await itemId('Керамічний ангел');
    const o = await call('POST', '/orders', { lines: [{ itemId: angel, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    await pay(o.body.paymentId);
    const id = (await prisma.order.findFirstOrThrow()).id;
    const r = await call('POST', `/admin/orders/${id}/cancel`, { reason: 'Товару немає в наявності' }, cookie);
    expect(r.body.refunded).toBe(28000);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(0);
  });
});

async function withOwnerEmail(email: string, run: () => Promise<void>) {
  const before = config.ownerEmail;
  config.ownerEmail = email;
  try {
    await run();
  } finally {
    config.ownerEmail = before;
  }
}

async function customerCookie(email: string) {
  const code = await call('POST', '/auth/code', { email, as: 'customer' });
  expect(code.status).toBe(200);
  const v = await call('POST', '/auth/verify', { email, code: code.body.devCode, as: 'customer' });
  expect(v.status).toBe(200);
  return String(v.headers['set-cookie']).split(';')[0];
}

describe('access', () => {
  it('admin API needs the owner session', async () => {
    expect((await call('GET', '/admin/today')).status).toBe(401);
    const customer = await customerCookie('new@example.com');
    expect((await call('GET', '/admin/today', undefined, customer)).status).toBe(403);
    expect((await call('GET', '/admin/today', undefined, await ownerCookie())).status).toBe(200);
  });

  it('a non-owner email cannot request an owner code', async () => {
    expect((await call('POST', '/auth/code', { email: 'someone@example.com', as: 'owner' })).status).toBe(403);
  });

  it('the owner email signing in on the customer sign-in gets the owner session', async () => {
    const code = await call('POST', '/auth/code', { email: config.ownerEmail, as: 'customer' });
    const v = await call('POST', '/auth/verify', { email: config.ownerEmail, code: code.body.devCode, as: 'customer' });
    expect(v.body.role).toBe('OWNER');
    const cookie = String(v.headers['set-cookie']).split(';')[0];
    expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(200);
  });

  it('a customer session becomes the owner session when its address is made OWNER_EMAIL', async () => {
    const cookie = await customerCookie('boss@example.com');
    await withOwnerEmail('boss@example.com', async () => {
      expect((await call('GET', '/me', undefined, cookie)).body.role).toBe('OWNER');
      expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(200);
    });
  });

  it('changing OWNER_EMAIL ends the old owner sessions', async () => {
    const cookie = await ownerCookie();
    await withOwnerEmail('new-owner@example.com', async () => {
      expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(401);
    });
  });

  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5);

  it('ends an owner session left unused for 14 days, but not a customer one', async () => {
    const owner = await ownerCookie();
    const customer = await customerCookie('o@example.com');
    await prisma.session.updateMany({ data: { lastUsedAt: daysAgo(13) } });
    expect((await call('GET', '/admin/today', undefined, owner)).status).toBe(200);
    await prisma.session.updateMany({ data: { lastUsedAt: daysAgo(15) } });
    expect((await call('GET', '/admin/today', undefined, owner)).status).toBe(401);
    expect((await call('GET', '/me', undefined, customer)).body.role).toBe('CUSTOMER');
  });

  it('signs the owner out everywhere at once, leaving customers signed in', async () => {
    const phone = await ownerCookie();
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } }); // past the resend wait
    const laptop = await ownerCookie();
    const customer = await customerCookie('o@example.com');
    expect((await call('POST', '/admin/sign-out-everywhere', undefined, laptop)).status).toBe(200);
    for (const cookie of [phone, laptop]) expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(401);
    expect((await call('GET', '/me', undefined, customer)).body.role).toBe('CUSTOMER');
  });

  it('accepts only the newest code', async () => {
    const email = 'twice@example.com';
    const older = (await call('POST', '/auth/code', { email })).body.devCode;
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } });
    const newer = (await call('POST', '/auth/code', { email })).body.devCode;
    expect((await call('POST', '/auth/verify', { email, code: newer })).status).toBe(200);
    expect((await call('POST', '/auth/verify', { email, code: older })).status).toBe(400);
  });

  it('sends one code when several are asked for at once', async () => {
    const asked = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/auth/code', { email: 'burst@example.com' })));
    expect(asked.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429]);
  });

  it('purges sessions and codes that can no longer be used', async () => {
    await ownerCookie();
    await customerCookie('o@example.com');
    await purgeSignIns();
    expect([await prisma.session.count(), await prisma.otpCode.count()]).toEqual([2, 2]);
    await prisma.session.updateMany({ data: { expiresAt: daysAgo(1) } });
    await prisma.otpCode.updateMany({ data: { createdAt: daysAgo(2) } });
    await purgeSignIns();
    expect([await prisma.session.count(), await prisma.otpCode.count()]).toEqual([0, 0]);
  });

  it('sends the sign-in code by email only, case-insensitively', async () => {
    const code = await call('POST', '/auth/code', { email: '  Owner@Example.COM ', as: 'owner' });
    expect(code.status).toBe(200);
    expect(code.body.devCode).toMatch(/^\d{6}$/);
    const sent = await prisma.message.findMany({ where: { template: 'OTP' } });
    expect(sent.map((m) => [m.channel, m.recipient])).toEqual([['EMAIL', config.ownerEmail]]);
    expect(sent[0].body).toContain(code.body.devCode);
  });

  it('refuses a wrong code and caps codes per address', async () => {
    await call('POST', '/auth/code', { email: 'cap@example.com', as: 'customer' });
    expect((await call('POST', '/auth/verify', { email: 'cap@example.com', code: '000000x', as: 'customer' })).status).toBe(400);
    // Older codes in the last hour count toward the cap
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } });
    await prisma.otpCode.createMany({
      data: Array.from({ length: 9 }, () => ({ email: 'cap@example.com', codeHash: 'x', expiresAt: new Date(), createdAt: new Date(Date.now() - 60_000) })),
    });
    const capped = await call('POST', '/auth/code', { email: 'cap@example.com', as: 'customer' });
    expect(capped.status).toBe(429);
    expect(capped.body.error.message).toMatch(/через \d+ хв/);
  });

  it('payment IDs are unguessable and hand out the booking link only during checkout', async () => {
    const [a] = await costumeIds();
    const b = await book(day(5), [a]);
    expect(b.paymentId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect((await call('GET', `/payments/${b.paymentId}`)).body.bookingToken).toBe(b.token);
    await prisma.payment.update({ where: { id: b.paymentId }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    const later = await call('GET', `/payments/${b.paymentId}`);
    expect(later.status).toBe(200);
    expect(later.body.bookingToken).toBeNull();
  });

  it('return photos upload only through a placed order link, capped per order', async () => {
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    const o = await call('POST', '/orders', {
      lines: [{ itemId: item, quantity: 1 }],
      fulfilment: 'POST',
      postService: 'NOVA_POST',
      paymentMethod: 'ONLINE',
      city: 'Львів',
      branch: 'Відділення №12',
      customer: { name: 'Олена', phone: '0671234567', email: 'o@example.com' },
    });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
    const upload = (url: string, body = jpeg, name = 'a.jpg') =>
      app.inject({
        method: 'POST',
        url: `/api${url}`,
        headers: { 'content-type': 'multipart/form-data; boundary=X' },
        payload: Buffer.concat([
          Buffer.from(`--X\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/jpeg\r\n\r\n`),
          body,
          Buffer.from('\r\n--X--\r\n'),
        ]),
      });
    expect((await upload('/return-photos')).statusCode).toBe(404); // old open route is gone
    expect((await upload('/orders/nope/return-photos')).statusCode).toBe(404);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(409); // not paid yet
    await pay(o.body.paymentId);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(409); // nothing to return yet
    await prisma.order.update({ where: { accessToken: o.body.token }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    const ok = await upload(`/orders/${o.body.token}/return-photos`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().path).toMatch(/^\/uploads\/returns\/.+\.jpg$/);
    // The name and Content-Type don't count: an HTML page called .jpg is refused
    const fake = await upload(`/orders/${o.body.token}/return-photos`, Buffer.from('<script>alert(1)</script>'), 'x.jpg');
    expect(fake.statusCode).toBe(400);
    // A PNG sent as "photo.jpg" is stored as .png
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect((await upload(`/orders/${o.body.token}/return-photos`, png, 'photo.jpg')).json().path).toMatch(/\.png$/);
    for (let i = 3; i < 20; i++) await upload(`/orders/${o.body.token}/return-photos`);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(429);
  });

  it('caps sign-in guesses per client address across many emails', async () => {
    const verify = (ip: string, i: number) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/verify',
        headers: { 'x-forwarded-for': ip },
        payload: { email: `spray${i}@example.com`, code: '000000', as: 'customer' },
      });
    for (let i = 0; i < 60; i++) expect((await verify('203.0.113.7', i)).statusCode).toBe(400); // no code: refused, but counted
    const blocked = await verify('203.0.113.7', 60);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.details.field).toBe('code');
    expect((await verify('203.0.113.8', 0)).statusCode).toBe(400); // another client is unaffected
  });

  it('caps guesses per code even when they arrive in parallel, and uses a code once', async () => {
    const { body } = await call('POST', '/auth/code', { email: 'race@example.com', as: 'customer' });
    const wrong = body.devCode === '000000' ? '111111' : '000000';
    const guesses = await Promise.all(
      Array.from({ length: 25 }, () => call('POST', '/auth/verify', { email: 'race@example.com', code: wrong, as: 'customer' })),
    );
    expect(guesses.every((g) => g.status === 400)).toBe(true);
    expect((await prisma.otpCode.findFirstOrThrow({ where: { email: 'race@example.com' } })).attempts).toBe(10);
    // Out of guesses: even the right code is refused now
    expect((await call('POST', '/auth/verify', { email: 'race@example.com', code: body.devCode, as: 'customer' })).status).toBe(400);

    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } }); // past the resend wait
    const fresh = await call('POST', '/auth/code', { email: 'race@example.com', as: 'customer' });
    const both = await Promise.all(
      [1, 2].map(() => call('POST', '/auth/verify', { email: 'race@example.com', code: fresh.body.devCode, as: 'customer' })),
    );
    expect(both.map((v) => v.status).sort()).toEqual([200, 400]);
    expect(await prisma.session.count({ where: { customer: { email: 'race@example.com' } } })).toBe(1);
  });
});

describe('payment provider wire format', () => {
  const send = (body: Buffer, signature: string) =>
    app.inject({ method: 'POST', url: '/api/payments/callback', headers: { 'content-type': 'application/json', 'x-sign': signature }, payload: body });
  const callback = (payload: Record<string, unknown>) => {
    const { body, signature } = encodeCallback(payload);
    return send(body, signature);
  };

  it('accepts a signed callback, ignores intermediate statuses, and refuses checkout once paid', async () => {
    const [a] = await costumeIds();
    const { paymentId, token } = await book(day(5), [a]);
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });

    const start = await call('POST', `/payments/${paymentId}/checkout`);
    expect(start.body).toMatchObject({ mode: 'redirect', url: expect.stringContaining('/dev/bank/mock_') });

    const base = { invoiceId: 'inv-1', reference: paymentId, amount: p.amount, ccy: 980, paymentInfo: { paymentMethod: 'apple' } };
    expect((await callback({ ...base, status: 'processing' })).statusCode).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PENDING');

    expect((await callback({ ...base, status: 'success' })).statusCode).toBe(200);
    const paid = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(paid).toMatchObject({ status: 'PAID', method: 'APPLE_PAY', providerRef: 'inv-1' });
    expect((await call('GET', `/bookings/${token}`)).body.status).not.toBe('AWAITING_PAYMENT');

    const info = await call('GET', `/payments/${paymentId}?sync=1`);
    expect(info.body).toMatchObject({ status: 'PAID', late: false });
    expect((await call('POST', `/payments/${paymentId}/checkout`)).status).toBe(409);
  });

  it('rejects a forged callback', async () => {
    const [a] = await costumeIds();
    const { paymentId } = await book(day(6), [a]);
    const res = await send(Buffer.from(JSON.stringify({ reference: paymentId, status: 'success' })), 'forged');
    expect(res.statusCode).toBe(400);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('PENDING');
  });
});

describe('paying through a hosted invoice', () => {
  async function started() {
    const [a] = await costumeIds();
    const { paymentId, token } = await book(day(5), [a]);
    const press = () => call('POST', `/payments/${paymentId}/checkout`);
    const first = (await press()).body;
    expect(first).toMatchObject({ mode: 'redirect', url: expect.stringContaining('/dev/bank/mock_') });
    const invoice = String(first.url).split('/').pop()!;
    return { paymentId, token, press, invoice, urlOf: (id: string) => String(first.url).replace(invoice, id) };
  }

  it('withdraws the unpaid invoice before making another', async () => {
    const { press, invoice, paymentId } = await started();
    const next = (await press()).body.url.split('/').pop();
    expect(next).not.toBe(invoice);
    expect(bank.invoice(invoice).status).toBe('expired'); // withdrawn: it can't be paid
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).providerRef).toBe(next);
  });

  it('makes another invoice after a failed one, which the bank page could still retry', async () => {
    const { press, invoice, paymentId } = await started();
    await pay(paymentId, 'failure');
    const next = (await press()).body.url.split('/').pop();
    expect(next).not.toBe(invoice);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).providerRef).toBe(next);
  });

  it('never offers a second charge while the first is processing or already paid', async () => {
    const { press, invoice, paymentId, token } = await started();
    bank.act(invoice, 'processing');
    expect((await press()).body.url).toContain(`/pay/${paymentId}?returned=1`);

    bank.finishProcessing(invoice, 'pay'); // paid, but the callback never arrived
    expect((await press()).body.url).toContain('?returned=1');
    expect(bank.recentInvoices()).toHaveLength(1);
    expect((await call('GET', `/bookings/${token}`)).body.status).toBe('BOOKED');
  });

  it('finds a payment whose callback was lost when the customer comes back from the bank', async () => {
    const { invoice, paymentId, token } = await started();
    bank.act(invoice, 'pay-lost-callback');
    expect((await call('GET', `/bookings/${token}`)).body.status).toBe('AWAITING_PAYMENT');
    expect((await call('GET', `/payments/${paymentId}?sync=1`)).body).toMatchObject({ status: 'PAID' });
    expect((await call('GET', `/bookings/${token}`)).body.status).toBe('BOOKED');
  });

  it('shows a declined card as a failed attempt, not as nothing', async () => {
    const { invoice, paymentId } = await started();
    bank.act(invoice, 'decline');
    expect((await call('GET', `/payments/${paymentId}?sync=1`)).body).toMatchObject({ status: 'PENDING', lastAttempt: 'failure' });
  });
});

describe('refunds', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function canceledBooking() {
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(4), [a]);
    await pay(paymentId);
    expect((await call('POST', `/bookings/${token}/cancel`, { lineIds: 'ALL' })).status).toBe(200);
    return prisma.refund.findFirstOrThrow();
  }
  const reload = (id: string) => prisma.refund.findUniqueOrThrow({ where: { id } });
  const due = () => prisma.refund.updateMany({ data: { nextAttemptAt: new Date(0) } });

  it('are sent only by the job', async () => {
    const send = vi.spyOn(payments, 'refund');
    const r = await canceledBooking();
    await new Promise((done) => setTimeout(done, 100));
    expect(send).not.toHaveBeenCalled();
    await processDueRefunds();
    expect((await reload(r.id)).status).toBe('DONE');
  });

  it('still in progress at the provider are checked again without using up an attempt', async () => {
    const send = vi.spyOn(payments, 'refund').mockResolvedValueOnce({ state: 'pending' });
    const r = await canceledBooking();
    await processDueRefunds();
    expect(await reload(r.id)).toMatchObject({ status: 'PENDING', attempts: 0 });
    await processDueRefunds(); // not due yet
    expect(send).toHaveBeenCalledTimes(1);
    await due();
    await processDueRefunds();
    expect((await reload(r.id)).status).toBe('DONE');
  });

  it('returned personally are recorded once, with history (FR-49)', async () => {
    bank.setRefundMode('declined');
    const r = await canceledBooking();
    for (let i = 0; i < 4; i++) {
      await due();
      await processDueRefunds();
    }
    const cookie = await ownerCookie();
    const mark = () => call('POST', `/admin/refunds/${r.id}/returned-personally`, {}, cookie);
    expect((await Promise.all([mark(), mark()])).map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await reload(r.id)).status).toBe('RETURNED_PERSONALLY');
    expect(await prisma.changeLog.count({ where: { entityId: r.bookingId!, action: 'Кошти повернено особисто', actor: 'OWNER' } })).toBe(1);
  });

  it('close the return request they pay for, with history (FR-49)', async () => {
    const angel = await prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' } });
    const o = await call('POST', '/orders', { lines: [{ itemId: angel.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    await pay(o.body.paymentId);
    const order = await prisma.order.findUniqueOrThrow({ where: { accessToken: o.body.token }, include: { lines: true } });
    const cookie = await ownerCookie();
    await call('POST', `/admin/orders/${order.id}/collected`, {}, cookie);
    const rr = await call('POST', `/orders/${o.body.token}/returns`, { lines: [{ orderLineId: order.lines[0].id, quantity: 1 }], reason: 'DID_NOT_FIT', returnMethod: 'IN_PERSON' });
    await call('POST', `/admin/returns/${rr.body.id}/approve`, {}, cookie);
    await call('POST', `/admin/returns/${rr.body.id}/received`, {}, cookie);
    await processDueRefunds();
    expect((await prisma.returnRequest.findUniqueOrThrow({ where: { id: rr.body.id } })).status).toBe('REFUNDED');
    expect(await prisma.changeLog.count({ where: { entityId: rr.body.id, action: 'Кошти повернено', actor: 'SYSTEM' } })).toBe(1);
  });
});

describe('a hold and its payment', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function unpaid(costumes = 1) {
    const ids = await costumeIds();
    const { token, paymentId } = await book(day(5), ids.slice(0, costumes));
    const b = await prisma.booking.findUniqueOrThrow({ where: { accessToken: token }, include: { costumes: true } });
    return { ...b, paymentId };
  }
  const status = async (id: string) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;
  const holdEndedAgo = (id: string, ms: number) => prisma.booking.update({ where: { id }, data: { holdExpiresAt: new Date(Date.now() - ms) } });

  /** A booking whose customer was sent to the bank, which then did `then`; no callback has arrived. */
  async function invoiced(then: 'nothing' | 'processing' | 'pay-lost-callback' | 'bank-down') {
    const b = await unpaid();
    const { body } = await call('POST', `/payments/${b.paymentId}/checkout`);
    const invoice = String(body.url).split('/').pop()!;
    if (then === 'processing' || then === 'pay-lost-callback') bank.act(invoice, then);
    if (then === 'bank-down') bank.setDown(true);
    return { ...b, invoice };
  }

  it('can only be paid or canceled whole while unpaid (BR-54)', async () => {
    const b = await unpaid(2);
    const part = await call('POST', `/bookings/${b.accessToken}/cancel`, { lineIds: [b.costumes[0].id] });
    expect([part.status, part.body.error.code]).toEqual([409, 'unpaid_partial']);

    const item = await prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' } });
    const o = await call('POST', '/orders', { lines: [{ itemId: item.id, quantity: 2 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    const line = await prisma.orderLine.findFirstOrThrow();
    expect((await call('POST', `/orders/${o.body.token}/cancel`, { lines: { [line.id]: 1 } })).status).toBe(409);
  });

  it('canceled by the customer while unpaid sends nothing (FR-59)', async () => {
    const b = await unpaid();
    expect((await call('POST', `/bookings/${b.accessToken}/cancel`, { lineIds: 'ALL' })).status).toBe(200);
    expect((await messages('MT-05')).length).toBe(0);
  });

  it('expiring without a payment stays silent and withdraws the invoice', async () => {
    const b = await invoiced('nothing');
    await holdEndedAgo(b.id, 1000);
    await expireHolds();
    expect(await status(b.id)).toBe('CANCELED');
    expect((await messages('MT-05')).length).toBe(0);
    expect(bank.invoice(b.invoice).status).toBe('created'); // the job withdraws it on its own round
    await withdrawDeadInvoices();
    expect(bank.invoice(b.invoice).status).toBe('expired');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: b.paymentId } })).providerRef).toBeNull();
    await withdrawDeadInvoices(); // nothing left to do
  });

  it('is confirmed if the bank says it was paid in time, though no callback came', async () => {
    const b = await invoiced('pay-lost-callback');
    bank.age(b.invoice, 60_000); // paid a minute ago
    await holdEndedAgo(b.id, 1000);
    await expireHolds();
    expect(await status(b.id)).toBe('BOOKED');
    expect(await prisma.refund.count()).toBe(0);
  });

  it('is canceled and refunded if it was paid too late (BR-29)', async () => {
    const b = await invoiced('pay-lost-callback');
    await holdEndedAgo(b.id, 60_000);
    await expireHolds();
    expect(await status(b.id)).toBe('CANCELED');
    expect((await prisma.refund.findFirstOrThrow()).reason).toBe('LATE_PAYMENT');
  });

  it('is confirmed by a callback that arrives late for a payment made in time', async () => {
    const b = await invoiced('nothing');
    const { callback } = bank.act(b.invoice, 'pay');
    bank.age(b.invoice, 60_000);
    await holdEndedAgo(b.id, 1000);
    await handlePaymentCallback(await payments.parseCallback(callback!.body, callback!.signature).then((r) => ({ ...r, at: new Date(Date.now() - 60_000) })));
    expect(await status(b.id)).toBe('BOOKED');
  });

  for (const then of ['processing', 'bank-down'] as const) {
    it(`is kept while ${then === 'processing' ? 'the payment is still processing' : 'the bank is unreachable'}, for an hour`, async () => {
      const b = await invoiced(then);
      await holdEndedAgo(b.id, 50 * 60_000);
      await expireHolds();
      expect(await status(b.id)).toBe('AWAITING_PAYMENT');
      await holdEndedAgo(b.id, 61 * 60_000);
      await expireHolds();
      expect(await status(b.id)).toBe('CANCELED');
    });
  }

  it('refunds a payment found on a canceled booking whose callback was lost', async () => {
    const b = await invoiced('pay-lost-callback');
    expect((await call('POST', `/bookings/${b.accessToken}/cancel`, { lineIds: 'ALL' })).status).toBe(200);
    await withdrawDeadInvoices();
    expect((await prisma.refund.findFirstOrThrow()).reason).toBe('LATE_PAYMENT');
    expect(bank.invoice(b.invoice).status).not.toBe('expired'); // a paid invoice is not withdrawn
  });
});

describe('delivery charge set by the owner', () => {
  const itemId = async (name: string) => (await prisma.item.findFirstOrThrow({ where: { name } })).id;
  const save = async (change: Record<string, unknown>, cookie?: string) => {
    cookie ??= await ownerCookie();
    const s = (await call('GET', '/admin/settings', undefined, cookie)).body;
    return call('PUT', '/admin/settings', { ...s, costumePrice: s.costumePrice / 100, bookingFee: s.bookingFee / 100, deposit: s.deposit / 100, ...change }, cookie);
  };

  it('prices a parcel by the owner’s bands, and a new table applies to new quotes', async () => {
    const lines = [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 2 }]; // 0.6 kg
    expect((await call('POST', '/orders/quote', { lines, fulfilment: 'POST' })).body.deliveryCharge).toBe(7000);
    const r = await save({ deliveryRates: [{ upToGrams: 1000, price: 12000 }, { upToGrams: 30000, price: 20000 }] });
    expect(r.status).toBe(200);
    expect(r.body.deliveryRates).toHaveLength(2);
    expect((await call('POST', '/orders/quote', { lines, fulfilment: 'POST' })).body.deliveryCharge).toBe(12000);
  });

  it('refuses a table with a gap at the heavy end or bands out of order', async () => {
    const cookie = await ownerCookie(); // a second sign-in code within seconds is refused
    expect((await save({ deliveryRates: [{ upToGrams: 1000, price: 5000 }] }, cookie)).status).toBe(400);
    expect((await save({ deliveryRates: [{ upToGrams: 2000, price: 5000 }, { upToGrams: 1000, price: 6000 }, { upToGrams: 30000, price: 7000 }] }, cookie)).status).toBe(400);
  });

  it('tells the owner where to send a post order, and who collects it (FR-18)', async () => {
    const lines = [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 1 }];
    const o = await call('POST', '/orders', {
      lines, fulfilment: 'POST', paymentMethod: 'ONLINE', city: 'Львів', branch: 'Відділення №12', recipientName: 'Ірина Мельник', recipientPhone: '0501112233',
      customer: { name: 'Олена Коваль', phone: '+380671234567', email: 'o@example.com' },
    });
    await pay(o.body.paymentId);
    const body = (await messages('MT-04'))[0].body;
    expect(body).toContain('Нова пошта, Львів, Відділення №12');
    expect(body).toContain('Ірина Мельник');
  });

  it('lets only a sent post order be marked received', async () => {
    const r = await call('POST', '/orders', { lines: [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    expect(r.status).toBe(200);
    const o = await prisma.order.findFirstOrThrow({ where: { accessToken: r.body.token } });
    expect((await call('POST', `/admin/orders/${o.id}/received`, {}, await ownerCookie())).status).toBe(409);
  });
});

describe('stock and the item editor (BR-10)', () => {
  async function editor() {
    const item = await prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' }, include: { categories: true } });
    const cookie = await ownerCookie();
    // what the form holds from the moment it was opened
    const form = {
      name: item.name,
      description: item.description,
      price: item.price / 100,
      weightKg: item.weightGrams / 1000,
      returnable: item.returnable,
      categoryIds: item.categories.map((c) => c.categoryId),
      stockSeen: item.stock,
      stock: item.stock,
    };
    const save = (change: Partial<typeof form>) => call('PUT', `/admin/items/${item.id}`, { ...form, ...change }, cookie);
    const orderOne = () =>
      call('POST', '/orders', { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    const now = () => prisma.item.findUniqueOrThrow({ where: { id: item.id } });
    return { stock: item.stock, save, orderOne, now };
  }

  it('saving other details keeps what orders took since the form was opened', async () => {
    const { stock, save, orderOne, now } = await editor();
    expect((await orderOne()).status).toBe(200);
    const r = await save({ name: 'Ангел' });
    expect(r.body).toEqual({ stock: stock - 1 });
    expect(await now()).toMatchObject({ name: 'Ангел', stock: stock - 1 });
  });

  it('applies a new count when nothing moved', async () => {
    const { save, now } = await editor();
    expect((await save({ stock: 9 })).body).toEqual({ stock: 9 });
    expect((await now()).stock).toBe(9);
  });

  it('refuses a new count, saving nothing, when the stock moved meanwhile', async () => {
    const { stock, save, orderOne, now } = await editor();
    await orderOne();
    const r = await save({ stock: 9, name: 'Ангел' });
    expect([r.status, r.body.error.code, r.body.error.details]).toEqual([409, 'stock_changed', { stock: stock - 1 }]);
    expect(await now()).toMatchObject({ name: 'Керамічний ангел', stock: stock - 1 });
  });
});

describe('facts the screens are given', () => {
  it('says whether a payment in O-10 has been returned, and how', async () => {
    const [a, b] = await costumeIds();
    const { token, paymentId } = await book(day(4), [a, b]);
    await pay(paymentId);
    const cookie = await ownerCookie();
    const returned = async () => (await call('GET', '/admin/payments', undefined, cookie)).body.payments.find((p: any) => p.id === paymentId).returned;
    expect(await returned()).toBeNull();

    const lines = (await call('GET', `/bookings/${token}`)).body.lines;
    await call('POST', `/bookings/${token}/cancel`, { lineIds: [lines[0].id] });
    expect(await returned()).toBeNull(); // owed, not yet returned
    await processDueRefunds();
    expect(await returned()).toBe('PARTLY');
    await call('POST', `/bookings/${token}/cancel`, { lineIds: 'ALL' });
    await processDueRefunds();
    expect(await returned()).toBe('ONLINE');

    await prisma.refund.updateMany({ data: { status: 'RETURNED_PERSONALLY' } });
    expect(await returned()).toBe('PERSONALLY');
  });

  it('gives the owner the last day of the return window (BR-27)', async () => {
    const item = await prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' } });
    const o = await call('POST', '/orders', { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    const order = await prisma.order.findUniqueOrThrow({ where: { accessToken: o.body.token }, include: { lines: true } });
    const cookie = await ownerCookie();
    await call('POST', `/admin/orders/${order.id}/collected`, {}, cookie);
    const rr = await call('POST', `/orders/${o.body.token}/returns`, { lines: [{ orderLineId: order.lines[0].id, quantity: 1 }], reason: 'DID_NOT_FIT', returnMethod: 'IN_PERSON', cashRefundMethod: 'CASH' });
    const detail = await call('GET', `/admin/returns/${rr.body.id}`, undefined, cookie);
    expect(detail.body.returnUntil).toBe(day(14));
  });
});

describe('colliding actions', () => {
  /**
   * Holds the row lock of a booking or order, starts the competing work so it piles up behind it,
   * optionally changes the row as the lock holder, then lets go. Makes the collision deterministic.
   */
  async function whileLocked<T>(table: 'Booking' | 'Order', id: string, start: () => Promise<T>[], change?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    let pending: Promise<T>[] = [];
    await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
      pending = start();
      await new Promise((r) => setTimeout(r, 300));
      await change?.(tx);
    });
    return Promise.all(pending);
  }
  const statuses = (rs: { status: number }[]) => rs.map((r) => r.status).sort();
  const angel = () => prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' } });

  async function pickupOrder(paid = true) {
    const item = await angel();
    const r = await call('POST', '/orders', {
      lines: [{ itemId: item.id, quantity: 2 }],
      fulfilment: 'PICKUP',
      paymentMethod: 'ONLINE',
      customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' },
    });
    expect(r.status).toBe(200);
    if (paid) await pay(r.body.paymentId);
    const order = await prisma.order.findUniqueOrThrow({ where: { accessToken: r.body.token }, include: { lines: true } });
    return { ...order, paymentId: r.body.paymentId as string, stockBefore: item.stock };
  }

  async function booking(date: string, paid = true) {
    const [a, b] = await costumeIds();
    const r = await book(date, [a, b]);
    if (paid) await pay(r.paymentId);
    const row = await prisma.booking.findUniqueOrThrow({ where: { accessToken: r.token }, include: { costumes: true } });
    return { ...row, paymentId: r.paymentId };
  }

  async function collectedOrder() {
    const o = await pickupOrder();
    const cookie = await ownerCookie();
    expect((await call('POST', `/admin/orders/${o.id}/collected`, {}, cookie)).status).toBe(200);
    const request = () =>
      call('POST', `/orders/${o.accessToken}/returns`, { lines: [{ orderLineId: o.lines[0].id, quantity: 2 }], reason: 'DID_NOT_FIT', returnMethod: 'IN_PERSON' });
    return { o, cookie, request };
  }

  it('cancels an order once: one refund, stock restored once', async () => {
    const o = await pickupOrder();
    const cancel = () => call('POST', `/orders/${o.accessToken}/cancel`, { lines: 'ALL' });
    const rs = await whileLocked('Order', o.id, () => [cancel(), cancel()]);
    expect(statuses(rs)).toEqual([200, 409]);
    expect(await prisma.refund.count()).toBe(1);
    expect((await angel()).stock).toBe(o.stockBefore);
  });

  it('cancels a booked costume once: one refund', async () => {
    const b = await booking(day(3));
    const cancel = () => call('POST', `/bookings/${b.accessToken}/cancel`, { lineIds: [b.costumes[0].id] });
    const rs = await whileLocked('Booking', b.id, () => [cancel(), cancel()]);
    expect(statuses(rs)).toEqual([200, 400]);
    expect(await prisma.refund.count()).toBe(1);
  });

  it('accepts one of two return requests sent together (BR-27)', async () => {
    const { o, request } = await collectedOrder();
    const rs = await whileLocked('Order', o.id, () => [request(), request()]);
    expect(statuses(rs)).toEqual([200, 409]);
    expect(await prisma.returnRequest.count()).toBe(1);
  });

  it('receives returned items once: restocked and refunded once', async () => {
    const { o, cookie, request } = await collectedOrder();
    const rr = await request();
    await call('POST', `/admin/returns/${rr.body.id}/approve`, {}, cookie);
    const received = () => call('POST', `/admin/returns/${rr.body.id}/received`, {}, cookie);
    const rs = await whileLocked('Order', o.id, () => [received(), received()]);
    expect(statuses(rs)).toEqual([200, 409]);
    expect(await prisma.refund.count()).toBe(1);
    expect((await angel()).stock).toBe(o.stockBefore);
  });

  it('settles a payment once when the callback arrives twice', async () => {
    const b = await booking(day(3), false);
    await whileLocked('Booking', b.id, () => [pay(b.paymentId), pay(b.paymentId)]);
    expect((await messages('MT-01')).length).toBe(1);
  });

  it('hold expiry leaves a booking that was paid in the meantime', async () => {
    const b = await booking(day(3), false);
    await prisma.booking.update({ where: { id: b.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await whileLocked('Booking', b.id, () => [expireHolds()], (tx) =>
      tx.booking.update({ where: { id: b.id }, data: { status: 'BOOKED', holdExpiresAt: null } }),
    );
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('BOOKED');
  });

  it('hold expiry leaves an order that was paid in the meantime', async () => {
    const o = await pickupOrder(false);
    await prisma.order.update({ where: { id: o.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await whileLocked('Order', o.id, () => [expireHolds()], (tx) =>
      tx.order.update({ where: { id: o.id }, data: { status: 'PLACED', holdExpiresAt: null } }),
    );
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PLACED');
  });

  it('pickup expiry leaves an order whose deadline moved in the meantime', async () => {
    const o = await pickupOrder();
    await prisma.order.update({ where: { id: o.id }, data: { pickupDeadline: new Date(Date.now() - 1000) } });
    await whileLocked('Order', o.id, () => [cancelUncollectedPickups()], (tx) =>
      tx.order.update({ where: { id: o.id }, data: { status: 'COLLECTED' } }),
    );
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('COLLECTED');
    expect(await prisma.refund.count()).toBe(0);
  });

  it('the no-show job leaves a booking picked up in the meantime', async () => {
    const b = await booking(day(0));
    await prisma.booking.update({ where: { id: b.id }, data: { date: day(-1) } });
    await whileLocked('Booking', b.id, () => [markNoShows()], (tx) => tx.booking.update({ where: { id: b.id }, data: { status: 'PICKED_UP' } }));
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PICKED_UP');
  });

  it('marking a parcel received leaves one marked returned in the meantime', async () => {
    const o = await pickupOrder();
    await prisma.order.update({ where: { id: o.id }, data: { fulfilment: 'POST', postService: 'NOVA_POST', status: 'SENT', trackingNumber: '20450000999999' } });
    const cookie = await ownerCookie();
    const [r] = await whileLocked('Order', o.id, () => [call('POST', `/admin/orders/${o.id}/received`, {}, cookie)], (tx) => tx.order.update({ where: { id: o.id }, data: { status: 'RETURNED' } }));
    expect(r.status).toBe(409);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('RETURNED');
  });
});

describe('changing a booking or order', () => {
  it('sends queued messages only once the change is committed', async () => {
    const [a] = await costumeIds();
    const { token } = await book(day(3), [a]);
    const { id } = await prisma.booking.findUniqueOrThrow({ where: { accessToken: token } });
    const cancelQuietly = (fail: boolean) =>
      changeBooking(id, async (b, tx, out) => {
        await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELED' } });
        out.customer('MT-05', contactOf(b), 'test');
        expect((await messages('MT-05')).length).toBe(0);
        if (fail) throw new Error('rolled back');
      });

    await expect(cancelQuietly(true)).rejects.toThrow('rolled back');
    expect((await prisma.booking.findUniqueOrThrow({ where: { id } })).status).toBe('AWAITING_PAYMENT');
    expect((await messages('MT-05')).length).toBe(0);

    await cancelQuietly(false);
    expect((await messages('MT-05')).length).toBe(1);
  });
});
