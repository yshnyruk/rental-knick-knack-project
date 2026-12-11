/**
 * Facts the screens are given by the server.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { setupFlows, day, call, ownerCookie, pay, costumeIds, book } from './harness.js';

setupFlows();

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
