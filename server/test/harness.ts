/**
 * What every flow test file shares: the app, a way to call it as a client, and helpers to book, pay and sign in.
 * Each file calls setupFlows() once; the database is re-seeded before every test.
 */
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DateTime } from 'luxon';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { seed } from '../prisma/seed.js';
import { ZONE } from '../src/lib/time.js';
import { bank } from '../src/integrations/payments/mockPlata.js';

export let app: FastifyInstance;
export const day = (plus: number) => DateTime.now().setZone(ZONE).plus({ days: plus }).toISODate()!;

let clients = 0;
/** Each request comes from its own address unless `from` says otherwise, so per-address limits stay out of the way. */
export async function call<T = any>(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, cookie?: string, from = `10.0.${++clients >> 8}.${clients & 255}`) {
  const res = await app.inject({ method, url: `/api${url}`, payload: body as object, headers: { 'x-forwarded-for': from, ...(cookie ? { cookie } : {}) } });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

export async function ownerCookie() {
  const code = await call('POST', '/auth/code', { email: config.ownerEmail, as: 'owner' });
  const v = await call('POST', '/auth/verify', { email: config.ownerEmail, code: code.body.devCode, as: 'owner' });
  expect(v.status).toBe(200);
  return String(v.headers['set-cookie']).split(';')[0];
}

export const messages = (template: string) => prisma.message.findMany({ where: { template }, orderBy: { createdAt: 'asc' } });
export const pay = (paymentId: string, outcome: 'success' | 'failure' = 'success') => call('POST', '/dev/bank/pay', { paymentId, scenario: outcome === 'success' ? 'pay' : 'decline' });

export async function costumeIds() {
  return (await prisma.costume.findMany({ where: { status: 'SHOWN' }, orderBy: { createdAt: 'asc' } })).map((c) => c.id);
}

export async function book(date: string, ids: string[], phone = '0671234567') {
  const r = await call('POST', '/bookings', { date, costumeIds: ids, customer: { name: 'Олена', phone, email: 'o@example.com' } });
  expect(r.status).toBe(200);
  return r.body as { token: string; paymentId: string };
}




export async function withOwnerEmail(email: string, run: () => Promise<void>) {
  const before = config.ownerEmail;
  config.ownerEmail = email;
  try {
    await run();
  } finally {
    config.ownerEmail = before;
  }
}

export async function customerCookie(email: string) {
  const code = await call('POST', '/auth/code', { email, as: 'customer' });
  expect(code.status).toBe(200);
  const v = await call('POST', '/auth/verify', { email, code: code.body.devCode, as: 'customer' });
  expect(v.status).toBe(200);
  return String(v.headers['set-cookie']).split(';')[0];
}

/** The app and a freshly seeded database for each test; call once at the top of a flow file. */
export function setupFlows() {
  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    bank.reset();
    await seed(prisma);
  });
}
