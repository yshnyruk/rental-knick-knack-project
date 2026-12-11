/**
 * Browser checks with Dia's own engine, in the background: a headless Dia with a throwaway profile, so no window
 * opens and your tabs are never touched.
 *   1. npm run e2e:serve          (another terminal)
 *   2. node e2e/dia.mjs walk      opens every page; prints what raised an error or was blocked
 * To watch it in your own Dia instead: turn on "Allow remote debugging for this browser instance" at
 * dia://inspect/#remote-debugging and run with DIA_ATTACH=1 (it opens a private context; turn debugging off afterwards).
 * In your own script: import { open } from './dia.mjs', and finish with await page.end().
 */
import puppeteer from 'puppeteer-core';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { COOKIE, walk } from './walk.mjs';

const WEB = process.env.WEB ?? 'http://localhost:5173';
const PORT_FILE = process.env.DEVTOOLS_PORT_FILE ?? `${homedir()}/Library/Application Support/Dia/User Data/DevToolsActivePort`;

const DIA = process.env.DIA_BINARY ?? '/Applications/Dia.app/Contents/MacOS/Dia';

/** Dia without a window: its own throwaway profile. Returns the browser and a function that cleans up. */
async function launchHeadless() {
  const dir = mkdtempSync(join(tmpdir(), 'dia-headless-'));
  const browser = await puppeteer.launch({ executablePath: DIA, headless: true, userDataDir: dir, args: ['--no-first-run', '--no-default-browser-check'] });
  return { browser, newPage: () => browser.newPage(), end: async () => { await browser.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/** Your own Dia, which opens a window: a private context in it. */
async function attach() {
  const [port, path] = readFileSync(PORT_FILE, 'utf8').trim().split('\n');
  const browser = await puppeteer.connect({
    browserWSEndpoint: `ws://127.0.0.1:${port}${path}`,
    defaultViewport: null,
    // never your own tabs
    targetFilter: (t) => t.type() !== 'page' || t.url() === 'about:blank' || t.url() === '' || t.url().startsWith(WEB),
  });
  const context = await browser.createBrowserContext();
  return { browser, newPage: () => context.newPage(), end: async () => { await context.close().catch(() => {}); await browser.disconnect(); } };
}

/** A page on a phone-sized screen. page.problems collects script errors, console errors and blocked resources. */
export async function open() {
  const { newPage, end } = process.env.DIA_ATTACH ? await attach() : await launchHeadless();
  const page = await newPage();
  await page.setViewport({ width: 412, height: 860, isMobile: true, hasTouch: true });
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(`${new URL(page.url()).pathname}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && page.problems.push(`${new URL(page.url()).pathname}: ${m.text()}`));
  page.end = end;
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
