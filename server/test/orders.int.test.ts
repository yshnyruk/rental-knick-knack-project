/**
 * Knick-knack orders: checkout, cash on delivery, the owner’s delivery charge, stock and the item editor.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { cancelUncollectedPickups } from '../src/services/orders.js';
import { processDueRefunds } from '../src/services/refunds.js';
import { setupFlows, day, call, ownerCookie, messages, pay, costumeIds } from './harness.js';

setupFlows();

describe('website checkout needs an email', () => {
  it('refuses a booking and an order without one, naming the field', async () => {
    const [a] = await costumeIds();
    const b = await call('POST', '/bookings', { date: day(5), costumeIds: [a], customer: { name: 'Олена', phone: '0671234567', email: ' ' } });
    expect(b.status).toBe(400);
    expect(b.body.error.details.field).toBe('email');
    const item = (await prisma.item.findFirstOrThrow()).id;
    const o = await call('POST', '/orders', { lines: [{ itemId: item, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олена', phone: '0671234567' } });
    expect(o.status).toBe(400);
    expect(o.body.error.details.field).toBe('email');
  });
});

describe('knick-knack orders', () => {
  const itemId = async (name: string) => (await prisma.item.findFirstOrThrow({ where: { name } })).id;

  it('cash on delivery: prepayment, partial cancel, send, receive, return with card refund', async () => {
    const candles = await itemId('Свічки «Хвоя»');
    const cup = await itemId('Чашка «Сніжинка»');
    const lines = [{ itemId: candles, quantity: 2 }, { itemId: cup, quantity: 2 }];

    const q = await call('POST', '/orders/quote', { lines, fulfilment: 'POST' });
    expect(q.body).toMatchObject({ itemsTotal: 154000, deliveryCharge: 9500, total: 163500, codPrepayment: 19000 });

    const o = await call('POST', '/orders', {
      lines,
      fulfilment: 'POST',
      postService: 'NOVA_POST',
      paymentMethod: 'CASH_ON_DELIVERY',
      city: 'Львів',
      branch: 'Відділення №12',
      customer: { name: 'Олена Коваль', phone: '+380671234567', email: 'o@example.com' },
    });
    expect(o.status).toBe(200);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: candles } })).stock).toBe(3); // 5 − 2 (BR-10)
    await pay(o.body.paymentId);
    let v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('PLACED');
    expect((await messages('MT-03'))[0].body).toContain('накладений платіж');

    // cancel the cups: delivery recalculated, prepayment kept (owner's decision)
    const cupLine = v.lines.find((l: any) => l.itemId === cup).id;
    const c = await call('POST', `/orders/${o.body.token}/cancel`, { lines: { [cupLine]: 2 } });
    expect(c.body).toEqual({ refunded: 0, whole: false });
    v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.deliveryCharge).toBe(7000);
    expect(v.prepayment).toBe(19000);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: cup } })).stock).toBe(2);

    // owner sends and marks it received herself
    const cookie = await ownerCookie();
    const orderId = (await prisma.order.findFirstOrThrow()).id;
    expect((await call('POST', `/admin/orders/${orderId}/sent`, { trackingNumber: '20450000123456' }, cookie)).status).toBe(200);
    expect((await call('POST', `/orders/${o.body.token}/cancel`, { lines: 'ALL' })).status).toBe(409); // sent → no cancel
    expect((await call('POST', `/admin/orders/${orderId}/received`, {}, cookie)).status).toBe(200);
    v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('RECEIVED');
    expect(v.canReturn).toBe(true);

    // return by post, refund by card transfer (cash-paid order)
    const bad = await call('POST', `/orders/${o.body.token}/returns`, {
      lines: [{ orderLineId: cupLine, quantity: 1 }],
      reason: 'DID_NOT_FIT',
      returnMethod: 'POST',
      postService: 'NOVA_POST',
      cashRefundMethod: 'CARD_TRANSFER',
      cardNumber: '4111111111111111',
    });
    expect(bad.status).toBe(400); // canceled line has nothing to return
    const candleLine = v.lines.find((l: any) => l.itemId === candles).id;
    const rr = await call('POST', `/orders/${o.body.token}/returns`, {
      lines: [{ orderLineId: candleLine, quantity: 2 }],
      reason: 'DID_NOT_FIT',
      comment: 'Колір не пасує',
      returnMethod: 'POST',
      postService: 'NOVA_POST',
      cashRefundMethod: 'CARD_TRANSFER',
      cardNumber: '4111 1111 1111 1111',
    });
    expect(rr.status).toBe(200);
    const stored = await prisma.returnRequest.findUniqueOrThrow({ where: { id: rr.body.id } });
    expect(stored.cardNumberEnc).not.toContain('4111');
    expect(stored.cardLast4).toBe('1111');

    const detail = await call('GET', `/admin/returns/${rr.body.id}`, undefined, cookie);
    expect(detail.body.cardNumber).toBe('4111 1111 1111 1111');
    expect(detail.body.amount).toBe(84000);
    await call('POST', `/admin/returns/${rr.body.id}/approve`, {}, cookie);
    expect((await messages('MT-06'))[0].body).toContain('схвалено');
    await call('POST', `/admin/returns/${rr.body.id}/received`, {}, cookie);
    await call('POST', `/admin/returns/${rr.body.id}/cash-returned`, { how: 'CARD_TRANSFER' }, cookie);
    const done = await prisma.returnRequest.findUniqueOrThrow({ where: { id: rr.body.id } });
    expect(done.status).toBe('REFUNDED');
    expect(done.cardNumberEnc).toBeNull(); // erased once the money is returned
  });

  it('online pickup order not collected in 3 days is canceled and refunded (BR-24)', async () => {
    const angel = await itemId('Керамічний ангел');
    const o = await call('POST', '/orders', {
      lines: [{ itemId: angel, quantity: 2 }],
      fulfilment: 'PICKUP',
      paymentMethod: 'ONLINE',
      customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' },
    });
    await pay(o.body.paymentId);
    await prisma.order.updateMany({ data: { pickupDeadline: new Date(Date.now() - 1000) } });
    await cancelUncollectedPickups();
    expect((await prisma.refund.findFirstOrThrow()).reason).toBe('PICKUP_EXPIRED');
    await processDueRefunds();
    const v = (await call('GET', `/orders/${o.body.token}`)).body;
    expect(v.status).toBe('CANCELED');
    expect(v.refunds[0]).toMatchObject({ amount: 56000, status: 'DONE' });
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(4);
  });

  it('does not oversell (BR-10)', async () => {
    const cup = await itemId('Чашка «Сніжинка»'); // stock 2
    const r = await call('POST', '/orders', { lines: [{ itemId: cup, quantity: 3 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'А', phone: '0631112233', email: 'a@example.com' } });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('sold_out');
  });

  it('owner cancels for a wrong stock count: refund and stock set to 0 (FR-50)', async () => {
    const cookie = await ownerCookie();
    const angel = await itemId('Керамічний ангел');
    const o = await call('POST', '/orders', { lines: [{ itemId: angel, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'ONLINE', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    await pay(o.body.paymentId);
    const id = (await prisma.order.findFirstOrThrow()).id;
    const r = await call('POST', `/admin/orders/${id}/cancel`, { reason: 'Товару немає в наявності' }, cookie);
    expect(r.body.refunded).toBe(28000);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: angel } })).stock).toBe(0);
  });
});

describe('delivery charge set by the owner', () => {
  const itemId = async (name: string) => (await prisma.item.findFirstOrThrow({ where: { name } })).id;
  const save = async (change: Record<string, unknown>, cookie?: string) => {
    cookie ??= await ownerCookie();
    const s = (await call('GET', '/admin/settings', undefined, cookie)).body;
    return call('PUT', '/admin/settings', { ...s, costumePrice: s.costumePrice / 100, bookingFee: s.bookingFee / 100, deposit: s.deposit / 100, ...change }, cookie);
  };

  it('prices a parcel by the owner’s bands, and a new table applies to new quotes', async () => {
    const lines = [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 2 }]; // 0.6 kg
    expect((await call('POST', '/orders/quote', { lines, fulfilment: 'POST' })).body.deliveryCharge).toBe(7000);
    const r = await save({ deliveryRates: [{ upToGrams: 1000, price: 12000 }, { upToGrams: 30000, price: 20000 }] });
    expect(r.status).toBe(200);
    expect(r.body.deliveryRates).toHaveLength(2);
    expect((await call('POST', '/orders/quote', { lines, fulfilment: 'POST' })).body.deliveryCharge).toBe(12000);
  });

  it('refuses a table with a gap at the heavy end or bands out of order', async () => {
    const cookie = await ownerCookie(); // a second sign-in code within seconds is refused
    expect((await save({ deliveryRates: [{ upToGrams: 1000, price: 5000 }] }, cookie)).status).toBe(400);
    expect((await save({ deliveryRates: [{ upToGrams: 2000, price: 5000 }, { upToGrams: 1000, price: 6000 }, { upToGrams: 30000, price: 7000 }] }, cookie)).status).toBe(400);
  });

  it('tells the owner where to send a post order, and who collects it (FR-18)', async () => {
    const lines = [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 1 }];
    const o = await call('POST', '/orders', {
      lines, fulfilment: 'POST', paymentMethod: 'ONLINE', city: 'Львів', branch: 'Відділення №12', recipientName: 'Ірина Мельник', recipientPhone: '0501112233',
      customer: { name: 'Олена Коваль', phone: '+380671234567', email: 'o@example.com' },
    });
    await pay(o.body.paymentId);
    const body = (await messages('MT-04'))[0].body;
    expect(body).toContain('Нова пошта, Львів, Відділення №12');
    expect(body).toContain('Ірина Мельник');
  });

  it('lets only a sent post order be marked received', async () => {
    const r = await call('POST', '/orders', { lines: [{ itemId: await itemId('Свічки «Хвоя»'), quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    expect(r.status).toBe(200);
    const o = await prisma.order.findFirstOrThrow({ where: { accessToken: r.body.token } });
    expect((await call('POST', `/admin/orders/${o.id}/received`, {}, await ownerCookie())).status).toBe(409);
  });
});

describe('stock and the item editor (BR-10)', () => {
  async function editor() {
    const item = await prisma.item.findFirstOrThrow({ where: { name: 'Керамічний ангел' }, include: { categories: true } });
    const cookie = await ownerCookie();
    // what the form holds from the moment it was opened
    const form = {
      name: item.name,
      description: item.description,
      price: item.price / 100,
      weightKg: item.weightGrams / 1000,
      returnable: item.returnable,
      categoryIds: item.categories.map((c) => c.categoryId),
      stockSeen: item.stock,
      stock: item.stock,
    };
    const save = (change: Partial<typeof form>) => call('PUT', `/admin/items/${item.id}`, { ...form, ...change }, cookie);
    const orderOne = () =>
      call('POST', '/orders', { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олег', phone: '0631112233', email: 'oleh@example.com' } });
    const now = () => prisma.item.findUniqueOrThrow({ where: { id: item.id } });
    return { stock: item.stock, save, orderOne, now };
  }

  it('saving other details keeps what orders took since the form was opened', async () => {
    const { stock, save, orderOne, now } = await editor();
    expect((await orderOne()).status).toBe(200);
    const r = await save({ name: 'Ангел' });
    expect(r.body).toEqual({ stock: stock - 1 });
    expect(await now()).toMatchObject({ name: 'Ангел', stock: stock - 1 });
  });

  it('applies a new count when nothing moved', async () => {
    const { save, now } = await editor();
    expect((await save({ stock: 9 })).body).toEqual({ stock: 9 });
    expect((await now()).stock).toBe(9);
  });

  it('refuses a new count, saving nothing, when the stock moved meanwhile', async () => {
    const { stock, save, orderOne, now } = await editor();
    await orderOne();
    const r = await save({ stock: 9, name: 'Ангел' });
    expect([r.status, r.body.error.code, r.body.error.details]).toEqual([409, 'stock_changed', { stock: stock - 1 }]);
    expect(await now()).toMatchObject({ name: 'Керамічний ангел', stock: stock - 1 });
  });
});
