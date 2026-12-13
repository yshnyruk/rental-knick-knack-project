/**
 * Who can see and change what: guest links, sign-in, checkout without sign-in, owner and customer access.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { purgeSignIns } from '../src/services/sessions.js';
import { buildApp } from '../src/app.js';
import { setupFlows, app, day, call, ownerCookie, pay, costumeIds, book, withOwnerEmail, customerCookie } from './harness.js';

setupFlows();

describe('guest links', () => {
  it('show no name or phone and only a masked email, while the owner sees them all', async () => {
    const [a] = await costumeIds();
    const booking = await book(day(5), [a]);
    const item = (await prisma.item.findFirstOrThrow({ where: { stock: { gt: 0 } } })).id;
    const order = await call('POST', '/orders', {
      lines: [{ itemId: item, quantity: 1 }], fulfilment: 'POST', postService: 'NOVA_POST', paymentMethod: 'ONLINE', city: 'Львів', branch: '№1',
      recipientName: 'Отримувач', recipientPhone: '0509998877', customer: { name: 'Олена', phone: '0671234567', email: 'olena@example.com' },
    });
    for (const url of [`/bookings/${booking.token}`, `/orders/${order.body.token}`, `/orders/${order.body.token}/return`]) {
      const r = await call('GET', url);
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(r.body)).not.toMatch(/Олена|Отримувач|671234567|509998877|olena@|"o@/);
    }
    expect((await call('GET', `/orders/${order.body.token}`)).body.sentTo).toBe('o•••@example.com');

    const cookie = await ownerCookie();
    const { id } = await prisma.order.findUniqueOrThrow({ where: { accessToken: order.body.token } });
    const owned = (await call('GET', `/admin/orders/${id}`, undefined, cookie)).body;
    expect(owned).toMatchObject({ customer: { name: 'Олена', email: 'olena@example.com' }, recipientName: 'Отримувач' });
  });

  it('stay out of the logs', async () => {
    const lines: string[] = [];
    const logged = await buildApp({ logTo: { write: (line) => void lines.push(line) } });
    const [a] = await costumeIds();
    const { token, paymentId } = await book(day(5), [a]);
    for (const url of [`/api/bookings/${token}`, `/api/payments/${paymentId}?sync=1`, `/api/bookings/${token}/no-such-page`]) {
      await logged.inject({ method: 'GET', url });
    }
    await logged.close();
    expect(lines.join('')).toContain('/api/bookings/…');
    expect(lines.join('')).not.toContain(token);
    expect(lines.join('')).not.toContain(paymentId);
  });
});

describe('the owner replaces a client page link', () => {
  const placeOrder = () => prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } }).then((item) =>
    call('POST', '/orders', {
      lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP',
      customer: { name: 'Олена', phone: '0671234567', email: 'olena@example.com' },
    }));

  it('gives a booking a new link, kills the old one, and writes history', async () => {
    const [a] = await costumeIds();
    const { token: old } = await book(day(5), [a]);
    const cookie = await ownerCookie();
    const { id } = await prisma.booking.findUniqueOrThrow({ where: { accessToken: old } });

    const before = (await call('GET', `/admin/bookings/${id}`, undefined, cookie)).body;
    expect(before.link).toBe(`${config.publicUrl}/b/${old}`);

    const r = await call('POST', `/admin/bookings/${id}/new-link`, {}, cookie);
    expect(r.status).toBe(200);
    const fresh = r.body.link.slice(`${config.publicUrl}/b/`.length);
    expect(r.body.link).toMatch(new RegExp(`^${config.publicUrl}/b/[A-Za-z0-9_-]{32}$`));
    expect(fresh).not.toBe(old);

    expect((await call('GET', `/bookings/${old}`)).status).toBe(404);
    expect((await call('GET', `/bookings/${fresh}`)).body.number).toBe(before.number);
    const after = (await call('GET', `/admin/bookings/${id}`, undefined, cookie)).body;
    expect(after.link).toBe(r.body.link);
    expect(after.history.map((h: { action: string }) => h.action)).toContain('Посилання для клієнта замінено');
  });

  it('does the same for an order', async () => {
    const placed = await placeOrder();
    const old = placed.body.token as string;
    const cookie = await ownerCookie();
    const { id } = await prisma.order.findUniqueOrThrow({ where: { accessToken: old } });
    expect((await call('GET', `/admin/orders/${id}`, undefined, cookie)).body.link).toBe(`${config.publicUrl}/o/${old}`);

    const r = await call('POST', `/admin/orders/${id}/new-link`, {}, cookie);
    expect(r.status).toBe(200);
    const fresh = r.body.link.slice(`${config.publicUrl}/o/`.length);
    expect((await call('GET', `/orders/${old}`)).status).toBe(404);
    expect((await call('GET', `/orders/${fresh}`)).status).toBe(200);
    const history = (await call('GET', `/admin/orders/${id}`, undefined, cookie)).body.history;
    expect(history.map((h: { action: string }) => h.action)).toContain('Посилання для клієнта замінено');
  });

  it('is not handed out again by a booking payment started before the replacement', async () => {
    const [a] = await costumeIds();
    const b = await book(day(5), [a]);
    const cookie = await ownerCookie();
    const { id } = await prisma.booking.findUniqueOrThrow({ where: { accessToken: b.token } });
    const fresh = (await call('POST', `/admin/bookings/${id}/new-link`, {}, cookie)).body.link as string;

    // whoever held the old link pays, or opens the payment page: it gives no way to the new link
    expect((await pay(b.paymentId)).status).toBe(200);
    const info = (await call('GET', `/payments/${b.paymentId}`)).body;
    expect(info.status).toBe('PAID');
    expect(info.bookingToken).toBeNull();
    expect(JSON.stringify(info)).not.toContain(fresh.split('/').pop()!);
  });

  it('is not handed out again by an order payment started before the replacement', async () => {
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    const o = await call('POST', '/orders', { lines: [{ itemId: item, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олена', phone: '0671234567', email: 'olena@example.com' } });
    const cookie = await ownerCookie();
    const { id } = await prisma.order.findUniqueOrThrow({ where: { accessToken: o.body.token } });
    const fresh = (await call('POST', `/admin/orders/${id}/new-link`, {}, cookie)).body.link as string;

    expect((await pay(o.body.paymentId)).status).toBe(200);
    const info = (await call('GET', `/payments/${o.body.paymentId}`)).body;
    expect(info.status).toBe('PAID');
    expect(info.orderToken).toBeNull();
    expect(JSON.stringify(info)).not.toContain(fresh.split('/').pop()!);
  });

  it('is for the owner only, and a refused try leaves the link as it was', async () => {
    const [a] = await costumeIds();
    const { token } = await book(day(5), [a]);
    const { id } = await prisma.booking.findUniqueOrThrow({ where: { accessToken: token } });
    const placed = await placeOrder();
    const orderId = (await prisma.order.findUniqueOrThrow({ where: { accessToken: placed.body.token } })).id;
    const customer = await customerCookie('olena@example.com');

    for (const url of [`/admin/bookings/${id}/new-link`, `/admin/orders/${orderId}/new-link`]) {
      expect((await call('POST', url, {})).status).toBe(401);
      expect((await call('POST', url, {}, customer)).status).toBeGreaterThanOrEqual(401);
      expect((await call('GET', url.replace('/new-link', ''), undefined, customer)).status).toBeGreaterThanOrEqual(401);
    }
    expect((await call('GET', `/bookings/${token}`)).status).toBe(200);
    expect((await call('GET', `/orders/${placed.body.token}`)).status).toBe(200);
  });
});

describe('checkout without sign-in is hard to misuse', () => {
  const customer = { name: 'Олена', phone: '0671234567', email: 'o@example.com' };
  const cashOrder = async (over: Partial<typeof customer> = {}, from?: string) => {
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    return call('POST', '/orders', { lines: [{ itemId: item, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { ...customer, ...over } }, undefined, from);
  };

  it('takes a name, not a message, from the website; the owner may add a note (BR-55)', async () => {
    const r = await cashOrder({ name: 'Приз тут: example.com' });
    expect([r.status, r.body.error.details.field]).toEqual([400, 'name']);
    expect(await prisma.message.count()).toBe(0);
    const [a] = await costumeIds();
    const owner = await ownerCookie();
    const noted = await call('POST', '/admin/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Наталія (мама Ані)', phone: '0503127705' }, markPaid: true }, owner);
    expect(noted.status).toBe(200);
  });

  it('holds at most two cash-on-pickup orders for one email or phone (BR-56)', async () => {
    const both = await Promise.all([cashOrder(), cashOrder()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await cashOrder({ phone: '0500000001' })).body.error.code).toBe('too_many_cash_orders'); // same email
    expect((await cashOrder({ email: 'x@example.com' })).body.error.code).toBe('too_many_cash_orders'); // same phone
    expect((await cashOrder({ phone: '0500000001', email: 'x@example.com' })).status).toBe(200);
  });

  it('limits bookings and orders from one address', async () => {
    const attempt = () => call('POST', '/bookings', { date: day(5), costumeIds: ['none'], customer }, undefined, '203.0.113.20');
    for (let i = 0; i < 15; i++) expect((await attempt()).status).not.toBe(429);
    expect((await attempt()).status).toBe(429);
    expect((await cashOrder({}, '203.0.113.20')).status).toBe(429); // orders share the count
    expect((await cashOrder({}, '203.0.113.21')).status).toBe(200);
  });

  it('refuses to start with a public write that names no guard', async () => {
    const fresh = await buildApp();
    expect(() => fresh.post('/api/unguarded', async () => ({}))).toThrow(/without a guard/);
    await fresh.close();
  });
});

describe('access', () => {
  it('admin API needs the owner session', async () => {
    expect((await call('GET', '/admin/today')).status).toBe(401);
    const customer = await customerCookie('new@example.com');
    expect((await call('GET', '/admin/today', undefined, customer)).status).toBe(403);
    expect((await call('GET', '/admin/today', undefined, await ownerCookie())).status).toBe(200);
  });

  it('a non-owner email cannot request an owner code', async () => {
    expect((await call('POST', '/auth/code', { email: 'someone@example.com', as: 'owner' })).status).toBe(403);
  });

  it('the owner email signing in on the customer sign-in gets the owner session', async () => {
    const code = await call('POST', '/auth/code', { email: config.ownerEmail, as: 'customer' });
    const v = await call('POST', '/auth/verify', { email: config.ownerEmail, code: code.body.devCode, as: 'customer' });
    expect(v.body.role).toBe('OWNER');
    const cookie = String(v.headers['set-cookie']).split(';')[0];
    expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(200);
  });

  it('a customer session becomes the owner session when its address is made OWNER_EMAIL', async () => {
    const cookie = await customerCookie('boss@example.com');
    await withOwnerEmail('boss@example.com', async () => {
      expect((await call('GET', '/me', undefined, cookie)).body.role).toBe('OWNER');
      expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(200);
    });
  });

  it('changing OWNER_EMAIL ends the old owner sessions', async () => {
    const cookie = await ownerCookie();
    await withOwnerEmail('new-owner@example.com', async () => {
      expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(401);
    });
  });

  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5);

  it('ends an owner session left unused for 14 days, but not a customer one', async () => {
    const owner = await ownerCookie();
    const customer = await customerCookie('o@example.com');
    await prisma.session.updateMany({ data: { lastUsedAt: daysAgo(13) } });
    expect((await call('GET', '/admin/today', undefined, owner)).status).toBe(200);
    await prisma.session.updateMany({ data: { lastUsedAt: daysAgo(15) } });
    expect((await call('GET', '/admin/today', undefined, owner)).status).toBe(401);
    expect((await call('GET', '/me', undefined, customer)).body.role).toBe('CUSTOMER');
  });

  it('signs the owner out everywhere at once, leaving customers signed in', async () => {
    const phone = await ownerCookie();
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } }); // past the resend wait
    const laptop = await ownerCookie();
    const customer = await customerCookie('o@example.com');
    expect((await call('POST', '/admin/sign-out-everywhere', undefined, laptop)).status).toBe(200);
    for (const cookie of [phone, laptop]) expect((await call('GET', '/admin/today', undefined, cookie)).status).toBe(401);
    expect((await call('GET', '/me', undefined, customer)).body.role).toBe('CUSTOMER');
  });

  it('accepts only the newest code', async () => {
    const email = 'twice@example.com';
    const older = (await call('POST', '/auth/code', { email })).body.devCode;
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } });
    const newer = (await call('POST', '/auth/code', { email })).body.devCode;
    expect((await call('POST', '/auth/verify', { email, code: newer })).status).toBe(200);
    expect((await call('POST', '/auth/verify', { email, code: older })).status).toBe(400);
  });

  it('sends one code when several are asked for at once', async () => {
    const asked = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/auth/code', { email: 'burst@example.com' })));
    expect(asked.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429]);
  });

  it('purges sessions and codes that can no longer be used', async () => {
    await ownerCookie();
    await customerCookie('o@example.com');
    await purgeSignIns();
    expect([await prisma.session.count(), await prisma.otpCode.count()]).toEqual([2, 2]);
    await prisma.session.updateMany({ data: { expiresAt: daysAgo(1) } });
    await prisma.otpCode.updateMany({ data: { createdAt: daysAgo(2) } });
    await purgeSignIns();
    expect([await prisma.session.count(), await prisma.otpCode.count()]).toEqual([0, 0]);
  });

  it('sends the sign-in code by email only, case-insensitively', async () => {
    const code = await call('POST', '/auth/code', { email: '  Owner@Example.COM ', as: 'owner' });
    expect(code.status).toBe(200);
    expect(code.body.devCode).toMatch(/^\d{6}$/);
    const sent = await prisma.message.findMany({ where: { template: 'OTP' } });
    expect(sent.map((m) => [m.channel, m.recipient])).toEqual([['EMAIL', config.ownerEmail]]);
    expect(sent[0].body).toContain(code.body.devCode);
  });

  it('refuses a wrong code and caps codes per address', async () => {
    await call('POST', '/auth/code', { email: 'cap@example.com', as: 'customer' });
    expect((await call('POST', '/auth/verify', { email: 'cap@example.com', code: '000000x', as: 'customer' })).status).toBe(400);
    // Older codes in the last hour count toward the cap
    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } });
    await prisma.otpCode.createMany({
      data: Array.from({ length: 9 }, () => ({ email: 'cap@example.com', codeHash: 'x', expiresAt: new Date(), createdAt: new Date(Date.now() - 60_000) })),
    });
    const capped = await call('POST', '/auth/code', { email: 'cap@example.com', as: 'customer' });
    expect(capped.status).toBe(429);
    expect(capped.body.error.message).toMatch(/через \d+ хв/);
  });

  it('payment IDs are unguessable and hand out the booking link only during checkout', async () => {
    const [a] = await costumeIds();
    const b = await book(day(5), [a]);
    expect(b.paymentId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect((await call('GET', `/payments/${b.paymentId}`)).body.bookingToken).toBe(b.token);
    await prisma.payment.update({ where: { id: b.paymentId }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    const later = await call('GET', `/payments/${b.paymentId}`);
    expect(later.status).toBe(200);
    expect(later.body.bookingToken).toBeNull();
  });

  it('return photos upload only through a placed order link, capped per order', async () => {
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    const o = await call('POST', '/orders', {
      lines: [{ itemId: item, quantity: 1 }],
      fulfilment: 'POST',
      postService: 'NOVA_POST',
      paymentMethod: 'ONLINE',
      city: 'Львів',
      branch: 'Відділення №12',
      customer: { name: 'Олена', phone: '0671234567', email: 'o@example.com' },
    });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
    const upload = (url: string, body = jpeg, name = 'a.jpg') =>
      app.inject({
        method: 'POST',
        url: `/api${url}`,
        headers: { 'content-type': 'multipart/form-data; boundary=X' },
        payload: Buffer.concat([
          Buffer.from(`--X\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/jpeg\r\n\r\n`),
          body,
          Buffer.from('\r\n--X--\r\n'),
        ]),
      });
    expect((await upload('/return-photos')).statusCode).toBe(404); // old open route is gone
    expect((await upload('/orders/nope/return-photos')).statusCode).toBe(404);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(409); // not paid yet
    await pay(o.body.paymentId);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(409); // nothing to return yet
    await prisma.order.update({ where: { accessToken: o.body.token }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    const ok = await upload(`/orders/${o.body.token}/return-photos`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().path).toMatch(/^\/uploads\/returns\/.+\.jpg$/);
    // The name and Content-Type don't count: an HTML page called .jpg is refused
    const fake = await upload(`/orders/${o.body.token}/return-photos`, Buffer.from('<script>alert(1)</script>'), 'x.jpg');
    expect(fake.statusCode).toBe(400);
    // A PNG sent as "photo.jpg" is stored as .png
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect((await upload(`/orders/${o.body.token}/return-photos`, png, 'photo.jpg')).json().path).toMatch(/\.png$/);
    for (let i = 3; i < 20; i++) await upload(`/orders/${o.body.token}/return-photos`);
    expect((await upload(`/orders/${o.body.token}/return-photos`)).statusCode).toBe(429);
  });

  it('caps sign-in guesses per client address across many emails', async () => {
    const verify = (ip: string, i: number) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/verify',
        headers: { 'x-forwarded-for': ip },
        payload: { email: `spray${i}@example.com`, code: '000000', as: 'customer' },
      });
    for (let i = 0; i < 60; i++) expect((await verify('203.0.113.7', i)).statusCode).toBe(400); // no code: refused, but counted
    const blocked = await verify('203.0.113.7', 60);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.details.field).toBe('code');
    expect((await verify('203.0.113.8', 0)).statusCode).toBe(400); // another client is unaffected
  });

  it('caps guesses per code even when they arrive in parallel, and uses a code once', async () => {
    const { body } = await call('POST', '/auth/code', { email: 'race@example.com', as: 'customer' });
    const wrong = body.devCode === '000000' ? '111111' : '000000';
    const guesses = await Promise.all(
      Array.from({ length: 25 }, () => call('POST', '/auth/verify', { email: 'race@example.com', code: wrong, as: 'customer' })),
    );
    expect(guesses.every((g) => g.status === 400)).toBe(true);
    expect((await prisma.otpCode.findFirstOrThrow({ where: { email: 'race@example.com' } })).attempts).toBe(10);
    // Out of guesses: even the right code is refused now
    expect((await call('POST', '/auth/verify', { email: 'race@example.com', code: body.devCode, as: 'customer' })).status).toBe(400);

    await prisma.otpCode.updateMany({ data: { createdAt: new Date(Date.now() - 60_000) } }); // past the resend wait
    const fresh = await call('POST', '/auth/code', { email: 'race@example.com', as: 'customer' });
    const both = await Promise.all(
      [1, 2].map(() => call('POST', '/auth/verify', { email: 'race@example.com', code: fresh.body.devCode, as: 'customer' })),
    );
    expect(both.map((v) => v.status).sort()).toEqual([200, 400]);
    expect(await prisma.session.count({ where: { customer: { email: 'race@example.com' } } })).toBe(1);
  });
});
