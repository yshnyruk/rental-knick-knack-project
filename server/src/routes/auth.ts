import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requestCode, verifyCode } from '../services/auth.js';
import { profileOf, updateProfile } from '../services/customers.js';
import { accountOf, requireCustomer, signIn, signOut } from './session.js';

export async function authRoutes(app: FastifyInstance) {
  const as = z.enum(['customer', 'owner']).default('customer');

  app.post('/auth/code', { config: { guard: 'signInCode' } }, async (req) => {
    const b = z.object({ email: z.string(), as }).parse(req.body);
    return requestCode(b.email, b.as);
  });

  app.post('/auth/verify', { config: { guard: 'signInGuess' } }, async (req, reply) => {
    const b = z.object({ email: z.string(), code: z.string(), as }).parse(req.body);
    const who = await verifyCode(b.email, b.code, b.as);
    await signIn(reply, who.email, who.accountId);
    return { role: who.role };
  });

  app.post('/auth/logout', { config: { guard: 'session' } }, async (req, reply) => {
    await signOut(req, reply);
    return { ok: true };
  });

  app.get('/me', async (req) => {
    if (!req.caller) return { role: null };
    if (req.caller.role === 'OWNER') return { role: 'OWNER' };
    return { role: 'CUSTOMER', customer: await profileOf(req.caller.accountId) };
  });

  app.put('/me', { config: { guard: 'session' }, preHandler: requireCustomer }, async (req) => {
    const b = z.object({ name: z.string(), phone: z.string() }).parse(req.body);
    return updateProfile(accountOf(req)!, b);
  });
}
