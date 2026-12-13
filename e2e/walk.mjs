/**
 * Every page of the app, reached directly (as when someone refreshes or follows a link), for the three
 * kinds of visitor. Shared by the Playwright smoke test and by `npm run e2e:walk` (e2e/walk-pages.mjs).
 */
const WEB = process.env.WEB ?? 'http://localhost:5173';
export const COOKIE = 'nazva_session';

async function api(method, path, { body, cookie } = {}) {
  let res;
  try {
    res = await fetch(`${WEB}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie: `${COOKIE}=${cookie}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      // a stalled answer fails after 20 s instead of holding the run until its time limit
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    // the rejection (a bare TimeoutError, or a refused connection) carries no request of its own
    throw new Error(`${method} ${path}: ${e instanceof Error ? e.message : e}`, { cause: e });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return { json, headers: res.headers };
}

export async function signIn(email, as) {
  let json;
  // a code was asked for a moment ago (an earlier run): wait out the resend delay
  for (let tries = 0; !json; tries++) {
    try {
      json = (await api('POST', '/auth/code', { body: { email, as } })).json;
    } catch (e) {
      const wait = /too_soon.*"retryInMs":(\d+)/.exec(String(e))?.[1];
      if (!wait || tries > 2) throw e;
      await new Promise((r) => setTimeout(r, Number(wait) + 200));
    }
  }
  const verify = await api('POST', '/auth/verify', { body: { email, code: json.devCode, as } });
  return new RegExp(`${COOKIE}=([^;]+)`).exec(verify.headers.get('set-cookie'))[1];
}

/** Makes a booking, an order and a return to open, and says where to go as whom. */
export async function walk() {
  const run = Date.now();
  const customer = { name: 'Тест Клієнт', phone: `067${String(run).slice(-7)}`, email: `walk-${run}@example.com` };
  const costumes = (await api('GET', '/costumes')).json.costumes;
  // the item with most stock, one of it, so the walk can run again on the same data
  const items = (await api('GET', '/items')).json.items.sort((a, b) => b.stock - a.stock);

  // the first day this costume is free, so the walk can run again on the same data
  let day, booking;
  for (let ahead = 3; !booking; ahead++) {
    day = new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10);
    try {
      booking = (await api('POST', '/bookings', { body: { date: day, costumeIds: [costumes[0].id], customer } })).json;
    } catch (e) {
      if (!String(e).includes('costume_taken') || ahead > 55) throw e;
    }
  }
  await api('POST', '/dev/bank/pay', { body: { paymentId: booking.paymentId, scenario: 'pay' } });
  const order = (await api('POST', '/orders', {
    body: { lines: [{ itemId: items[0].id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer },
  })).json;

  const owner = await signIn('owner@example.com', 'owner');
  const asOwner = { cookie: owner };
  const orderId = (await api('GET', '/admin/orders', asOwner)).json.orders.find((o) => o.number === order.number).id;
  await api('POST', `/admin/orders/${orderId}/collected`, { ...asOwner, body: {} });
  const detail = (await api('GET', `/orders/${order.token}`)).json;
  const ret = (await api('POST', `/orders/${order.token}/returns`, {
    body: { lines: [{ orderLineId: detail.lines[0].id, quantity: 1 }], reason: 'OTHER', returnMethod: 'IN_PERSON', cashRefundMethod: 'CASH' },
  })).json;
  const bookingId = (await api('GET', `/admin/bookings?date=${day}`, asOwner)).json[0].id;

  return [
    {
      who: 'a guest',
      cookie: null,
      paths: [
        '/', `/costumes/${costumes[0].id}`, '/items', `/items/${items[0].id}`, '/search', '/basket', '/cart', '/checkout', '/order',
        '/mine', '/profile', `/b/${booking.token}`, `/b/${booking.token}/confirmed`, `/o/${order.token}`, `/o/${order.token}/confirmed`, `/o/${order.token}/return`,
      ],
    },
    { who: 'a customer', cookie: await signIn(customer.email, 'customer'), paths: ['/mine', '/profile', `/b/${booking.token}`, `/o/${order.token}`] },
    {
      who: 'the owner',
      cookie: owner,
      paths: [
        '/admin', '/admin/bookings', '/admin/bookings/new', '/admin/occupancy', `/admin/bookings/${bookingId}`, '/admin/orders', `/admin/orders/${orderId}`,
        '/admin/returns', `/admin/returns/${ret.id}`, '/admin/payments', '/admin/catalog', `/admin/costumes/${costumes[0].id}`, `/admin/items/${items[0].id}`,
        '/admin/categories', '/admin/more',
      ],
    },
  ];
}
