/**
 * Browser checks in your own browser (Dia), for when Playwright's Chromium isn't installed.
 *   1. Turn on "Allow remote debugging for this browser instance" at dia://inspect/#remote-debugging
 *   2. npm run e2e:serve          (another terminal)
 *   3. node e2e/dia.mjs walk      opens every page; prints what raised an error or was blocked
 * It works in a private browser context and attaches only to tabs it opens itself. Turn debugging off afterwards.
 * In your own script: import { open } from './dia.mjs'.
 */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { COOKIE, walk } from './walk.mjs';

const WEB = process.env.WEB ?? 'http://localhost:5173';
const PORT_FILE = process.env.DEVTOOLS_PORT_FILE ?? `${homedir()}/Library/Application Support/Dia/User Data/DevToolsActivePort`;

/** A private context on a phone-sized screen. page.problems collects script errors, console errors and blocked resources. */
export async function open() {
  const [port, path] = readFileSync(PORT_FILE, 'utf8').trim().split('\n');
  const browser = await puppeteer.connect({
    browserWSEndpoint: `ws://127.0.0.1:${port}${path}`,
    defaultViewport: null,
    // never your own tabs
    targetFilter: (t) => t.type() !== 'page' || t.url() === 'about:blank' || t.url() === '' || t.url().startsWith(WEB),
  });
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 412, height: 860, isMobile: true, hasTouch: true });
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(`${new URL(page.url()).pathname}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && page.problems.push(`${new URL(page.url()).pathname}: ${m.text()}`));
  page.end = async () => { await context.close().catch(() => {}); await browser.disconnect(); };
  return page;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === 'walk') {
  const page = await open();
  let failed = 0;
  try {
    for (const { who, cookie, paths } of await walk()) {
      await page.deleteCookie({ name: COOKIE, url: WEB }).catch(() => {});
      if (cookie) await page.setCookie({ name: COOKIE, value: cookie, url: WEB });
      for (const path of paths) {
        page.problems.length = 0;
        await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle0' });
        const blank = !(await page.$eval('#root', (e) => e.innerText)).trim();
        if (blank) page.problems.push(`${path}: blank page`);
        if (page.problems.length) failed++;
        console.log(page.problems.length ? 'FAIL' : 'ok  ', who, path);
        for (const p of page.problems) console.log('       ', p.replace(`${path}: `, '').slice(0, 200));
      }
    }
  } finally {
    await page.end();
  }
  console.log(failed ? `${failed} page(s) with problems` : 'every page opens');
  process.exit(failed ? 1 : 0);
}
