import { buildApp } from './app.js';
import { config, paymentsDescription } from './config.js';
import { startJobs } from './jobs/scheduler.js';
import { prisma } from './db.js';
import { ensureSettings } from './services/settings.js';

// A fresh production database has no Settings row (only the dev seed creates one).
await ensureSettings(prisma);

const app = await buildApp();
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`API on http://localhost:${config.port}`);
console.log(`payments: ${paymentsDescription()}; public URL ${config.publicUrl}`);
if (config.jobsEnabled) startJobs();
