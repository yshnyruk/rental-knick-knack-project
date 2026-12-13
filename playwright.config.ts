/**
 * Browser tests of the built web app against the real API with the mock bank.
 * Run: npm run e2e   (Postgres from docker compose up). Playwright's own headless Chromium (chromium-headless-shell,
 * installed with `npx playwright install chromium-headless-shell`) runs every test, locally and in CI.
 * The servers: e2e/serve.mjs (its own database nazva_e2e, wiped on every run).
 */
import { defineConfig, devices } from '@playwright/test';

const WEB = 'http://localhost:5173';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  workers: 1,
  // a stuck run should fail in minutes, not hold CI for hours
  globalTimeout: 10 * 60_000,
  use: { baseURL: WEB, ...devices['Pixel 7'], trace: 'retain-on-failure' },
  // Never reuse a running server: a dev server on these ports would point the tests at your data.
  webServer: { command: 'node e2e/serve.mjs', url: WEB, reuseExistingServer: false, timeout: 180_000 },
});
