/**
 * Paying for a hold: the provider’s wire format, hosted invoices, hold expiry and late payment.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import { expireHolds, handlePaymentCallback, withdrawDeadInvoices } from '../src/services/payments.js';
import { payments } from '../src/integrations/payments/index.js';
import { bank, encodeCallback } from '../src/integrations/payments/mockPlata.js';
import { setupFlows, app, day, call, messages, pay, costumeIds, book } from './harness.js';

setupFlows();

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
