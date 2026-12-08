/**
 * Browser tests of the built web app against the real API with the mock bank.
 * Run: npm run e2e   (Postgres from docker compose up; once: npx playwright install chromium)
 */
import { defineConfig, devices } from '@playwright/test';

const WEB = 'http://localhost:5173';
// Its own database: it is migrated and re-seeded (wiped) on every run.
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgresql://nazva:nazva@localhost:5432/nazva_e2e';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  workers: 1,
  use: { baseURL: WEB, ...devices['Pixel 7'], trace: 'retain-on-failure' },
  // Never reuse a running server: a dev server on these ports would point the tests at your data.
  webServer: [
    {
      command: 'npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx src/index.ts',
      cwd: 'server',
      url: 'http://localhost:3100/api/health',
      reuseExistingServer: false,
      env: {
        DATABASE_URL,
        PORT: '3100',
        PUBLIC_URL: WEB,
        PAYMENT_PROVIDER: 'mock-plata',
        EMAIL_PROVIDER: 'mock',
        OWNER_EMAIL: 'owner@example.com',
        DEV_SHOW_OTP: 'true',
        JOBS_ENABLED: 'false',
      },
    },
    {
      // vite preview proxies /api like the dev server; build first so the test sees the current code.
      command: 'npm run build && npx vite preview --port 5173 --strictPort',
      cwd: 'web',
      url: WEB,
      reuseExistingServer: false,
    },
  ],
});
