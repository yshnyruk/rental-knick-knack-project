/**
 * The way to paying: placing a booking or order must end on the next step, not back on an emptied basket.
 */
import { expect, test, type Page } from '@playwright/test';

const contact = { name: 'Тест Клієнт', phone: '0671234567', email: 'test@example.com' };

/** Puts something in the basket or cart as the shop itself stores it, with contacts already typed. */
async function fill(page: Page, key: 'nazva.basket' | 'nazva.cart', value: unknown) {
  await page.goto('/');
  await page.evaluate(([entries]) => entries.forEach(([k, v]) => localStorage.setItem(k, v)), [
    [
      [key, JSON.stringify(value)],
      ['nazva.contact', JSON.stringify(contact)],
    ],
  ]);
}

const firstId = async (page: Page, list: 'costumes' | 'items') => (await (await page.request.get(`/api/${list}`)).json())[list][0].id as string;

/** A free day inside the booking window, as the shop counts days. */
async function dayFromToday(page: Page, days: number) {
  const { today } = await (await page.request.get('/api/shop')).json();
  return new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

test('a booking goes to payment, and paying confirms it', async ({ page }) => {
  await fill(page, 'nazva.basket', { date: await dayFromToday(page, 7), costumeIds: [await firstId(page, 'costumes')] });
  await page.goto('/checkout');
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/pay\//);
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/dev\/bank\//); // the fake bank's page
  await page.getByRole('button', { name: 'Оплатити', exact: true }).click();
  await expect(page).toHaveURL(/\/b\/[^/]+\/time/);
});

test('an online order goes to payment, and paying confirms it', async ({ page }) => {
  await fill(page, 'nazva.cart', { lines: { [await firstId(page, 'items')]: 1 } });
  await page.goto('/order');
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/pay\//);
  await page.getByRole('button', { name: /^Сплатити/ }).click();
  await expect(page).toHaveURL(/\/dev\/bank\//);
  await page.getByRole('button', { name: 'Оплатити', exact: true }).click();
  await expect(page).toHaveURL(/\/o\/[^/]+\/confirmed/);
});

test('a cash order goes to its confirmation', async ({ page }) => {
  await fill(page, 'nazva.cart', { lines: { [await firstId(page, 'items')]: 1 } });
  await page.goto('/order');
  await page.getByRole('button', { name: /Готівкою при отриманні/ }).click();
  await page.getByRole('button', { name: 'Оформити' }).click();
  await expect(page).toHaveURL(/\/o\/[^/]+\/confirmed/);
});

test('checkout with nothing chosen goes back to the basket', async ({ page }) => {
  await page.goto('/checkout');
  await expect(page).toHaveURL(/\/basket$/);
  await page.goto('/order');
  await expect(page).toHaveURL(/\/cart$/);
});
