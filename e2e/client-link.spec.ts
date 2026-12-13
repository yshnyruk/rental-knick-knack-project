/**
 * The owner sends a client the link to their booking or order: it is copied from O-05 or O-08, opens for
 * someone who is signed out, and «Нове посилання» stops the old one working.
 */
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { COOKIE, signIn } from './walk.mjs';

// Sign-in codes are rate-limited per address, so the owner signs in once for the whole file.
let ownerSession: Promise<string> | undefined;
const ownerCookie = () => (ownerSession ??= signIn('owner@example.com', 'owner'));
const asOwner = (owner: string) => ({ cookie: `${COOKIE}=${owner}` });

/** An owner-entered booking without an email: the case where the client would otherwise get no link at all. */
async function ownerBooking(request: APIRequestContext, owner: string) {
  const costume = (await (await request.get('/api/costumes')).json()).costumes[1];
  const customer = { name: 'Посилання Клієнт', phone: `067${String(Date.now()).slice(-7)}`, email: null };
  for (let ahead = 20; ahead < 70; ahead++) {
    const date = new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10);
    const r = await request.post('/api/admin/bookings', { data: { date, costumeIds: [costume.id], customer, markPaid: true }, headers: asOwner(owner) });
    if (r.ok()) return { ...((await r.json()) as { id: string; link: string }), shows: costume.name as string };
  }
  throw new Error('no free day for the test booking');
}

async function cashOrder(request: APIRequestContext, owner: string) {
  const item = (await (await request.get('/api/items')).json()).items[0];
  const customer = { name: 'Посилання Клієнт', phone: `067${String(Date.now()).slice(-7)}`, email: 'link-order@example.com' };
  const placed = await request.post('/api/orders', { data: { lines: [{ itemId: item.id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer } });
  const { token, number } = (await placed.json()) as { token: string; number: number };
  const rows = (await (await request.get('/api/admin/orders', { headers: asOwner(owner) })).json()).orders as { id: string; number: number }[];
  return { id: rows.find((o) => o.number === number)!.id, link: new URL(`/o/${token}`, 'http://x').pathname, shows: item.name as string };
}

/** What a browser with no sign-in and no cookies shows at this address. */
async function signedOut(browser: Browser, baseURL: string, path: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto(path, { waitUntil: 'networkidle' });
  const text = await page.locator('#root').innerText();
  await context.close();
  return text;
}

const copied = async (page: Page) => new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname;

async function run(browser: Browser, baseURL: string, owner: string, opts: { screen: string; prefix: '/b/' | '/o/'; link: string; shows: string }) {
  const token = new URL(opts.link, 'http://x').pathname.slice(opts.prefix.length);
  const context = await browser.newContext({ baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addCookies([{ name: COOKIE, value: owner, url: baseURL }]);
  const page = await context.newPage();
  await page.goto(opts.screen);

  const shown = page.getByTestId('client-link');
  await expect(shown).toHaveText(/…[A-Za-z0-9_-]{4}$/);
  expect(await shown.innerText()).not.toContain(token);

  await page.getByRole('button', { name: 'Копіювати' }).click();
  await expect(page.getByText('Скопійовано')).toBeVisible();
  expect(await copied(page)).toBe(`${opts.prefix}${token}`);
  // the guest page names what was booked or ordered; a blank page or an error state would not
  expect(await signedOut(browser, baseURL, `${opts.prefix}${token}`)).toContain(opts.shows);

  await page.getByRole('button', { name: 'Нове посилання' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Нове посилання' }).click();
  await expect(page.getByText('Посилання замінено')).toBeVisible();
  await page.getByRole('button', { name: 'Копіювати' }).click();
  const next = await copied(page);
  expect(next).not.toBe(`${opts.prefix}${token}`);
  expect(next.startsWith(opts.prefix)).toBe(true);

  expect(await signedOut(browser, baseURL, `${opts.prefix}${token}`)).toContain('не знайдено');
  expect(await signedOut(browser, baseURL, next)).toContain(opts.shows);
  await context.close();
}

test('the owner copies a booking link, a signed-out browser opens it, and a new link replaces it', async ({ browser, baseURL, request }) => {
  const owner = await ownerCookie();
  const b = await ownerBooking(request, owner);
  await run(browser, baseURL!, owner, { screen: `/admin/bookings/${b.id}`, prefix: '/b/', link: b.link, shows: b.shows });
});

test('the owner copies an order link, a signed-out browser opens it, and a new link replaces it', async ({ browser, baseURL, request }) => {
  const owner = await ownerCookie();
  const o = await cashOrder(request, owner);
  try {
    await run(browser, baseURL!, owner, { screen: `/admin/orders/${o.id}`, prefix: '/o/', link: o.link, shows: o.shows });
  } finally {
    // the database is shared by the whole run: give the item's stock back so the test can run again
    const current = ((await (await request.get(`/api/admin/orders/${o.id}`, { headers: asOwner(owner) })).json()) as { link: string }).link;
    await request.post(`/api/orders/${new URL(current).pathname.slice('/o/'.length)}/cancel`, { data: { lines: 'ALL' } });
  }
});

test('paying a booking started before a link replacement shows a paid screen and no link', async ({ page, request }) => {
  const owner = await ownerCookie();
  const costume = (await (await request.get('/api/costumes')).json()).costumes[2];
  // an owner-entered booking still waiting for its fee: the case the feature is for
  let held: { id: string; link: string } | undefined;
  for (let ahead = 20; ahead < 70 && !held; ahead++) {
    const date = new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10);
    const r = await request.post('/api/admin/bookings', { data: { date, costumeIds: [costume.id], customer: { name: 'Оплата Клієнт', phone: `067${String(Date.now()).slice(-7)}`, email: null }, markPaid: false }, headers: asOwner(owner) });
    if (r.ok()) held = await r.json();
  }
  const oldToken = new URL(held!.link).pathname.slice('/b/'.length);
  const { pendingPaymentId } = await (await request.get(`/api/bookings/${oldToken}`)).json();
  const replaced = await request.post(`/api/admin/bookings/${held!.id}/new-link`, { data: {}, headers: asOwner(owner) });
  expect(replaced.ok()).toBe(true);

  await page.goto(`/pay/${pendingPaymentId}`);
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/dev\/bank\//);
  await page.getByRole('button', { name: 'Оплатити', exact: true }).click();
  await expect(page.getByText('Оплату отримано')).toBeVisible();
  await expect(page).toHaveURL(/\/pay\//);
  expect(page.url()).not.toContain((await replaced.json()).link.split('/').pop());
});
