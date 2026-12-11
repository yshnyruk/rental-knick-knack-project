import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { bank } from '../integrations/payments/mockPlata.js';
import { BankRefusal } from '../integrations/payments/fakeBank.js';
import { config } from '../config.js';
import { handlePaymentCallback } from '../services/payments.js';
import { payments } from '../integrations/payments/index.js';
import { runAllJobs } from '../jobs/scheduler.js';

/**
 * Development-only routes (not registered in production):
 * - the mock bank behind the C-06 payment page;
 * - the message outbox (every email the shop "sent", including sign-in codes);
 */
export async function devRoutes(app: FastifyInstance) {
  const onlyMockBank = () => {
    if (payments.name !== 'mock-plata') throw badRequest('The mock bank works only with PAYMENT_PROVIDER=mock-plata');
  };
  const refused = (e: unknown): never => {
    if (e instanceof BankRefusal) throw badRequest(e.message);
    throw e;
  };
  /** The bank's callback reaching the shop, as monobank's POST to webHookUrl would. */
  const deliver = async (callback: { body: Buffer; signature: string } | null) => {
    if (callback) await handlePaymentCallback(await payments.parseCallback(callback.body, callback.signature));
  };
  const scenario = z.enum(['pay', 'decline', 'processing', 'pay-lost-callback']);

  // The mock bank's hosted page (web /dev/bank/:invoice) and its controls.
  app.get('/bank', async () => {
    onlyMockBank();
    return { refundMode: bank.refundMode, invoices: bank.recentInvoices() };
  });

  app.get('/bank/invoices/:id', async (req) => {
    onlyMockBank();
    try {
      return bank.invoice((req.params as { id: string }).id);
    } catch (e) {
      return refused(e);
    }
  });

  app.post('/bank/invoices/:id/act', async (req) => {
    onlyMockBank();
    const id = (req.params as { id: string }).id;
    const { scenario: s } = z.object({ scenario }).parse(req.body);
    try {
      const r = bank.act(id, s);
      await deliver(r.callback);
      return { resultUrl: r.resultUrl };
    } catch (e) {
      return refused(e);
    }
  });

  /** A 3-D Secure payment that was left processing ends. */
  app.post('/bank/invoices/:id/finish', async (req) => {
    onlyMockBank();
    const { outcome } = z.object({ outcome: z.enum(['pay', 'decline']) }).parse(req.body);
    try {
      await deliver(bank.finishProcessing((req.params as { id: string }).id, outcome).callback);
      return { ok: true };
    } catch (e) {
      return refused(e);
    }
  });

  app.post('/bank/refunds', async (req) => {
    onlyMockBank();
    const b = z.object({ mode: z.enum(['ok', 'declined', 'processing']).optional(), settle: z.enum(['success', 'failure']).optional() }).parse(req.body);
    if (b.mode) bank.setRefundMode(b.mode);
    if (b.settle) bank.settleRefunds(b.settle);
    return { refundMode: bank.refundMode };
  });

  /** For tests and scripts: the customer of this payment acts on the bank page (its invoice is made if there is none). */
  app.post('/bank/pay', async (req) => {
    onlyMockBank();
    const b = z.object({ paymentId: z.string(), scenario: scenario.default('pay') }).parse(req.body);
    let p = await prisma.payment.findUniqueOrThrow({ where: { id: b.paymentId } });
    if (!p.providerRef) {
      const providerRef = bank.openInvoice({ reference: p.id, amount: p.amount, redirectUrl: `${config.publicUrl}/pay/${p.id}?returned=1` });
      p = await prisma.payment.update({ where: { id: p.id }, data: { providerRef } });
    }
    try {
      await deliver(bank.act(p.providerRef!, b.scenario).callback);
    } catch (e) {
      return refused(e);
    }
    return { status: (await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status };
  });

  app.get('/messages', async () => prisma.message.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }));

  app.post('/run-jobs', async () => {
    await runAllJobs();
    return { ok: true };
  });
}
