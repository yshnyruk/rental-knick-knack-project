import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { badRequest, conflict, forbidden } from '../lib/errors.js';
import { createBooking, cancelBookingLines, setPlannedTimes, swapCostume, takenOn } from '../services/bookings.js';
import { cancelOrder, createOrder, quote } from '../services/orders.js';
import { loadBooking, loadOrder } from '../services/changes.js';
import { requestReturn, returnEligibility } from '../services/returns.js';
import { checkoutInfo, handlePaymentCallback, startCheckout } from '../services/payments.js';
import { payments } from '../integrations/payments/index.js';
import { ownedBy } from '../services/customers.js';
import { savePhoto } from '../integrations/storage/local.js';
import { costumeOut } from './serialize.js';
import { bookingView, orderView } from './views.js';
import { activeQty, orderTotal } from '../domain/orderMoney.js';
import { requireCustomer } from '../app.js';
import type { Activity } from '../../../shared/wire.js';

const customerSchema = z.object({ name: z.string(), phone: z.string(), email: z.string().nullish() });
// Website checkouts need an email: it is the only way the shop sends the link and updates (FR-21).
// Owner-entered bookings (admin.ts) keep it optional.
function requireEmail<T extends { email?: string | null }>(c: T): T {
  if (!c.email?.trim()) throw badRequest('Введіть email — на нього надішлемо посилання', { field: 'email' });
  return c;
}
const sessionCustomer = (req: FastifyRequest) => (req.session?.role === 'CUSTOMER' ? req.session.customerId : null);

export async function customerRoutes(app: FastifyInstance) {
  // ---------- bookings ----------
  app.post('/bookings', { config: { guard: 'checkout' } }, async (req) => {
    const b = z.object({ date: z.string(), costumeIds: z.array(z.string()).min(1).max(20), customer: customerSchema }).parse(req.body);
    requireEmail(b.customer);
    const r = await createBooking({ ...b, sessionCustomerId: sessionCustomer(req), source: 'WEBSITE' });
    return { token: r.booking.accessToken, paymentId: r.paymentId };
  });

  app.get('/bookings/:token', async (req) => {
    const { token } = req.params as { token: string };
    return bookingView(await loadBooking(prisma, { accessToken: token }));
  });

  app.post('/bookings/:token/cancel', { config: { guard: 'secretAddress' } }, async (req) => {
    const { token } = req.params as { token: string };
    const { lineIds } = z.object({ lineIds: z.union([z.literal('ALL'), z.array(z.string()).min(1)]) }).parse(req.body);
    const b = await loadBooking(prisma, { accessToken: token });
    const r = await cancelBookingLines(b.id, lineIds, { actor: 'CUSTOMER' });
    return r;
  });

  app.get('/bookings/:token/swap-options', async (req) => {
    const { token } = req.params as { token: string };
    const b = await loadBooking(prisma, { accessToken: token });
    const taken = await takenOn(b.date);
    const rows = await prisma.costume.findMany({ where: { status: 'SHOWN' }, include: { photos: true, pieces: true }, orderBy: { createdAt: 'asc' } });
    return { costumes: rows.filter((c) => !taken.has(c.id)).map((c) => costumeOut(c, { free: true })) };
  });

  app.post('/bookings/:token/swap', { config: { guard: 'secretAddress' } }, async (req) => {
    const { token } = req.params as { token: string };
    const { lineId, costumeId } = z.object({ lineId: z.string(), costumeId: z.string() }).parse(req.body);
    const b = await loadBooking(prisma, { accessToken: token });
    return bookingView(await swapCostume(b.id, lineId, costumeId, 'CUSTOMER'));
  });

  app.post('/bookings/:token/times', { config: { guard: 'secretAddress' } }, async (req) => {
    const { token } = req.params as { token: string };
    const t = z.object({ pickup: z.string().max(40).nullable(), return: z.string().max(40).nullable() }).parse(req.body);
    const b = await loadBooking(prisma, { accessToken: token });
    await setPlannedTimes(b.id, t.pickup, t.return);
    return { ok: true };
  });

  // ---------- orders ----------
  const lineSchema = z.object({ itemId: z.string(), quantity: z.number().int().min(1).max(99) });
  const postService = z.enum(['NOVA_POST', 'UKRPOSHTA', 'MEEST']).nullish();

  app.post('/orders/quote', { config: { guard: 'readOnly' } }, async (req) => {
    const q = z.object({ lines: z.array(lineSchema).min(1).max(50), fulfilment: z.enum(['PICKUP', 'POST']), postService }).parse(req.body);
    const r = await quote(prisma, q);
    return {
      itemsTotal: r.itemsTotal,
      weightGrams: r.weightGrams,
      deliveryCharge: r.deliveryCharge,
      total: r.total,
      codPrepayment: r.codPrepayment,
      lines: r.lines.map((l) => ({ itemId: l.item.id, available: l.item.stock, price: l.item.price })),
    };
  });

  app.post('/orders', { config: { guard: 'checkout' } }, async (req) => {
    const b = z
      .object({
        lines: z.array(lineSchema).min(1).max(50),
        fulfilment: z.enum(['PICKUP', 'POST']),
        postService,
        paymentMethod: z.enum(['ONLINE', 'CASH_ON_PICKUP', 'CASH_ON_DELIVERY']),
        city: z.string().max(100).optional(),
        branch: z.string().max(200).optional(),
        recipientName: z.string().max(100).optional(),
        recipientPhone: z.string().max(30).optional(),
        customer: customerSchema,
      })
      .parse(req.body);
    requireEmail(b.customer);
    const r = await createOrder({ ...b, sessionCustomerId: sessionCustomer(req) });
    return { token: r.order.accessToken, paymentId: r.paymentId, number: r.order.number };
  });

  app.get('/orders/:token', async (req) => {
    const { token } = req.params as { token: string };
    return orderView(await loadOrder(prisma, { accessToken: token }));
  });

  app.post('/orders/:token/cancel', { config: { guard: 'secretAddress' } }, async (req) => {
    const { token } = req.params as { token: string };
    const { lines } = z.object({ lines: z.union([z.literal('ALL'), z.record(z.string(), z.number().int().min(0))]) }).parse(req.body);
    const o = await loadOrder(prisma, { accessToken: token });
    const r = await cancelOrder(o.id, lines, { actor: 'CUSTOMER' });
    return r;
  });

  // ---------- returns (C-17) ----------
  app.get('/orders/:token/return', async (req) => {
    const { token } = req.params as { token: string };
    const o = await loadOrder(prisma, { accessToken: token });
    return { eligibility: await returnEligibility(o), order: await orderView(o) };
  });

  // Only for an order that can be returned right now, and capped per order, so a stranger can't fill the disk.
  app.post('/orders/:token/return-photos', { config: { guard: 'returnPhoto' } }, async (req) => {
    const { token } = req.params as { token: string };
    const el = await returnEligibility(await loadOrder(prisma, { accessToken: token }));
    if (!el.ok) throw conflict(el.why, 'Зараз повернення недоступне.');
    const file = await req.file();
    if (!file) throw forbidden('Немає файлу');
    return { path: await savePhoto(await file.toBuffer(), 'returns') };
  });

  app.post('/orders/:token/returns', { config: { guard: 'secretAddress' } }, async (req) => {
    const { token } = req.params as { token: string };
    const b = z
      .object({
        lines: z.array(z.object({ orderLineId: z.string(), quantity: z.number().int().min(0) })),
        reason: z.enum(['DID_NOT_FIT', 'DAMAGED', 'NOT_AS_DESCRIBED', 'OTHER']),
        comment: z.string().max(1000).optional(),
        // Only photos uploaded for a return, never catalogue photos or arbitrary paths.
        photoPaths: z.array(z.string().regex(/^\/uploads\/returns\/[0-9a-f-]{36}\.(jpg|png|webp|heic)$/)).max(6).optional(),
        returnMethod: z.enum(['POST', 'IN_PERSON']),
        postService,
        cashRefundMethod: z.enum(['CARD_TRANSFER', 'CASH']).nullish(),
        cardNumber: z.string().max(30).nullish(),
      })
      .parse(req.body);
    const rr = await requestReturn(token, b);
    return { id: rr.id };
  });

  // ---------- payments (C-06) ----------
  app.get('/payments/:id', async (req) =>
    checkoutInfo((req.params as { id: string }).id, { sync: (req.query as { sync?: string }).sync === '1' }),
  );

  app.post('/payments/:id/checkout', { config: { guard: 'secretAddress' } }, async (req) => startCheckout((req.params as { id: string }).id));

  // Provider callback. Its signature covers the exact bytes, so this route alone gets the body unparsed.
  await app.register(async (raw) => {
    raw.removeContentTypeParser('application/json');
    raw.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    raw.post('/payments/callback', { config: { guard: 'signature' } }, async (req) => {
      let result;
      try {
        result = await payments.parseCallback(req.body as Buffer, String(req.headers['x-sign'] ?? ''));
      } catch (e) {
        req.log.warn({ err: e }, 'rejected payment callback');
        throw badRequest('Invalid payment callback');
      }
      await handlePaymentCallback(result);
      return { ok: true };
    });
  });

  // ---------- account (C-19, C-20) ----------
  app.get('/me/activity', { preHandler: requireCustomer }, async (req): Promise<Activity<Date>> => {
    const mine = await ownedBy(req.session!.customerId!);
    const [bookings, orders] = await Promise.all([
      prisma.booking.findMany({
        where: { ...mine, status: { not: 'AWAITING_PAYMENT' } },
        include: { costumes: { include: { costume: true } } },
        orderBy: { date: 'desc' },
      }),
      prisma.order.findMany({ where: { ...mine, status: { not: 'AWAITING_PAYMENT' } }, include: { lines: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      bookings: bookings.map((b) => ({
        token: b.accessToken,
        date: b.date,
        status: b.status,
        costumes: b.costumes.filter((l) => l.status === 'BOOKED' || b.status === 'CANCELED').map((l) => l.costume.name),
      })),
      orders: orders.map((o) => ({
        token: o.accessToken,
        number: o.number,
        status: o.status,
        fulfilment: o.fulfilment,
        createdAt: o.createdAt,
        items: o.lines.filter((l) => activeQty(l) > 0).map((l) => l.name),
        total: orderTotal(o),
      })),
    };
  });
}
