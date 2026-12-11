import { defineConfig } from 'vitest/config';

/** Contract tests against real monobank with a test token: only on request (npm run test:plata). */
export default defineConfig({ test: { include: ['test/**/*.live.ts'], fileParallelism: false, testTimeout: 6 * 60_000 } });
