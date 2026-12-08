import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

/** Integration tests: run against a separate database (nazva_test), never the dev one. */
export default defineConfig({
  test: {
    include: ['test/**/*.int.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://nazva:nazva@localhost:5432/nazva_test',
      OWNER_EMAIL: 'owner@example.com',
      DEV_SHOW_OTP: 'true',
      PUBLIC_URL: 'http://localhost:5173',
      JOBS_ENABLED: 'false',
      // their own folder: the photo clean-up deletes files the (test) database doesn't mention
      UPLOADS_DIR: mkdtempSync(join(tmpdir(), 'nazva-test-uploads-')),
    },
  },
});
