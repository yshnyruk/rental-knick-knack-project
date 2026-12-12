/**
 * Screens whose contents, wording or layout depend on the data or the window: the owner's Today card, the new-booking
 * step label, the tab bars at laptop width, and the shop name from settings.
 */
import { expect, test, type Page } from '@playwright/test';
import { COOKIE, signIn } from './walk.mjs';

const customer = { name: 'Тест Клієнт', phone: '0671234568', email: 'screens@example.com' };

// One sign-in for the file: asking for a second code right after the first makes the app wait out its resend delay.
let ownerCookie: string;
test.beforeAll(async () => {
  ownerCookie = await signIn('owner@example.com', 'owner');
});

async function signInAsOwner(page: Page, baseURL: string) {
  await page.context().addCookies([{ name: COOKIE, value: ownerCookie, url: baseURL }]);
}

test('Today shows the pickups card chip and button only when someone picks up', async ({ page, baseURL }) => {
  // A cash-on-pickup order waits for collection, so the page has work to show but no costume pickup today.
  const { items } = await (await page.request.get('/api/items')).json();
  const order = await page.request.post('/api/orders', {
    data: { lines: [{ itemId: items[0].id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer },
  });
  expect(order.ok()).toBeTruthy();
  await signInAsOwner(page, baseURL!);
  await page.goto('/admin');
  const card = page.locator('.task', { hasText: 'Видачі сьогодні' });
  await expect(card.getByText('Немає видач')).toBeVisible();
  await expect(card.getByText('Заброньовано')).toHaveCount(0);
  await expect(card.getByText('Відкрити')).toHaveCount(0);

  const { today } = await (await page.request.get('/api/shop')).json();
  const { costumes } = await (await page.request.get('/api/costumes')).json();
  const bookingRes = await page.request.post('/api/bookings', { data: { date: today, costumeIds: [costumes[0].id], customer } });
  expect(bookingRes.ok()).toBeTruthy();
  const booking = await bookingRes.json();
  // The mock bank confirms the booking before this call answers.
  const pay = await page.request.post('/api/dev/bank/pay', { data: { paymentId: booking.paymentId, scenario: 'pay' } });
  expect(pay.ok()).toBeTruthy();
  expect((await pay.json()).status).toBe('PAID');
  await page.goto('/admin');
  await expect(card.getByText('Заброньовано')).toBeVisible();
  await expect(card.getByText('Відкрити')).toBeVisible();
});

test('every new booking step reads "Крок N з 4" with matching progress bars', async ({ page, baseURL }) => {
  await signInAsOwner(page, baseURL!);
  await page.goto('/admin/bookings/new');
  const bars = (n: number) => page.getByRole('progressbar', { name: `Крок ${n} з 4` });
  const label = page.getByText('Крок 1 з 4');
  await expect(label).toBeVisible();
  // Upper-cased, the Cyrillic "з" is drawn like the digit 3 ("КРОК 1 3 4").
  expect(await label.evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
  await expect(bars(1).locator('i.on')).toHaveCount(1);
  await expect(bars(1).locator('i')).toHaveCount(4);

  await page.locator('.n-day.is-free').first().click();
  await page.getByRole('button', { name: /^Далі/ }).click();
  // from step 2 the chosen day follows the step in the label
  await expect(page.getByText(/^Крок 2 з 4 · /)).toBeVisible();
  await expect(bars(2).locator('i.on')).toHaveCount(2);
  await page.locator('.n-listrow[aria-pressed]').first().click();
  await page.getByRole('button', { name: /^Далі/ }).click();
  await expect(page.getByText(/^Крок 3 з 4 · /)).toBeVisible();
  await expect(bars(3).locator('i.on')).toHaveCount(3);
  await page.getByLabel("Ім'я").fill(customer.name);
  await page.getByLabel('Телефон').fill(customer.phone);
  await page.getByRole('button', { name: 'Далі' }).click();
  await expect(page.getByText(/^Крок 4 з 4 · /)).toBeVisible();
  await expect(bars(4).locator('i.on')).toHaveCount(4);
});

test('at laptop width the customer tab bar shares the shop bar row on every tab page and marks the active tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of ['/', '/items', '/mine', '/profile']) {
    await page.goto(path);
    const bar = (await page.locator('.n-topbar').first().boundingBox())!;
    const tabs = (await page.locator('.n-tabbar').boundingBox())!;
    expect(tabs.y, path).toBeGreaterThanOrEqual(bar.y);
    expect(tabs.y + tabs.height, path).toBeLessThanOrEqual(bar.y + bar.height);
    // the active tab has a tinted background of its own, not only a colour
    const active = await page.locator('.n-tab.is-active').evaluate((e) => getComputedStyle(e).backgroundColor);
    const idle = await page.locator('.n-tab:not(.is-active)').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(active, path).not.toBe(idle);
  }
  // pages without a tab bar keep their sticky bar at the very top
  await page.goto('/basket');
  await expect(page.locator('.n-topbar.sticky').first()).toHaveCSS('top', '0px');
  await page.goto('/');
  const button = (await page.getByRole('button', { name: 'Оберіть дату' }).boundingBox())!;
  const hint = (await page.getByText('щоб побачити вільні костюми').boundingBox())!;
  expect(hint.x - (button.x + button.width)).toBeLessThan(40);
});

test('the owner keeps its sidebar from 960px and its bottom bar below, at laptop width', async ({ page, baseURL }) => {
  await signInAsOwner(page, baseURL!);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/admin');
  const side = (await page.locator('.n-tabbar').boundingBox())!;
  expect(side.height).toBeGreaterThan(250);
  expect(side.width).toBeLessThan(300);
  await expect(page.locator('.n-tabbar .n-tab').first()).toHaveCSS('flex-direction', 'row');

  await page.setViewportSize({ width: 920, height: 800 });
  await page.goto('/admin');
  const bottom = (await page.locator('.n-tabbar').boundingBox())!;
  expect(bottom.height).toBeGreaterThan(60);
  expect(bottom.width).toBeGreaterThan(440);
  await expect(page.locator('.n-tabbar .n-tab').first()).toHaveCSS('flex-direction', 'column');
});

test('the shop name in the bar and the browser tab title come from settings, on every kind of page', async ({ page }) => {
  // Settings are read from the real API; only the name is swapped (a stand-in for editing it, which no screen does yet),
  // and the answer is held until the test has looked at the bar, so a name typed into the code or a placeholder would show before it.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/shop', async (route) => {
    const res = await route.fetch();
    await held;
    await route.fulfill({ response: res, json: { ...(await res.json()), shopName: 'Інша назва' } });
  });
  await page.goto('/');
  const wordmark = page.locator('.n-wordmark').first();
  await expect(wordmark).toBeVisible();
  expect((await wordmark.innerText()).trim()).toBe('');
  release();
  await expect(wordmark).toHaveText('Інша назва');
  await expect(page).toHaveTitle(/^Інша назва/);
  // the owner's sign-in page (no session) and a page without the wordmark
  await page.goto('/admin');
  await expect(page.locator('.n-wordmark')).toHaveText('Інша назва');
  await page.goto('/basket');
  await expect(page).toHaveTitle(/^Інша назва/);
});
