import { buildApp } from './app.js';
import { config } from './config.js';
import { startJobs } from './jobs/scheduler.js';

const app = await buildApp();
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`API on http://localhost:${config.port}`);
if (config.jobsEnabled) startJobs();
