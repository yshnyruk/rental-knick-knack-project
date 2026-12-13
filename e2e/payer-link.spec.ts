/**
 * A client who has paid leaves with the address of their own booking or order (decisions.md, «Every payer leaves with their link»): shown and copyable on the
 * confirmation, kept on the paying device and listed in «Мої» while it still opens, and honest about a missing email.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { COOKIE, signIn } from './walk.mjs';

// Sign-in codes are rate-limited per address, so each role signs in once for the whole file.
let ownerSession: Promise<string> | undefined;
const ownerCookie = () => (ownerSession ??= signIn('owner@example.com', 'owner'));
const asOwner = (owner: string) => ({ cookie: `${COOKIE}=${owner}` });

const contact = { name: 'Оплата Посилання', phone: '0671234569', email: 'payer-link@example.com' };

/** A browser that may read the clipboard, as a phone user pressing «Копіювати» would. */
async function payer(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  return { context, page };
}

const firstId = async (page: Page, list: 'costumes' | 'items') => (await (await page.request.get(`/api/${list}`)).json())[list][0].id as string;

async function setStorage(page: Page, entries: Record<string, unknown>) {
  await page.goto('/');
  await page.evaluate((e) => Object.entries(e).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))), entries);
}

async function dayFromToday(page: Page, days: number) {
  const { today } = await (await page.request.get('/api/shop')).json();
  return new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const copiedPath = async (page: Page) => new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname;

/** From the checkout page: place the hold, then pay on the payment page at the fake bank. From the payment page itself, pass `fromPayment`. */
async function payAtFakeBank(page: Page, fromPayment = false) {
  if (!fromPayment) {
    await page.getByRole('button', { name: /^Сплатити/ }).click();
    await expect(page).toHaveURL(/\/pay\//);
  }
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/dev\/bank\//);
  await page.getByRole('button', { name: 'Оплатити', exact: true }).click();
}

test('a guest pays a booking, copies the link, finds it in «Мої», and the owner replacing it drops the row', async ({ browser, baseURL, request }) => {
  const { context, page } = await payer(browser, baseURL!);
  await setStorage(page, { 'nazva.basket': { date: await dayFromToday(page, 12), costumeIds: [await firstId(page, 'costumes')] }, 'nazva.contact': contact });
  await page.goto('/checkout');
  await payAtFakeBank(page);
  await expect(page).toHaveURL(/\/b\/([^/]+)\/time/);
  const token = /\/b\/([^/]+)\/time/.exec(page.url())![1];
  await page.getByRole('button', { name: 'Вказати пізніше' }).click();

  // C-07: the link, its warning, and the confirmation email line that stays
  await expect(page.getByText('Ваше посилання')).toBeVisible();
  const shown = page.getByTestId('your-link');
  await expect(shown).toHaveText(/…[A-Za-z0-9_-]{4}$/);
  expect(await shown.innerText()).not.toContain(token);
  await expect(page.getByText('хто його має, може змінити або скасувати')).toBeVisible();
  await expect(page.getByText('Підтвердження надіслано на')).toBeVisible();
  await expect(page.getByText('Збережено на цьому пристрої — знайдете в «Мої».')).toBeVisible();
  await expect(page.getByText('Ми не маємо вашого email')).toHaveCount(0);
  await page.getByRole('button', { name: 'Копіювати' }).click();
  await expect(page.getByText('Скопійовано')).toBeVisible();
  expect(await copiedPath(page)).toBe(`/b/${token}`);

  // «Мої» for a guest: the booking, with its live status
  await page.goto('/mine');
  const kept = page.getByTestId('device-links');
  await expect(kept.getByText('На цьому пристрої')).toBeVisible();
  await expect(kept.getByText('Заброньовано')).toBeVisible();
  // tapping the row opens the booking page itself
  await kept.locator('a').first().click();
  await expect(page).toHaveURL(new RegExp(`/b/${token}$`));
  await expect(page.getByRole('heading', { name: 'Костюми' })).toBeVisible();
  await page.goto('/mine');
  await expect(page.getByRole('button', { name: 'Напишіть нам' })).toBeVisible();
  await expect(page.getByText('у листі')).toHaveCount(0);

  // the owner gives the client a new link: the kept one no longer opens, so the row goes
  const owner = await ownerCookie();
  const rows = (await (await request.get('/api/admin/bookings', { headers: asOwner(owner) })).json()) as { id: string; name: string }[];
  const id = rows.find((r) => r.name === contact.name)!.id;
  expect((await request.post(`/api/admin/bookings/${id}/new-link`, { data: {}, headers: asOwner(owner) })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('device-links')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('nazva.links'))).toBeNull();

  // the old link now says not found, and offers a way to reach the shop
  await page.goto(`/b/${token}`);
  await expect(page.getByText('Не знайдено', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Напишіть нам' }).click();
  await expect(page.getByRole('dialog').getByText("Зв'язатися з нами")).toBeVisible();
  await context.close();
});

test('a cash-on-pickup order shows its link at once, keeps it in «Мої», and «Забути» removes it', async ({ browser, baseURL, request }) => {
  const { context, page } = await payer(browser, baseURL!);
  await setStorage(page, { 'nazva.cart': { lines: { [await firstId(page, 'items')]: 1 } }, 'nazva.contact': contact });
  await page.goto('/order');
  await page.getByRole('button', { name: /Готівкою при отриманні/ }).click();
  await page.getByRole('button', { name: 'Оформити' }).click();
  await expect(page).toHaveURL(/\/o\/([^/]+)\/confirmed/);
  const token = /\/o\/([^/]+)\/confirmed/.exec(page.url())![1];
  try {
    await expect(page.getByText('Ваше посилання')).toBeVisible();
    await page.getByRole('button', { name: 'Копіювати' }).click();
    expect(await copiedPath(page)).toBe(`/o/${token}`);

    await page.goto('/mine');
    const kept = page.getByTestId('device-links');
    await expect(kept.getByText('Оформлено')).toBeVisible();
    await kept.getByRole('button', { name: 'Забути' }).click();
    await expect(page.getByTestId('device-links')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('device-links')).toHaveCount(0);
  } finally {
    // the database is shared by the whole run: give the item's stock back
    await request.post(`/api/orders/${token}/cancel`, { data: { lines: 'ALL' } });
    await context.close();
  }
});

test('an online order shows its link after paying, and a canceled order drops from «Мої»', async ({ browser, baseURL, request }) => {
  const { context, page } = await payer(browser, baseURL!);
  await setStorage(page, { 'nazva.cart': { lines: { [await firstId(page, 'items')]: 1 } }, 'nazva.contact': contact });
  await page.goto('/order');
  await payAtFakeBank(page);
  await expect(page).toHaveURL(/\/o\/([^/]+)\/confirmed/);
  const token = /\/o\/([^/]+)\/confirmed/.exec(page.url())![1];
  await expect(page.getByText('Ваше посилання')).toBeVisible();
  await page.getByRole('button', { name: 'Копіювати' }).click();
  expect(await copiedPath(page)).toBe(`/o/${token}`);

  await page.goto('/mine');
  await expect(page.getByTestId('device-links').getByText('Оформлено')).toBeVisible();
  expect((await request.post(`/api/orders/${token}/cancel`, { data: { lines: 'ALL' } })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('device-links')).toHaveCount(0);
  await context.close();
});

test('a cash-on-delivery order shows its link once the prepayment is paid', async ({ browser, baseURL, request }) => {
  const { context, page } = await payer(browser, baseURL!);
  await setStorage(page, { 'nazva.cart': { lines: { [await firstId(page, 'items')]: 1 } }, 'nazva.contact': contact });
  await page.goto('/order');
  await page.getByRole('button', { name: 'Доставка поштою' }).click();
  await page.getByLabel('Місто').fill('Львів');
  await page.getByLabel('Відділення або поштомат').fill('Відділення 5');
  await page.getByRole('button', { name: /Накладений платіж/ }).click();
  await payAtFakeBank(page);
  await expect(page).toHaveURL(/\/o\/([^/]+)\/confirmed/);
  const token = /\/o\/([^/]+)\/confirmed/.exec(page.url())![1];
  try {
    await expect(page.getByText('Ваше посилання')).toBeVisible();
    await page.getByRole('button', { name: 'Копіювати' }).click();
    expect(await copiedPath(page)).toBe(`/o/${token}`);
    await page.goto('/mine');
    await expect(page.getByTestId('device-links').getByText('Оформлено')).toBeVisible();
  } finally {
    await request.post(`/api/orders/${token}/cancel`, { data: { lines: 'ALL' } });
    await context.close();
  }
});

test('only well-formed saved links are read, and signing out of an account clears the list', async ({ browser, baseURL }) => {
  const { context, page } = await payer(browser, baseURL!);
  const good = 'A'.repeat(32);
  await setStorage(page, { 'nazva.links': [{ kind: 'b', token: 'short', savedAt: 1 }, { kind: 'b', token: '../../admin/x'.padEnd(32, 'x'), savedAt: 2 }, { kind: 'o', token: good, savedAt: 3 }] });
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  await page.goto('/mine');
  // the one well-formed secret is asked about (and answers not found, so it goes); nothing else is
  await expect(page.getByTestId('device-links')).toHaveCount(0);
  expect(requests.filter((p) => p.startsWith('/api/orders/') || p.startsWith('/api/bookings/'))).toEqual([`/api/orders/${good}`]);

  // a signed-in customer: «Вийти» forgets what this device kept
  const fresh = 'B'.repeat(32);
  await page.evaluate((t) => localStorage.setItem('nazva.links', JSON.stringify([{ kind: 'b', token: t, savedAt: 1 }])), fresh);
  await context.addCookies([{ name: COOKIE, value: await signIn('payer-link@example.com', 'customer'), url: baseURL! }]);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => localStorage.getItem('nazva.links'))).toBeNull();
  await context.close();
});

test('an owner-entered booking without an email, paid from its link, says the client has no email on record', async ({ page, request }) => {
  const owner = await ownerCookie();
  const costume = (await (await request.get('/api/costumes')).json()).costumes[2];
  let held: { id: string; link: string } | undefined;
  for (let ahead = 20; ahead < 70 && !held; ahead++) {
    const date = new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10);
    const r = await request.post('/api/admin/bookings', { data: { date, costumeIds: [costume.id], customer: { name: 'Без Пошти', phone: `067${String(Date.now()).slice(-7)}`, email: null }, markPaid: false }, headers: asOwner(owner) });
    if (r.ok()) held = await r.json();
  }
  const token = new URL(held!.link).pathname.slice('/b/'.length);
  const { pendingPaymentId } = await (await request.get(`/api/bookings/${token}`)).json();
  await page.goto(`/pay/${pendingPaymentId}`);
  await payAtFakeBank(page, true);
  await expect(page).toHaveURL(/\/b\/[^/]+\/time/);
  await page.getByRole('button', { name: 'Вказати пізніше' }).click();
  await expect(page.getByText('Ваше посилання')).toBeVisible();
  await expect(page.getByText('Ми не маємо вашого email — збережіть посилання зараз')).toBeVisible();
  await expect(page.getByText('Підтвердження надіслано на')).toHaveCount(0);
});

/**
 * O-06 up to step 4 with «Надіслати посилання на оплату» picked, on next month's first day with a free costume. Never today, so nothing booked here
 * lands on the owner's Today card, which the Today test after this file reads. The day comes from the availability API, because the calendar draws
 * every day green until that month's availability arrives, and a click in that moment can land on a day that turns out full.
 */
async function ownerAtStepFour(page: Page, baseURL: string, client: { name: string; phone: string; email?: string }) {
  await page.context().addCookies([{ name: COOKIE, value: await ownerCookie(), url: baseURL }]);
  const { today } = (await (await page.request.get('/api/shop')).json()) as { today: string };
  const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1));
  const month = next.toISOString().slice(0, 7);
  const { total, taken } = (await (await page.request.get(`/api/admin/availability?month=${month}`)).json()) as { total: number; taken: Record<string, number> };
  const days = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`).find((d) => (taken[d] ?? 0) < total);
  expect(day, `a day in ${month} with a free costume`).toBeDefined();
  await page.goto('/admin/bookings/new');
  await page.getByRole('button', { name: 'Наступний місяць' }).click();
  await page.getByRole('button', { name: day!, exact: true }).click();
  await page.getByRole('button', { name: /^Далі/ }).click();
  await page.locator('.n-listrow[aria-pressed]').first().click();
  await page.getByRole('button', { name: /^Далі/ }).click();
  await page.getByLabel("Ім'я").fill(client.name);
  await page.getByLabel('Телефон').fill(client.phone);
  if (client.email) await page.getByLabel(/^Email/).fill(client.email);
  await page.getByRole('button', { name: 'Далі' }).click();
  await page.getByRole('button', { name: /^Надіслати посилання на оплату/ }).click();
}

// Step 4 may promise the MT-01 confirmation only when the owner typed an email: BR-31 sends nothing to a booking without one.
// The owner reads messages named in words: no document code on these screens (decisions.md, «No document codes in what people see»).
const DOC_CODE = /\b(?:MT|BR|FR|UC|BP)-\d/;
test('the owner, entering a booking without an email, is told on step 4 and when done to send the client the link', async ({ page, baseURL }) => {
  await ownerAtStepFour(page, baseURL!, { name: 'Без Листа', phone: '0671234570' });
  await expect(page.getByText('Email не вказано — підтвердження не надсилаємо. Після створення надішліть клієнтові посилання на бронювання.')).toBeVisible();
  await expect(page.getByText('Клієнт отримає підтвердження')).toHaveCount(0);
  await expect(page.getByText(DOC_CODE)).toHaveCount(0);
  const create = page.getByRole('button', { name: 'Створити', exact: true });
  await expect(create).toBeVisible();
  await create.click();
  await expect(page.getByText('Без email — надішліть клієнтові посилання')).toBeVisible();
  await expect(page.getByText('повідомлення не надіслано')).toHaveCount(0);
  await expect(page.getByText(DOC_CODE)).toHaveCount(0);
});

test('the owner, entering a booking with an email, is told on step 4 and when done that the client gets the confirmation', async ({ page, baseURL }) => {
  await ownerAtStepFour(page, baseURL!, { name: 'З Листом', phone: '0671234571', email: 'owner-entered@example.com' });
  await expect(page.getByText('Клієнт отримає підтвердження на email із посиланням на бронювання.')).toBeVisible();
  await expect(page.getByText('Email не вказано')).toHaveCount(0);
  await expect(page.getByText(DOC_CODE)).toHaveCount(0);
  const create = page.getByRole('button', { name: 'Створити й надіслати', exact: true });
  await expect(create).toBeVisible();
  await create.click();
  await expect(page.getByText('Підтвердження надіслано на email')).toBeVisible();
  await expect(page.getByText(DOC_CODE)).toHaveCount(0);
});
