import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { requestCode, signOut, verifyCode, SESSION_DAYS } from '../services/auth.js';
import { profileOf, updateProfile } from '../services/customers.js';
import { requireCustomer, SESSION_COOKIE } from '../app.js';

export async function authRoutes(app: FastifyInstance) {
  const as = z.enum(['customer', 'owner']).default('customer');

  app.post('/auth/code', { config: { guard: 'signInCode' } }, async (req) => {
    const b = z.object({ email: z.string(), as }).parse(req.body);
    return requestCode(b.email, b.as);
  });

  app.post('/auth/verify', { config: { guard: 'signInGuess' } }, async (req, reply) => {
    const b = z.object({ email: z.string(), code: z.string(), as }).parse(req.body);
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

  app.post('/auth/logout', { config: { guard: 'session' } }, async (req, reply) => {
    await signOut(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const s = req.session;
    if (!s) return { role: null };
    if (s.role === 'OWNER') return { role: 'OWNER' };
    return { role: 'CUSTOMER', customer: await profileOf(s.customerId!) };
  });

  app.put('/me', { config: { guard: 'session' }, preHandler: requireCustomer }, async (req) => {
    const b = z.object({ name: z.string(), phone: z.string() }).parse(req.body);
    return updateProfile(req.session!.customerId!, b);
  });
}
