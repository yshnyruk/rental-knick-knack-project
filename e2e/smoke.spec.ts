/**
 * Every page, opened directly, must draw something and raise no script error and no blocked resource.
 * The preview sends the production Content-Security-Policy, so an outside script, font or image fails here.
 */
import { devices, expect, test } from '@playwright/test';
import { COOKIE, walk } from './walk.mjs';

test('every page opens', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  for (const { who, cookie, paths } of await walk()) {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    if (cookie) await context.addCookies([{ name: COOKIE, value: cookie, url: baseURL! }]);
    const page = await context.newPage();
    let at = '';
    page.on('pageerror', (e) => problems.push(`${who} ${at}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && problems.push(`${who} ${at}: ${m.text()}`));
    for (const path of paths) {
      at = path;
      await page.goto(path, { waitUntil: 'networkidle' });
      if (!(await page.locator('#root').innerText()).trim()) problems.push(`${who} ${path}: blank page`);
    }
    await context.close();
  }
  expect(problems).toEqual([]);
});
