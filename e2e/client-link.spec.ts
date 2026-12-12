/**
 * The owner sends a client the link to their booking: it is copied from O-05, opens for someone who is
 * signed out, and «Нове посилання» stops the old one working.
 */
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { COOKIE, signIn } from './walk.mjs';

/** An owner-entered booking without an email: the case where the client would otherwise get no link at all. */
async function ownerBooking(request: APIRequestContext, owner: string) {
  const costumes = (await (await request.get('/api/costumes')).json()).costumes;
  const customer = { name: 'Посилання Клієнт', phone: `067${String(Date.now()).slice(-7)}`, email: null };
  for (let ahead = 20; ahead < 70; ahead++) {
    const date = new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10);
    const r = await request.post('/api/admin/bookings', { data: { date, costumeIds: [costumes[1].id], customer, markPaid: true }, headers: { cookie: `${COOKIE}=${owner}` } });
    if (r.ok()) return (await r.json()) as { id: string; link: string };
  }
  throw new Error('no free day for the test booking');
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

test('the owner copies a booking link, a signed-out browser opens it, and a new link replaces it', async ({ browser, baseURL, request }) => {
  const owner = await signIn('owner@example.com', 'owner');
  const { id, link } = await ownerBooking(request, owner);
  const token = new URL(link).pathname.slice('/b/'.length);

  const context = await browser.newContext({ baseURL: baseURL!, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addCookies([{ name: COOKIE, value: owner, url: baseURL! }]);
  const page = await context.newPage();
  await page.goto(`/admin/bookings/${id}`);

  const shown = page.getByTestId('client-link');
  await expect(shown).toHaveText(/…[A-Za-z0-9_-]{4}$/);
  expect(await shown.innerText()).not.toContain(token);

  await page.getByRole('button', { name: 'Копіювати' }).click();
  await expect(page.getByText('Скопійовано')).toBeVisible();
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.pathname).toBe(`/b/${token}`);
  expect(await signedOut(browser, baseURL!, copied.pathname)).not.toContain('не знайдено');

  await page.getByRole('button', { name: 'Нове посилання' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Нове посилання' }).click();
  await expect(page.getByText('Посилання замінено')).toBeVisible();
  await page.getByRole('button', { name: 'Копіювати' }).click();
  const next = new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname;
  expect(next).not.toBe(`/b/${token}`);

  expect(await signedOut(browser, baseURL!, `/b/${token}`)).toContain('не знайдено');
  expect(await signedOut(browser, baseURL!, next)).not.toContain('не знайдено');
  await context.close();
});
