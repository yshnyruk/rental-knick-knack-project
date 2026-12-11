/**
 * Colliding actions on one booking or order, and the one way to change them.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '../src/db.js';
import { markNoShows } from '../src/services/bookings.js';
import { cancelUncollectedPickups } from '../src/services/orders.js';
import { expireHolds } from '../src/services/payments.js';
import { changeBooking } from '../src/services/changes.js';
import { contactOf } from '../src/services/customers.js';
import { setupFlows, day, call, ownerCookie, messages, pay, costumeIds, book } from './harness.js';

setupFlows();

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
