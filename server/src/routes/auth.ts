import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { requestCode, signOut, verifyCode, SESSION_DAYS } from '../services/auth.js';
import { validateCustomer } from '../services/customers.js';
import { requireCustomer, SESSION_COOKIE } from '../app.js';
import { AppError } from '../lib/errors.js';
import { slidingWindow } from '../lib/rateLimit.js';

const codesPerIp = slidingWindow(60, 3600_000);
// Guesses from one client across all addresses and codes: per-code limits alone let one client
// spread guesses over many addresses. Generous for shared mobile IPs, tiny against 1,000,000 codes.
const verifiesPerIp = slidingWindow(60, 3600_000);

export async function authRoutes(app: FastifyInstance) {
  const as = z.enum(['customer', 'owner']).default('customer');

  app.post('/auth/code', async (req) => {
    const b = z.object({ email: z.string(), as }).parse(req.body);
    // Per-address limits live in requestCode; this one stops a single client mailing many addresses,
    // which would burn the SMTP quota. Generous, since mobile carriers put many people behind one IP.
    if (!codesPerIp.take(req.ip)) throw new AppError(429, 'too_many', 'Забагато запитів. Спробуйте пізніше.', { field: 'email' });
    return requestCode(b.email, b.as);
  });

  app.post('/auth/verify', async (req, reply) => {
    const b = z.object({ email: z.string(), code: z.string(), as }).parse(req.body);
    if (!verifiesPerIp.take(req.ip)) throw new AppError(429, 'too_many', 'Забагато спроб. Спробуйте пізніше.', { field: 'code' });
    const { token, role } = await verifyCode(b.email, b.code, b.as);
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProd,
      maxAge: SESSION_DAYS * 86400,
    });
    return { role };
  });

  app.post('/auth/logout', async (req, reply) => {
    await signOut(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const s = req.session;
    if (!s) return { role: null };
    if (s.role === 'OWNER') return { role: 'OWNER' };
    const c = await prisma.customer.findUnique({ where: { id: s.customerId! } });
    return { role: 'CUSTOMER', customer: c && { name: c.name, phone: c.phone, email: c.email } };
  });

  // The email is the sign-in address and stays as is; name and phone are editable.
  app.put('/me', { preHandler: requireCustomer }, async (req) => {
    const b = z.object({ name: z.string(), phone: z.string() }).parse(req.body);
    const me = await prisma.customer.findUniqueOrThrow({ where: { id: req.session!.customerId! } });
    const v = validateCustomer({ name: b.name, phone: b.phone, email: me.email });
    const c = await prisma.customer.update({ where: { id: me.id }, data: { name: v.name, phone: v.phone } });
    return { name: c.name, phone: c.phone, email: c.email };
  });
}
