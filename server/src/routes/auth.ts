import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { requestCode, signOut, verifyCode, SESSION_DAYS } from '../services/auth.js';
import { validateCustomer } from '../services/customers.js';
import { requireCustomer, SESSION_COOKIE } from '../app.js';

export async function authRoutes(app: FastifyInstance) {
  const as = z.enum(['customer', 'owner']).default('customer');

  app.post('/auth/code', async (req) => {
    const b = z.object({ phone: z.string(), as }).parse(req.body);
    return requestCode(b.phone, b.as);
  });

  app.post('/auth/verify', async (req, reply) => {
    const b = z.object({ phone: z.string(), code: z.string(), as }).parse(req.body);
    const { token, role } = await verifyCode(b.phone, b.code, b.as);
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

  app.put('/me', { preHandler: requireCustomer }, async (req) => {
    const b = z.object({ name: z.string(), email: z.string().nullish() }).parse(req.body);
    const me = await prisma.customer.findUniqueOrThrow({ where: { id: req.session!.customerId! } });
    const v = validateCustomer({ name: b.name, phone: me.phone, email: b.email });
    const c = await prisma.customer.update({ where: { id: me.id }, data: { name: v.name, email: v.email } });
    return { name: c.name, phone: c.phone, email: c.email };
  });
}
