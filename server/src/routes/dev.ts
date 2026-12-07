import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { encodeCallback } from '../integrations/payments/mockPlata.js';
import { handlePaymentCallback } from '../services/payments.js';
import { payments } from '../integrations/payments/index.js';
import { runAllJobs } from '../jobs/scheduler.js';
import { processDueRefunds } from '../services/refunds.js';

/**
 * Development-only routes (not registered in production):
 * - the mock bank behind the C-06 payment page;
 * - the message outbox (every email the shop "sent", including sign-in codes);
 * - the mock post service, to move parcels along.
 */
export async function devRoutes(app: FastifyInstance) {
  app.post('/plata/pay', async (req) => {
    const b = z.object({ paymentId: z.string(), outcome: z.enum(['success', 'failure']).default('success') }).parse(req.body);
    if (payments.name !== 'mock-plata') throw badRequest('The mock bank works only with PAYMENT_PROVIDER=mock-plata');
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: b.paymentId } });
    // Exactly what monobank would POST to webHookUrl
    const cb = encodeCallback({
      invoiceId: `mock_${randomUUID()}`,
      reference: p.id,
      status: b.outcome,
      amount: p.amount,
      ccy: 980,
      paymentInfo: { paymentMethod: 'pan' },
    });
    await handlePaymentCallback(await payments.parseCallback(cb.body, cb.signature));
    void processDueRefunds();
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    return { status: after.status };
  });

  app.get('/messages', async () => prisma.message.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }));

  app.get('/parcels', async () => prisma.mockParcel.findMany({ orderBy: { updatedAt: 'desc' } }));

  app.post('/parcels/:ttn', async (req) => {
    const { ttn } = req.params as { ttn: string };
    const { state } = z.object({ state: z.enum(['IN_TRANSIT', 'AT_BRANCH', 'RECEIVED', 'RETURNING', 'RETURNED']) }).parse(req.body);
    await prisma.mockParcel.update({ where: { trackingNumber: ttn }, data: { state } });
    await runAllJobs();
    return { ok: true };
  });

  app.post('/run-jobs', async () => {
    await runAllJobs();
    return { ok: true };
  });
}
