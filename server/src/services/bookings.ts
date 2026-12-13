import { Prisma, type Settings, type Actor, type Booking, type Costume } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { newPaymentId, randomToken } from '../lib/crypto.js';
import { formatPhone } from '../lib/phone.js';
import { formatDayUk, isBeforeDayStart, isBookableDay, now, todayIso } from '../lib/time.js';
import { log } from './history.js';
import { changeBooking, loadBooking, type FullBooking } from './changes.js';
import { Outbox, T, bookingLink } from './messages.js';
import { createRefund } from './refunds.js';
import { getSettings } from './settings.js';
import { contactFor, contactOf, type CustomerInput } from './customers.js';

export const HOLD_MINUTES = 20;

type LineWithCostume = FullBooking['costumes'][number];

export const activeLines = (b: { costumes: LineWithCostume[] }) => b.costumes.filter((l) => l.status === 'BOOKED');
const names = (lines: LineWithCostume[]) => lines.map((l) => l.costume.name).join(', ');

// ---------- availability (FR-02, FR-05, FR-08) ----------

/** Costume ids taken on a day. */
export async function takenOn(date: string): Promise<Set<string>> {
  const locks = await prisma.costumeDayLock.findMany({ where: { date }, select: { costumeId: true } });
  return new Set(locks.map((l) => l.costumeId));
}

/** Taken days for one costume in [from, to]. */
export async function takenDays(costumeId: string, from: string, to: string): Promise<string[]> {
  const locks = await prisma.costumeDayLock.findMany({
    where: { costumeId, date: { gte: from, lte: to } },
    select: { date: true },
  });
  return locks.map((l) => l.date);
}

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

async function lockCostume(tx: Tx, costume: Costume, date: string, bookingCostumeId: string) {
  try {
    // A unique violation aborts the whole transaction; we surface it as a conflict and nothing is saved.
    await tx.costumeDayLock.create({ data: { costumeId: costume.id, date, bookingCostumeId } });
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw conflict('costume_taken', `«${costume.name}» уже заброньовано на ${formatDayUk(date)}`, { costumeId: costume.id });
    }
    throw e;
  }
}

// ---------- create (BP-01, UC-02, UC-09) ----------

export interface CreateBookingInput {
  date: string;
  costumeIds: string[];
  customer: CustomerInput;
  sessionCustomerId?: string | null;
  source: 'WEBSITE' | 'OWNER';
  /** Owner-entered bookings only: fee already paid to the owner directly (BR-52). */
  ownerMarkedPaid?: boolean;
}

export async function createBooking(input: CreateBookingInput) {
  const ids = [...new Set(input.costumeIds)];
  if (ids.length === 0) throw badRequest('Оберіть хоча б один костюм');
  if (!isBookableDay(input.date)) throw badRequest('Бронювати можна від сьогодні до двох місяців наперед', { field: 'date' });

  const out = new Outbox();
  const result = await prisma.$transaction(async (tx) => {
    const settings = await getSettings(tx);
    const costumes = await tx.costume.findMany({ where: { id: { in: ids } } });
    if (costumes.length !== ids.length) throw notFound('Костюм не знайдено');
    const unavailable = costumes.find((c) => c.status !== 'SHOWN');
    if (unavailable) throw conflict('costume_unavailable', `«${unavailable.name}» зараз недоступний для бронювання`);

    const contact = await contactFor(tx, input.customer, { accountId: input.sessionCustomerId, byOwner: input.source === 'OWNER' });
    const paid = input.source === 'OWNER' && input.ownerMarkedPaid;
    const fee = settings.bookingFee * ids.length;

    const booking = await tx.booking.create({
      data: {
        ...contact,
        date: input.date,
        status: paid ? 'BOOKED' : 'AWAITING_PAYMENT',
        source: input.source,
        price: settings.costumePrice,
        bookingFee: settings.bookingFee,
        deposit: settings.deposit,
        feePaidBy: paid ? 'OWNER_MARKED' : null,
        holdExpiresAt: paid ? null : now().plus({ minutes: HOLD_MINUTES }).toJSDate(),
        accessToken: randomToken(),
      },
    });
    for (const c of costumes) {
      const line = await tx.bookingCostume.create({ data: { bookingId: booking.id, costumeId: c.id } });
      await lockCostume(tx, c, input.date, line.id);
    }
    const payment = await tx.payment.create({
      data: {
        id: newPaymentId(),
        kind: 'BOOKING_FEE',
        bookingId: booking.id,
        amount: fee,
        status: paid ? 'PAID' : 'PENDING',
        method: paid ? 'OWNER_MARKED' : null,
        paidAt: paid ? new Date() : null,
      },
    });
    const actor: Actor = input.source === 'OWNER' ? 'OWNER' : 'CUSTOMER';
    await log(tx, 'BOOKING', booking.id, 'Створено', actor, {
      details: input.source === 'OWNER' ? 'з телефону або месенджера' : 'онлайн',
    });
    if (paid) await log(tx, 'BOOKING', booking.id, `Плату ${fee / 100} ₴ позначено як оплачену`, 'OWNER');

    const full = await loadBooking(tx, { id: booking.id });
    // Owner-entered bookings get MT-01 either way (BR-52); website bookings get it once paid.
    if (input.source === 'OWNER') queueConfirmation(out, full, settings);
    return { booking: full, paymentId: payment.id };
  });
  await out.flush();
  return result;
}

// Times come from current settings: changed times are shown from then on (UC-08); amounts are the booking's own (BR-18).
function queueConfirmation(out: Outbox, b: FullBooking, s: Settings) {
  const lines = activeLines(b);
  const rest = (b.price - b.bookingFee) * lines.length;
  out.customer(
    'MT-01',
    contactOf(b),
    T.mt01({
      name: b.contactName,
      costumes: names(lines),
      date: formatDayUk(b.date),
      pickupTime: s.pickupTime,
      address: s.pickupAddress,
      returnTime: s.returnTime,
      rest,
      deposit: b.deposit * lines.length,
      link: bookingLink(b.accessToken),
    }),
  );
}

/** Called by the payment callback while the hold is still valid. */
export async function confirmBookingPaid(tx: Tx, b: FullBooking, out: Outbox) {
  await tx.booking.update({
    where: { id: b.id },
    data: { status: 'BOOKED', feePaidBy: 'ONLINE', holdExpiresAt: null },
  });
  await log(tx, 'BOOKING', b.id, `Плату ${(b.bookingFee * activeLines(b).length) / 100} ₴ отримано`, 'CUSTOMER', { details: 'онлайн-оплата' });
  if (b.source === 'WEBSITE') {
    const settings = await getSettings(tx);
    queueConfirmation(out, b, settings);
    out.owner(
      'MT-04',
      T.mt04Booking({ costumes: names(activeLines(b)), date: formatDayUk(b.date), name: b.contactName, phone: formatPhone(b.contactPhone) }),
    );
  }
}

// ---------- cancel & swap (BP-06, BR-20, BR-32) ----------

function assertChangeable(b: Booking) {
  if (b.status === 'PICKED_UP' || b.status === 'FINISHED') {
    throw conflict('picked_up', 'Костюми вже видано — скасувати чи замінити не можна.');
  }
  if (b.status !== 'BOOKED' && b.status !== 'AWAITING_PAYMENT') {
    throw conflict('not_active', 'Бронювання вже не активне.');
  }
}

async function releaseLine(tx: Tx, lineId: string) {
  await tx.costumeDayLock.deleteMany({ where: { bookingCostumeId: lineId } });
  await tx.bookingCostume.update({ where: { id: lineId }, data: { status: 'CANCELED', canceledAt: new Date() } });
}

export interface CancelOptions {
  actor: Actor;
  /** Owner only: refund even after the day started (owner can't provide the costume, BR-22) or withhold it (doesn't fit, BR-21). */
  refundOverride?: boolean;
  reason?: string;
  /** For jobs: the condition they selected the booking by, checked again under the lock. */
  onlyIf?: (b: FullBooking) => boolean;
}

/** Cancels some or all costumes of a booking. Returns the amount refunded. */
export async function cancelBookingLines(bookingId: string, lineIds: string[] | 'ALL', opts: CancelOptions) {
  return changeBooking(bookingId, async (b, tx, out) => {
    if (opts.onlyIf && !opts.onlyIf(b)) throw conflict('changed', 'Бронювання вже змінилося.');
    assertChangeable(b);
    const active = activeLines(b);
    const targets = lineIds === 'ALL' ? active : active.filter((l) => lineIds.includes(l.id));
    if (targets.length === 0) throw badRequest('Немає костюмів для скасування');
    const whole = targets.length === active.length;
    // A payment that has started keeps its amount (BR-54), so an unpaid booking can't shrink.
    if (!whole && b.status === 'AWAITING_PAYMENT') throw conflict('unpaid_partial', 'Спочатку сплатіть бронювання або скасуйте його повністю.');

    for (const l of targets) await releaseLine(tx, l.id);

    // Booking fee: refunded before the booked day starts (BR-20) — unless the owner decides otherwise.
    const feePaid = b.status === 'BOOKED';
    const refundable = opts.refundOverride ?? isBeforeDayStart(b.date);
    const amount = feePaid && refundable ? b.bookingFee * targets.length : 0;
    const what = targets.map((l) => `костюм «${l.costume.name}», ${formatDayUk(b.date)}`).join('; ');

    if (amount > 0) {
      const payment = await tx.payment.findFirst({ where: { bookingId: b.id, kind: 'BOOKING_FEE', status: 'PAID' } });
      await createRefund(tx, {
        amount,
        reason: opts.actor === 'OWNER' ? 'OWNER_CANCEL' : 'CUSTOMER_CANCEL',
        description: `скасований ${what}`,
        paymentId: payment?.id,
        bookingId: b.id,
      });
    }
    if (whole) {
      await tx.booking.update({
        where: { id: b.id },
        data: { status: 'CANCELED', holdExpiresAt: null, cancelReason: opts.reason ?? null },
      });
      if (b.status === 'AWAITING_PAYMENT') {
        await tx.payment.updateMany({ where: { bookingId: b.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      }
    }
    await log(tx, 'BOOKING', b.id, whole ? 'Скасовано все бронювання' : `Скасовано: ${names(targets)}`, opts.actor, {
      reason: opts.reason,
      details: amount > 0 ? `повернення ${amount / 100} ₴` : 'без повернення коштів',
    });
    // Every cancellation is confirmed (FR-59), except of a website hold that nobody paid: nothing
    // is emailed to an address before money has arrived from it, unless the owner acts.
    if (b.status !== 'AWAITING_PAYMENT' || b.source === 'OWNER' || opts.actor === 'OWNER') {
      out.customer('MT-05', contactOf(b), T.mt05({ name: b.contactName, what, refund: amount, link: bookingLink(b.accessToken) }));
    }
    return { refunded: amount, whole };
  });
}

/**
 * The owner gives the client a new guest link; the old one, emailed copy included, answers not found.
 * linkReplacedAt keeps payments started before this from handing the new link to whoever holds their id (checkoutInfo).
 */
export async function replaceBookingLink(bookingId: string) {
  return changeBooking(bookingId, async (b, tx) => {
    const { accessToken } = await tx.booking.update({ where: { id: b.id }, data: { accessToken: randomToken(), linkReplacedAt: new Date() } });
    await log(tx, 'BOOKING', b.id, 'Посилання для клієнта замінено', 'OWNER');
    return bookingLink(accessToken);
  });
}

/** Swap one costume for another free the same day (BR-6, BR-32; FR-25). */
export async function swapCostume(bookingId: string, lineId: string, newCostumeId: string, actor: Actor) {
  return changeBooking(bookingId, async (b, tx) => {
    assertChangeable(b);
    const line = activeLines(b).find((l) => l.id === lineId);
    if (!line) throw notFound('Костюм у бронюванні не знайдено');
    if (b.costumes.some((l) => l.status === 'BOOKED' && l.costumeId === newCostumeId)) {
      throw conflict('already_in_booking', 'Цей костюм уже є в бронюванні');
    }
    const next = await tx.costume.findUnique({ where: { id: newCostumeId } });
    if (!next || next.status !== 'SHOWN') throw conflict('costume_unavailable', 'Цей костюм зараз недоступний');

    await tx.costumeDayLock.deleteMany({ where: { bookingCostumeId: line.id } });
    await tx.bookingCostume.update({ where: { id: line.id }, data: { costumeId: next.id } });
    await lockCostume(tx, next, b.date, line.id);
    await log(tx, 'BOOKING', b.id, `${line.costume.name} → ${next.name}`, actor, { details: 'заміна' });
    return loadBooking(tx, { id: b.id });
  });
}

// ---------- pickup & return (BP-02, FR-42) ----------

export async function markPickedUp(bookingId: string) {
  return changeBooking(bookingId, async (b, tx) => {
    if (b.status !== 'BOOKED') throw conflict('bad_status', b.status === 'AWAITING_PAYMENT' ? 'Плату за бронювання ще не отримано' : 'Бронювання не можна видати');
    if (b.date > todayIso()) throw conflict('too_early', 'Видати можна лише в день бронювання');
    await tx.booking.update({ where: { id: b.id }, data: { status: 'PICKED_UP' } });
    await log(tx, 'BOOKING', b.id, 'Видано', 'OWNER');
  });
}

export async function markFinished(bookingId: string) {
  return changeBooking(bookingId, async (b, tx) => {
    if (b.status !== 'PICKED_UP') throw conflict('bad_status', 'Спочатку позначте бронювання як видане');
    await tx.booking.update({ where: { id: b.id }, data: { status: 'FINISHED' } });
    await log(tx, 'BOOKING', b.id, 'Усі костюми повернуто · завершено', 'OWNER');
  });
}

/** C-06·1: planned arrival times, for the owner's preparation only. */
export async function setPlannedTimes(bookingId: string, pickup: string | null, ret: string | null) {
  await changeBooking(bookingId, async (b, tx) => {
    if (!['AWAITING_PAYMENT', 'BOOKED'].includes(b.status)) throw conflict('bad_status', 'Час уже не можна змінити');
    await tx.booking.update({ where: { id: bookingId }, data: { plannedPickupSlot: pickup, plannedReturnSlot: ret } });
    await log(tx, 'BOOKING', bookingId, 'Вказано плановий час', 'CUSTOMER', {
      details: [pickup && `отримання ${pickup}`, ret && `повернення ${ret}`].filter(Boolean).join(', ') || 'очищено',
    });
  });
}

// ---------- taking a costume out of rental (BP-03, UC-04) ----------

export async function upcomingLinesFor(costumeId: string) {
  return prisma.bookingCostume.findMany({
    where: {
      costumeId,
      status: 'BOOKED',
      booking: { status: { in: ['BOOKED', 'AWAITING_PAYMENT'] }, date: { gte: todayIso() } },
    },
    include: { booking: true },
    orderBy: { booking: { date: 'asc' } },
  });
}

export async function takeOutOfRental(costumeId: string) {
  const out = new Outbox();
  const lines = await prisma.$transaction(async (tx) => {
    const c = await tx.costume.findUnique({ where: { id: costumeId } });
    if (!c) throw notFound();
    if (c.status === 'TAKEN_OUT') throw conflict('already', 'Костюм уже знято з оренди');
    await tx.costume.update({ where: { id: costumeId }, data: { status: 'TAKEN_OUT' } });
    const lines = await upcomingLinesFor(costumeId);
    for (const l of lines) {
      out.customer(
        'MT-02',
        contactOf(l.booking),
        T.mt02({ name: l.booking.contactName, costume: c.name, date: formatDayUk(l.booking.date), link: bookingLink(l.booking.accessToken) }),
      );
      await log(tx, 'BOOKING', l.bookingId, `Костюм «${c.name}» знято з оренди`, 'OWNER', { details: 'надіслано MT-02' });
    }
    return lines;
  });
  await out.flush();
  return lines;
}

// ---------- scheduled (BR-17, BR-28) ----------

export async function markNoShows() {
  const due = await prisma.booking.findMany({ where: { status: 'BOOKED', date: { lt: todayIso() } }, select: { id: true } });
  for (const { id } of due) {
    try {
      await changeBooking(id, async (b, tx) => {
        if (b.status !== 'BOOKED' || b.date >= todayIso()) return;
        await tx.costumeDayLock.deleteMany({ where: { bookingCostume: { bookingId: id } } });
        await tx.booking.update({ where: { id }, data: { status: 'NO_SHOW' } });
        await log(tx, 'BOOKING', id, 'Неявка', 'SYSTEM', { details: 'не забрали до кінця дня; плата не повертається' });
      });
    } catch (e) {
      console.error('no-show marking failed for booking', id, e);
    }
  }
  return due.length;
}
