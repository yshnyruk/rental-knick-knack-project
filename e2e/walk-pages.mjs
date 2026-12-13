/**
 * Every page of the app, opened directly (as when someone refreshes or follows a link), for each kind of visitor,
 * in Playwright's own headless Chromium. A fresh context per visitor; each page must draw something and raise
 * no script error and no blocked resource. Prints one line per page and exits 1 if any page has a problem.
 *   1. npm run e2e:serve          (another terminal)
 *   2. npm run e2e:walk           (this script)
 * The same pages are checked by the Playwright smoke test (e2e/smoke.spec.ts), which reads walk.mjs too.
 */
import { chromium, devices } from '@playwright/test';
import { COOKIE, walk } from './walk.mjs';

const WEB = process.env.WEB ?? 'http://localhost:5173';

const browser = await chromium.launch({ headless: true });
let failed = 0;
try {
  for (const { who, cookie, paths } of await walk()) {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: WEB });
    if (cookie) await context.addCookies([{ name: COOKIE, value: cookie, url: WEB }]);
    const page = await context.newPage();
    let problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    for (const path of paths) {
      problems = [];
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const blank = !(await page.locator('#root').innerText()).trim();
      if (blank) problems.push('blank page');
      if (problems.length) failed++;
      console.log(problems.length ? 'FAIL' : 'ok  ', who, path);
      for (const p of problems) console.log('       ', p.slice(0, 200));
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} page(s) with problems` : 'every page opens');
process.exit(failed ? 1 : 0);
