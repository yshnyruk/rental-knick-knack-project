import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { uah } from '../lib/money.js';
import { day, isIsoDate, maxBookingIso, now, todayIso } from '../lib/time.js';
import { requireOwner, signOut } from './session.js';
import { endAllOwnerSessions, markSeen } from '../services/sessions.js';
import {
  cancelBookingLines,
  createBooking,
  markFinished,
  markPickedUp,
  replaceBookingLink,
  swapCostume,
  takeOutOfRental,
  takenOn,
  upcomingLinesFor,
} from '../services/bookings.js';
import { cancelOrder, markCollected, markParcelReturned, markReceived, markSent, replaceOrderLink } from '../services/orders.js';
import { bookingLink, orderLink } from '../services/messages.js';
import { loadBooking, loadOrder } from '../services/changes.js';
import { decideReturn, markCashReturned, markItemsReceived, returnWindowEnd, revealCard } from '../services/returns.js';
import { markReturnedPersonally } from '../services/refunds.js';
import { recount } from '../services/stock.js';
import { historyOf } from '../services/history.js';
import { getSettings } from '../services/settings.js';
import { deletePhoto, savePhoto } from '../integrations/storage/local.js';
import { contactOf } from '../services/customers.js';
import { costumeOut, itemOut, photoUrls, shopOut } from './serialize.js';
import { bookingView, orderView } from './views.js';
import { ratesProblem } from '../domain/deliveryRates.js';
import { activeQty, itemsTotal, orderTotal, returnedState, returnRefund } from '../domain/orderMoney.js';
import type { OwnerBooking, OwnerBookingRow, OwnerOrder, OwnerOrderRow, Payments, ReturnDetail, ReturnRow } from '../../../shared/wire.js';

const MAX_PHOTOS = 6;
const hryvnias = z.number().min(0).max(1_000_000);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireOwner);

  app.post('/sign-out-everywhere', async (req, reply) => {
    await endAllOwnerSessions();
    await signOut(req, reply);
    return { ok: true };
  });

  // ---------- O-02 Today ----------
  app.get('/today', async (req) => {
    const today = todayIso();
    const lastSeen = req.caller!.lastSeenAt ?? new Date(0);
    const [pickups, returnsDue, pickupOrders, postOrders, requests, flagged, manual, newBookings, newOrders] = await Promise.all([
      prisma.booking.findMany({ where: { date: today, status: 'BOOKED' }, include: { costumes: { where: { status: 'BOOKED' }, include: { costume: true } } } }),
      prisma.booking.findMany({ where: { status: 'PICKED_UP', date: { lt: today } }, orderBy: { date: 'asc' } }),
      prisma.order.findMany({ where: { status: 'PLACED', fulfilment: 'PICKUP' }, orderBy: { pickupDeadline: 'asc' } }),
      prisma.order.groupBy({ by: ['postService'], where: { status: 'PLACED', fulfilment: 'POST' }, _count: true }),
      prisma.returnRequest.count({ where: { status: 'REQUESTED' } }),
      prisma.refund.count({ where: { status: 'FLAGGED' } }),
      prisma.refund.count({ where: { status: 'PENDING', manual: true } }),
      prisma.booking.count({ where: { createdAt: { gt: lastSeen }, status: { not: 'AWAITING_PAYMENT' } } }),
      prisma.order.count({ where: { createdAt: { gt: lastSeen }, status: { not: 'AWAITING_PAYMENT' } } }),
    ]);
    const settings = await getSettings(prisma);
    return {
      today,
      pickupTime: settings.pickupTime,
      returnTime: settings.returnTime,
      alerts: { flaggedRefunds: flagged, manualRefunds: manual },
      pickups: pickups.map((b) => ({ id: b.id, name: b.contactName, costumes: b.costumes.map((l) => l.costume.name) })),
      returnsDue: returnsDue.map((b) => ({ id: b.id, name: b.contactName, date: b.date })),
      pickupOrders: pickupOrders.map((o) => ({ id: o.id, number: o.number, deadline: o.pickupDeadline })),
      postToSend: postOrders.map((g) => ({ service: g.postService, count: g._count })),
      returnRequests: requests,
      newSinceLastVisit: { bookings: newBookings, orders: newOrders },
    };
  });

  app.post('/today/seen', async (req) => {
    await markSeen(req.caller!.sessionId);
    return { ok: true };
  });

  // ---------- O-03 Bookings ----------
  app.get('/bookings', async (req) => {
    const q = z.object({ date: z.string().optional(), status: z.string().optional() }).parse(req.query);
    const where: Prisma.BookingWhereInput = { status: { not: 'AWAITING_PAYMENT' } };
    if (q.date) where.date = q.date;
    if (q.status === 'AWAITING_PAYMENT') where.status = 'AWAITING_PAYMENT';
    else if (q.status) where.status = q.status as never;
    if (q.date && !q.status) delete where.status; // show everything for one day, unpaid included
    const rows = await prisma.booking.findMany({
      where,
      include: { costumes: { include: { costume: true } }, payments: true },
      orderBy: [{ date: q.date ? 'asc' : 'desc' }, { createdAt: 'asc' }],
      take: 300,
    });
    return rows.map((b): OwnerBookingRow => ({
      id: b.id,
      date: b.date,
      status: b.status,
      feePaidBy: b.feePaidBy,
      name: b.contactName,
      phone: b.contactPhone,
      costumes: b.costumes.filter((l) => l.status === 'BOOKED' || b.status === 'CANCELED' || b.status === 'NO_SHOW').map((l) => l.costume.name),
      plannedPickupSlot: b.plannedPickupSlot,
    }));
  });

  /** Date strip: bookings per day */
  app.get('/bookings/days', async (req) => {
    const q = z.object({ from: z.string(), to: z.string() }).parse(req.query);
    const g = await prisma.booking.groupBy({
      by: ['date'],
      where: { date: { gte: q.from, lte: q.to }, status: { in: ['BOOKED', 'PICKED_UP', 'FINISHED', 'AWAITING_PAYMENT'] } },
      _count: true,
    });
    return Object.fromEntries(g.map((x) => [x.date, x._count]));
  });

  // ---------- O-04 Occupancy ----------
  app.get('/occupancy', async (req) => {
    const { month, costumeId } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), costumeId: z.string().optional() }).parse(req.query);
    const start = day(`${month}-01`);
    const from = start.toISODate()!;
    const to = start.endOf('month').toISODate()!;
    const total = await prisma.costume.count({ where: { status: { not: 'TAKEN_OUT' } } });
    const locks = await prisma.costumeDayLock.groupBy({ by: ['date'], where: { date: { gte: from, lte: to }, costumeId }, _count: true });
    return { from, to, total: costumeId ? 1 : total, days: Object.fromEntries(locks.map((l) => [l.date, l._count])) };
  });

  app.get('/occupancy/day', async (req) => {
    const { date } = z.object({ date: z.string() }).parse(req.query);
    const costumes = await prisma.costume.findMany({ where: { status: { not: 'TAKEN_OUT' } }, orderBy: { name: 'asc' } });
    const locks = await prisma.costumeDayLock.findMany({
      where: { date },
      include: { bookingCostume: { include: { booking: true } } },
    });
    const by = new Map(locks.map((l) => [l.costumeId, l.bookingCostume.booking]));
    return costumes.map((c) => {
      const b = by.get(c.id);
      return { id: c.id, name: c.name, status: c.status, booking: b ? { id: b.id, name: b.contactName, status: b.status } : null };
    });
  });

  // ---------- O-05 Booking ----------
  app.get('/bookings/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = await loadBooking(prisma, { id });
    const [view, history, refunds] = await Promise.all([
      bookingView(b),
      historyOf(prisma, 'BOOKING', id),
      prisma.refund.findMany({ where: { bookingId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { ...view, customer: contactOf(b), id: b.id, link: bookingLink(b.accessToken), history, refunds } satisfies OwnerBooking<Date>;
  });

  app.post('/bookings/:id/picked-up', async (req) => {
    await markPickedUp((req.params as { id: string }).id);
    return { ok: true };
  });
  app.post('/bookings/:id/finished', async (req) => {
    await markFinished((req.params as { id: string }).id);
    return { ok: true };
  });
  app.post('/bookings/:id/cancel', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ lineIds: z.union([z.literal('ALL'), z.array(z.string()).min(1)]), refund: z.boolean(), reason: z.string().max(300).optional() }).parse(req.body);
    const r = await cancelBookingLines(id, b.lineIds, { actor: 'OWNER', refundOverride: b.refund, reason: b.reason });
    return r;
  });
  /** The old guest link stops working; the owner sends the new one. */
  app.post('/bookings/:id/new-link', async (req) => ({ link: await replaceBookingLink((req.params as { id: string }).id) }));
  app.post('/bookings/:id/swap', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ lineId: z.string(), costumeId: z.string() }).parse(req.body);
    await swapCostume(id, b.lineId, b.costumeId, 'OWNER');
    return { ok: true };
  });

  // ---------- O-06 New booking ----------
  app.get('/availability', async (req) => {
    const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query);
    const start = day(`${month}-01`);
    const total = await prisma.costume.count({ where: { status: 'SHOWN' } });
    const shownIds = (await prisma.costume.findMany({ where: { status: 'SHOWN' }, select: { id: true } })).map((c) => c.id);
    const locks = await prisma.costumeDayLock.groupBy({
      by: ['date'],
      where: { date: { gte: start.toISODate()!, lte: start.endOf('month').toISODate()! }, costumeId: { in: shownIds } },
      _count: true,
    });
    const taken = Object.fromEntries(locks.map((l) => [l.date, l._count]));
    return { total, taken, today: todayIso(), maxDate: maxBookingIso() };
  });

  app.get('/free-costumes', async (req) => {
    const { date } = z.object({ date: z.string() }).parse(req.query);
    if (!isIsoDate(date)) throw badRequest('Невірна дата');
    const taken = await takenOn(date);
    const rows = await prisma.costume.findMany({ where: { status: 'SHOWN' }, include: { photos: true }, orderBy: { name: 'asc' } });
    return rows.filter((c) => !taken.has(c.id)).map((c) => costumeOut(c, { free: true }));
  });

  app.post('/bookings', async (req) => {
    const b = z
      .object({
        date: z.string(),
        costumeIds: z.array(z.string()).min(1),
        customer: z.object({ name: z.string(), phone: z.string(), email: z.string().nullish() }),
        markPaid: z.boolean(),
      })
      .parse(req.body);
    const r = await createBooking({ date: b.date, costumeIds: b.costumeIds, customer: b.customer, source: 'OWNER', ownerMarkedPaid: b.markPaid });
    return { id: r.booking.id, status: r.booking.status, holdExpiresAt: r.booking.holdExpiresAt, link: bookingLink(r.booking.accessToken) };
  });

  // ---------- O-07/O-08 Orders ----------
  app.get('/orders', async (req) => {
    const q = z.object({ fulfilment: z.enum(['PICKUP', 'POST']).optional(), status: z.string().optional() }).parse(req.query);
    const where: Prisma.OrderWhereInput = { fulfilment: q.fulfilment, status: q.status ? (q.status as never) : { not: 'AWAITING_PAYMENT' } };
    const rows = await prisma.order.findMany({ where, include: { lines: true }, orderBy: { createdAt: 'desc' }, take: 300 });
    const counts = await prisma.order.groupBy({ by: ['fulfilment'], where: { status: 'PLACED' }, _count: true });
    return {
      counts: Object.fromEntries(counts.map((c) => [c.fulfilment, c._count])),
      orders: rows.map((o): OwnerOrderRow<Date> => ({
        id: o.id,
        number: o.number,
        status: o.status,
        fulfilment: o.fulfilment,
        postService: o.postService,
        paymentMethod: o.paymentMethod,
        name: o.contactName,
        phone: o.contactPhone,
        items: o.lines.filter((l) => activeQty(l) > 0).map((l) => (activeQty(l) > 1 ? `${l.name} × ${activeQty(l)}` : l.name)),
        total: orderTotal(o),
        createdAt: o.createdAt,
        pickupDeadline: o.pickupDeadline,
        trackingNumber: o.trackingNumber,
      })),
    };
  });

  app.get('/orders/:id', async (req) => {
    const { id } = req.params as { id: string };
    const o = await loadOrder(prisma, { id });
    const [view, history] = await Promise.all([orderView(o), historyOf(prisma, 'ORDER', id)]);
    const payments = await prisma.payment.findMany({ where: { orderId: id, status: 'PAID' } });
    return { ...view, customer: contactOf(o), link: orderLink(o.accessToken), recipientName: o.recipientName, recipientPhone: o.recipientPhone, id: o.id, history, payments: payments.map((p) => ({ kind: p.kind, amount: p.amount, method: p.method, kept: p.kept, paidAt: p.paidAt })) } satisfies OwnerOrder<Date>;
  });

  app.post('/orders/:id/new-link', async (req) => ({ link: await replaceOrderLink((req.params as { id: string }).id) }));
  app.post('/orders/:id/collected', async (req) => {
    await markCollected((req.params as { id: string }).id);
    return { ok: true };
  });
  app.post('/orders/:id/sent', async (req) => {
    const { trackingNumber } = z.object({ trackingNumber: z.string() }).parse(req.body);
    await markSent((req.params as { id: string }).id, trackingNumber);
    return { ok: true };
  });
  app.post('/orders/:id/received', async (req) => {
    await markReceived((req.params as { id: string }).id);
    return { ok: true };
  });
  app.post('/orders/:id/parcel-returned', async (req) => {
    await markParcelReturned((req.params as { id: string }).id);
    return { ok: true };
  });
  /** FR-50: cancel and refund when the stock count was wrong */
  app.post('/orders/:id/cancel', async (req) => {
    const { reason } = z.object({ reason: z.string().trim().min(1).max(300) }).parse(req.body);
    const r = await cancelOrder((req.params as { id: string }).id, 'ALL', { actor: 'OWNER', reason, stockWasWrong: true });
    return r;
  });

  // ---------- O-09 Returns ----------
  app.get('/returns', async (req) => {
    const { status } = z.object({ status: z.string().optional() }).parse(req.query);
    const groups: Record<string, Prisma.ReturnRequestWhereInput> = {
      new: { status: 'REQUESTED' },
      approved: { status: { in: ['APPROVED', 'ITEMS_RECEIVED'] } },
      done: { status: { in: ['REFUNDED', 'REJECTED'] } },
    };
    const rows = await prisma.returnRequest.findMany({
      where: status ? groups[status] : undefined,
      include: { order: true, lines: { include: { orderLine: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const counts = await prisma.returnRequest.groupBy({ by: ['status'], _count: true });
    return {
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      returns: rows.map((r): ReturnRow<Date> => ({
        id: r.id,
        status: r.status,
        orderNumber: r.order.number,
        name: r.order.contactName,
        items: r.lines.map((l) => (l.quantity > 1 ? `${l.orderLine.name} × ${l.quantity}` : l.orderLine.name)),
        amount: returnRefund(r.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.orderLine.unitPrice }))),
        createdAt: r.createdAt,
      })),
    };
  });

  app.get('/returns/:id', async (req): Promise<ReturnDetail<Date>> => {
    const { id } = req.params as { id: string };
    const r = await prisma.returnRequest.findUnique({
      where: { id },
      include: { order: true, lines: { include: { orderLine: true } }, refunds: true },
    });
    if (!r) throw notFound();
    return {
      id: r.id,
      status: r.status,
      reason: r.reason,
      comment: r.comment,
      photos: r.photoPaths,
      returnMethod: r.returnMethod,
      postService: r.postService,
      cashRefundMethod: r.cashRefundMethod,
      // shown to the owner only, erased once the money is returned
      cardNumber: revealCard(r.cardNumberEnc),
      cardLast4: r.cardLast4,
      rejectionReason: r.rejectionReason,
      returnedHow: r.returnedHow,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
      itemsReceivedAt: r.itemsReceivedAt,
      refundedAt: r.refundedAt,
      order: {
        id: r.order.id,
        number: r.order.number,
        paymentMethod: r.order.paymentMethod,
        receivedAt: r.order.receivedAt,
        customer: { name: r.order.contactName, phone: r.order.contactPhone },
      },
      lines: r.lines.map((l) => ({ name: l.orderLine.name, quantity: l.quantity, ordered: l.orderLine.quantity, unitPrice: l.orderLine.unitPrice })),
      amount: returnRefund(r.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.orderLine.unitPrice }))),
      returnUntil: returnWindowEnd(r.order)?.toISODate() ?? null,
      refunds: r.refunds.map((x) => ({ id: x.id, status: x.status, amount: x.amount })),
      history: await historyOf(prisma, 'RETURN', id),
    };
  });

  app.post('/returns/:id/approve', async (req) => {
    await decideReturn((req.params as { id: string }).id, true);
    return { ok: true };
  });
  app.post('/returns/:id/reject', async (req) => {
    const { reason } = z.object({ reason: z.string() }).parse(req.body);
    await decideReturn((req.params as { id: string }).id, false, reason);
    return { ok: true };
  });
  app.post('/returns/:id/received', async (req) => {
    await markItemsReceived((req.params as { id: string }).id);
    return { ok: true };
  });
  app.post('/returns/:id/cash-returned', async (req) => {
    const { how } = z.object({ how: z.enum(['CASH', 'CARD_TRANSFER']) }).parse(req.body);
    await markCashReturned((req.params as { id: string }).id, how);
    return { ok: true };
  });

  // ---------- O-10 Payments ----------
  app.get('/payments', async (): Promise<Payments<Date>> => {
    const refundInclude = { booking: true, order: true } as const;
    const [attention, auto, recent] = await Promise.all([
      prisma.refund.findMany({ where: { OR: [{ status: 'FLAGGED' }, { status: 'PENDING', manual: true }] }, include: refundInclude, orderBy: { createdAt: 'asc' } }),
      prisma.refund.findMany({ where: { reason: 'LATE_PAYMENT' }, include: refundInclude, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.payment.findMany({
        where: { status: { in: ['PAID', 'PENDING'] } },
        include: { booking: true, order: true, refunds: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    const who = (r: { booking: Parameters<typeof contactOf>[0] | null; order: Parameters<typeof contactOf>[0] | null }) => {
      const c = r.booking ?? r.order;
      return c && contactOf(c);
    };
    const cashPickup = await prisma.order.findMany({ where: { paymentMethod: 'CASH_ON_PICKUP', status: { in: ['PLACED', 'COLLECTED'] } }, include: { lines: true }, orderBy: { createdAt: 'desc' }, take: 20 });
    return {
      attention: attention.map((r) => ({ id: r.id, amount: r.amount, status: r.status, manual: r.manual, attempts: r.attempts, description: r.description, customer: who(r), createdAt: r.createdAt })),
      autoRefunded: auto.map((r) => ({ id: r.id, amount: r.amount, status: r.status, description: r.description, customer: who(r), createdAt: r.createdAt })),
      payments: [
        ...recent.map((p) => ({
          id: p.id,
          kind: p.kind,
          amount: p.amount,
          status: p.status,
          method: p.method,
          kept: p.kept,
          returned: returnedState(p.amount, p.refunds),
          bookingId: p.bookingId,
          bookingDate: p.booking?.date ?? null,
          orderId: p.orderId,
          orderNumber: p.order?.number ?? null,
          customer: (p.booking ?? p.order)?.contactName ?? '',
          createdAt: p.createdAt,
        })),
        ...cashPickup.map((o) => ({
          id: `cash-${o.id}`,
          kind: 'CASH' as const,
          amount: itemsTotal(o.lines),
          status: o.status === 'COLLECTED' ? ('PAID' as const) : ('PENDING' as const),
          method: null,
          kept: false,
          returned: null,
          bookingId: null,
          bookingDate: null,
          orderId: o.id,
          orderNumber: o.number,
          customer: o.contactName,
          createdAt: o.createdAt,
        })),
      ].sort((a, b) => +b.createdAt - +a.createdAt),
    };
  });

  app.post('/refunds/:id/returned-personally', async (req) => {
    await markReturnedPersonally((req.params as { id: string }).id);
    return { ok: true };
  });

  // ---------- O-11/O-12/O-13 Costumes ----------
  const costumeInclude = { photos: true, pieces: true, categories: { include: { category: true } }, damageNotes: { orderBy: { createdAt: 'desc' as const } } };

  app.get('/costumes', async () => {
    const rows = await prisma.costume.findMany({ include: costumeInclude, orderBy: { createdAt: 'asc' } });
    return rows.map((c) => costumeOut(c, { damageNotes: c.damageNotes.length }));
  });

  app.get('/costumes/:id', async (req) => {
    const c = await prisma.costume.findUnique({ where: { id: (req.params as { id: string }).id }, include: costumeInclude });
    if (!c) throw notFound();
    return costumeOut(c, { damageNotes: c.damageNotes.map((d) => ({ id: d.id, text: d.text, createdAt: d.createdAt })) });
  });

  const costumeBody = z
    .object({
      name: z.string().trim().min(1).max(100),
      description: z.string().max(2000).default(''),
      ageMin: z.number().int().min(0).max(18),
      ageMax: z.number().int().min(0).max(18),
      heightMin: z.number().int().min(40).max(200),
      heightMax: z.number().int().min(40).max(200),
      categoryIds: z.array(z.string()).default([]),
      pieces: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
      shown: z.boolean().default(true),
    })
    .refine((c) => c.ageMin <= c.ageMax, { message: 'Вік «від» має бути не більшим за «до»', path: ['ageMax'] })
    .refine((c) => c.heightMin <= c.heightMax, { message: 'Зріст «від» має бути не більшим за «до»', path: ['heightMax'] });

  async function checkCategories(ids: string[], set: 'COSTUME' | 'ITEM') {
    const n = await prisma.category.count({ where: { id: { in: ids }, set } });
    if (n !== ids.length) throw badRequest('Категорія з іншого набору');
  }

  app.post('/costumes', async (req) => {
    const b = costumeBody.parse(req.body);
    await checkCategories(b.categoryIds, 'COSTUME');
    const c = await prisma.costume.create({
      data: {
        name: b.name,
        description: b.description,
        ageMin: b.ageMin,
        ageMax: b.ageMax,
        heightMin: b.heightMin,
        heightMax: b.heightMax,
        status: b.shown ? 'SHOWN' : 'HIDDEN',
        pieces: { create: b.pieces.map((name, i) => ({ name, sortOrder: i })) },
        categories: { create: b.categoryIds.map((categoryId) => ({ categoryId })) },
      },
    });
    return { id: c.id };
  });

  app.put('/costumes/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = costumeBody.parse(req.body);
    await checkCategories(b.categoryIds, 'COSTUME');
    const cur = await prisma.costume.findUnique({ where: { id } });
    if (!cur) throw notFound();
    // Hiding only affects what customers see; existing bookings stay (BR-39). Taken-out stays taken out.
    const status = cur.status === 'TAKEN_OUT' ? 'TAKEN_OUT' : b.shown ? 'SHOWN' : 'HIDDEN';
    await prisma.$transaction([
      prisma.costumePiece.deleteMany({ where: { costumeId: id } }),
      prisma.costumeCategory.deleteMany({ where: { costumeId: id } }),
      prisma.costume.update({
        where: { id },
        data: {
          name: b.name,
          description: b.description,
          ageMin: b.ageMin,
          ageMax: b.ageMax,
          heightMin: b.heightMin,
          heightMax: b.heightMax,
          status,
          pieces: { create: b.pieces.map((name, i) => ({ name, sortOrder: i })) },
          categories: { create: b.categoryIds.map((categoryId) => ({ categoryId })) },
        },
      }),
    ]);
    return { ok: true };
  });

  app.post('/costumes/:id/damage-notes', async (req) => {
    const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
    const n = await prisma.damageNote.create({ data: { costumeId: (req.params as { id: string }).id, text } });
    return { id: n.id };
  });
  app.delete('/damage-notes/:id', async (req) => {
    await prisma.damageNote.delete({ where: { id: (req.params as { id: string }).id } });
    return { ok: true };
  });

  app.get('/costumes/:id/takeout', async (req) => {
    const { id } = req.params as { id: string };
    const c = await prisma.costume.findUnique({ where: { id } });
    if (!c) throw notFound();
    const lines = await upcomingLinesFor(id);
    return {
      costume: { id: c.id, name: c.name, status: c.status },
      bookings: lines.map((l) => ({
        bookingId: l.bookingId,
        lineId: l.id,
        date: l.booking.date,
        status: l.booking.status,
        feePaidBy: l.booking.feePaidBy,
        bookingFee: l.booking.bookingFee,
        name: l.booking.contactName,
        phone: l.booking.contactPhone,
      })),
    };
  });

  app.post('/costumes/:id/takeout', async (req) => {
    const lines = await takeOutOfRental((req.params as { id: string }).id);
    return { affected: lines.length };
  });

  // ---------- O-14 Items ----------
  const itemInclude = { photos: true, categories: { include: { category: true } } } as const;
  app.get('/items', async () => (await prisma.item.findMany({ include: itemInclude, orderBy: { createdAt: 'asc' } })).map(itemOut));
  app.get('/items/:id', async (req) => {
    const i = await prisma.item.findUnique({ where: { id: (req.params as { id: string }).id }, include: itemInclude });
    if (!i) throw notFound();
    return itemOut(i);
  });

  const itemBody = z.object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(2000).default(''),
    price: hryvnias,
    unit: z.string().max(20).nullish(),
    // Every knick-knack must have a weight (BR-50)
    weightKg: z
      .number({ error: (iss) => (iss.input === undefined ? 'Вкажіть вагу — без неї виріб не зберегти' : undefined) })
      .positive('Вкажіть вагу — без неї виріб не зберегти')
      .max(30),
    returnable: z.boolean(),
    stock: z.number().int().min(0).max(100000),
    /** Updates only: the count the editor was opened with (see services/stock.ts). */
    stockSeen: z.number().int().min(0).optional(),
    categoryIds: z.array(z.string()).default([]),
    shown: z.boolean().default(true),
  });
  const itemData = (b: z.infer<typeof itemBody>) => ({
    name: b.name,
    description: b.description,
    price: uah(b.price),
    unit: b.unit || null,
    weightGrams: Math.round(b.weightKg * 1000),
    returnable: b.returnable, // affects only new orders: lines keep a snapshot (BR-51)
    status: b.shown ? ('SHOWN' as const) : ('HIDDEN' as const),
  });

  app.post('/items', async (req) => {
    const b = itemBody.parse(req.body);
    await checkCategories(b.categoryIds, 'ITEM');
    const i = await prisma.item.create({ data: { ...itemData(b), stock: b.stock, categories: { create: b.categoryIds.map((categoryId) => ({ categoryId })) } } });
    return { id: i.id };
  });
  app.put('/items/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = itemBody.parse(req.body);
    await checkCategories(b.categoryIds, 'ITEM');
    return prisma.$transaction(async (tx) => {
      await recount(tx, id, b.stockSeen, b.stock);
      await tx.itemCategory.deleteMany({ where: { itemId: id } });
      const { stock } = await tx.item.update({ where: { id }, data: { ...itemData(b), categories: { create: b.categoryIds.map((categoryId) => ({ categoryId })) } } });
      return { stock };
    });
  });

  // ---------- photos (up to six, first is the cover — BR-49) ----------
  app.post('/:kind/:id/photos', async (req) => {
    const { kind, id } = req.params as { kind: string; id: string };
    const owner = kind === 'costumes' ? { costumeId: id } : kind === 'items' ? { itemId: id } : null;
    if (!owner) throw notFound();
    const count = await prisma.photo.count({ where: owner });
    const saved: string[] = [];
    for await (const file of req.files()) {
      if (count + saved.length >= MAX_PHOTOS) throw conflict('too_many_photos', 'Не більше 6 фото');
      const path = await savePhoto(await file.toBuffer());
      await prisma.photo.create({ data: { ...owner, path, sortOrder: count + saved.length } });
      saved.push(path);
    }
    return photoUrls(await prisma.photo.findMany({ where: owner }));
  });

  app.put('/:kind/:id/photos/order', async (req) => {
    const { kind, id } = req.params as { kind: string; id: string };
    const owner = kind === 'costumes' ? { costumeId: id } : { itemId: id };
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(req.body);
    await prisma.$transaction(ids.map((pid, i) => prisma.photo.updateMany({ where: { id: pid, ...owner }, data: { sortOrder: i } })));
    return photoUrls(await prisma.photo.findMany({ where: owner }));
  });

  app.delete('/photos/:id', async (req) => {
    const p = await prisma.photo.delete({ where: { id: (req.params as { id: string }).id } });
    await deletePhoto(p.path);
    const owner = p.costumeId ? { costumeId: p.costumeId } : { itemId: p.itemId! };
    const rest = await prisma.photo.findMany({ where: owner, orderBy: { sortOrder: 'asc' } });
    await prisma.$transaction(rest.map((x, i) => prisma.photo.update({ where: { id: x.id }, data: { sortOrder: i } })));
    return { ok: true };
  });

  // ---------- O-15 Categories ----------
  app.get('/categories', async () => {
    const rows = await prisma.category.findMany({ include: { _count: { select: { costumes: true, items: true } } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
    return rows.map((c) => ({ id: c.id, name: c.name, set: c.set, count: c.set === 'COSTUME' ? c._count.costumes : c._count.items }));
  });
  app.post('/categories', async (req) => {
    const b = z.object({ name: z.string().trim().min(1).max(50), set: z.enum(['COSTUME', 'ITEM']) }).parse(req.body);
    const max = await prisma.category.aggregate({ where: { set: b.set }, _max: { sortOrder: true } });
    try {
      return await prisma.category.create({ data: { ...b, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    } catch {
      throw conflict('exists', 'Така категорія вже є');
    }
  });
  app.put('/categories/:id', async (req) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(50) }).parse(req.body);
    try {
      return await prisma.category.update({ where: { id: (req.params as { id: string }).id }, data: { name } });
    } catch {
      throw conflict('exists', 'Така категорія вже є');
    }
  });
  app.delete('/categories/:id', async (req) => {
    await prisma.category.delete({ where: { id: (req.params as { id: string }).id } });
    return { ok: true };
  });

  // ---------- O-16 Settings ----------
  app.get('/settings', async () => shopOut(await getSettings(prisma)));
  app.put('/settings', async (req) => {
    const b = z
      .object({
        costumePrice: hryvnias,
        bookingFee: hryvnias,
        deposit: hryvnias,
        pickupTime: hhmm,
        returnTime: hhmm,
        pickupAddress: z.string().trim().min(1).max(200),
        deliveryRates: z.array(z.object({ upToGrams: z.number().int(), price: z.number().int() })).optional(),
        contacts: z.object({ phone: z.string(), viber: z.string(), telegram: z.string(), whatsapp: z.string(), email: z.string() }).partial().optional(),
      })
      .refine((s) => s.bookingFee <= s.costumePrice, { message: 'Плата за бронювання не може перевищувати вартість оренди', path: ['bookingFee'] })
      .refine((s) => !s.deliveryRates || !ratesProblem(s.deliveryRates), { message: 'Перевірте тарифи доставки: ваги зростають, останній — до 30 кг', path: ['deliveryRates'] })
      .parse(req.body);
    // New amounts apply to new bookings only: bookings keep their own copy (BR-18). Times change with no message (BP-05).
    const s = await prisma.settings.update({
      where: { id: 1 },
      data: {
        costumePrice: uah(b.costumePrice),
        bookingFee: uah(b.bookingFee),
        deposit: uah(b.deposit),
        pickupTime: b.pickupTime,
        returnTime: b.returnTime,
        pickupAddress: b.pickupAddress,
        deliveryRates: b.deliveryRates,
        contactPhone: b.contacts?.phone,
        contactViber: b.contacts?.viber,
        contactTelegram: b.contacts?.telegram,
        contactWhatsapp: b.contacts?.whatsapp,
        contactEmail: b.contacts?.email,
      },
    });
    return shopOut(s);
  });

  app.get('/now', async () => ({ now: now().toISO() }));
}
