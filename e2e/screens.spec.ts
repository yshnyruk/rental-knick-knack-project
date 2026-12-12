/**
 * Owner screens whose wording or contents depend on the data (REKK-5 review of the app's screens).
 */
import { expect, test, type Page } from '@playwright/test';

const customer = { name: 'Тест Клієнт', phone: '0671234568', email: 'screens@example.com' };

async function signInAsOwner(page: Page) {
  // A code asked for a moment ago (the previous test) must wait out its resend delay.
  let body: { devCode?: string } = {};
  for (let tries = 0; !body.devCode && tries < 3; tries++) {
    body = await (await page.request.post('/api/auth/code', { data: { email: 'owner@example.com', as: 'owner' } })).json();
    if (!body.devCode) await page.waitForTimeout(Number(/"retryInMs":(\d+)/.exec(JSON.stringify(body))?.[1] ?? 2000) + 200);
  }
  const devCode = body.devCode;
  await page.request.post('/api/auth/verify', { data: { email: 'owner@example.com', code: devCode, as: 'owner' } });
}

test('Today shows the pickups card chip and button only when someone picks up', async ({ page }) => {
  // A cash-on-pickup order waits for collection, so the page has work to show but no costume pickup today.
  const { items } = await (await page.request.get('/api/items')).json();
  const order = await page.request.post('/api/orders', {
    data: { lines: [{ itemId: items[0].id, quantity: 1 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer },
  });
  expect(order.ok()).toBeTruthy();
  await signInAsOwner(page);
  await page.goto('/admin');
  const card = page.locator('.task', { hasText: 'Видачі сьогодні' });
  await expect(card.getByText('Немає видач')).toBeVisible();
  await expect(card.getByText('Заброньовано')).toHaveCount(0);
  await expect(card.getByText('Відкрити')).toHaveCount(0);

  const { today } = await (await page.request.get('/api/shop')).json();
  const { costumes } = await (await page.request.get('/api/costumes')).json();
  const booking = await (await page.request.post('/api/bookings', { data: { date: today, costumeIds: [costumes[0].id], customer } })).json();
  await page.request.post('/api/dev/bank/pay', { data: { paymentId: booking.paymentId, scenario: 'pay' } });
  await page.goto('/admin');
  await expect(card.getByText('Заброньовано')).toBeVisible();
  await expect(card.getByText('Відкрити')).toBeVisible();
});

test('the new booking step reads "Крок N з 4" with matching progress bars', async ({ page }) => {
  await signInAsOwner(page);
  await page.goto('/admin/bookings/new');
  const label = page.getByText('Крок 1 з 4');
  await expect(label).toBeVisible();
  // Upper-cased, the Cyrillic "з" is drawn like the digit 3 ("КРОК 1 3 4").
  expect(await label.evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
  await expect(page.getByRole('progressbar', { name: 'Крок 1 з 4' }).locator('i.on')).toHaveCount(1);
  await expect(page.getByRole('progressbar', { name: 'Крок 1 з 4' }).locator('i')).toHaveCount(4);
});

test('at laptop width the tab bar shares the shop bar row and the date hint sits by its button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const bar = (await page.locator('.n-topbar').first().boundingBox())!;
  const tabs = (await page.locator('.n-tabbar').boundingBox())!;
  expect(tabs.y).toBeGreaterThanOrEqual(bar.y);
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(bar.y + bar.height);
  const button = (await page.getByRole('button', { name: 'Оберіть дату' }).boundingBox())!;
  const hint = (await page.getByText('щоб побачити вільні костюми').boundingBox())!;
  expect(hint.x - (button.x + button.width)).toBeLessThan(40);
});

test('the shop name in the bar and the page title come from settings', async ({ page }) => {
  // Settings are read from the real API; only the name is swapped so a name typed into the code would show.
  await page.route('**/api/shop', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), shopName: 'Інша назва' } });
  });
  await page.goto('/');
  await expect(page.locator('.n-wordmark').first()).toHaveText('Інша назва');
  await expect(page).toHaveTitle(/^Інша назва/);
});
