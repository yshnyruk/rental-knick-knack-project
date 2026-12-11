/**
 * Refunds: sent once, retried, flagged, and closed with what they pay for.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { payments } from '../src/integrations/payments/index.js';
import { bank } from '../src/integrations/payments/mockPlata.js';
import { setupFlows, day, call, ownerCookie, pay, costumeIds, book } from './harness.js';

setupFlows();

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
