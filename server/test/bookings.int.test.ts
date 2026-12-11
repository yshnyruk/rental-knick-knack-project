/**
 * Costume bookings: booking, swapping, canceling, and whose details a booking keeps.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { markNoShows } from '../src/services/bookings.js';
import { expireHolds } from '../src/services/payments.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { bank } from '../src/integrations/payments/mockPlata.js';
import { setupFlows, day, call, ownerCookie, messages, pay, costumeIds, book, customerCookie } from './harness.js';

setupFlows();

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
