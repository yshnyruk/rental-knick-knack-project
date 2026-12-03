import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { mkdirSync } from 'node:fs';
import { ZodError } from 'zod';
import { Prisma, type Session } from '@prisma/client';
import { config } from './config.js';
import { prisma } from './db.js';
import { AppError, forbidden, unauthorized } from './lib/errors.js';
import { sessionFromToken } from './services/auth.js';
import { redactTokens } from './lib/redact.js';
import { publicRoutes } from './routes/public.js';
import { customerRoutes } from './routes/customer.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin.js';
import { devRoutes } from './routes/dev.js';

declare module 'fastify' {
  interface FastifyRequest {
    session: Session | null;
  }
}

export const SESSION_COOKIE = 'nazva_session';

export async function buildApp() {
  // Trust one proxy hop: in production the API is reachable only through Caddy, which sets X-Forwarded-For,
  // so req.ip is the client's address (used by rate limits) and can't be spoofed with that header.
  const app = Fastify({
    logger: {
      level: config.isProd ? 'info' : 'warn',
      serializers: {
        req: (req) => ({ method: req.method, url: redactTokens(req.url), remoteAddress: req.ip }),
      },
    },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: (_addr, hop) => hop < 1,
  });

  await app.register(cookie);
  // LiqPay posts its callback as an HTML form (data=…&signature=…).
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 6 } });
  mkdirSync(config.uploadsDir, { recursive: true });
  await app.register(fstatic, { root: config.uploadsDir, prefix: '/uploads/', decorateReply: false });

  // CSRF: on top of the SameSite=lax cookie, refuse state-changing requests that a browser sent
  // from another site. LiqPay's server-to-server callback carries no browser Origin and is signed.
  if (config.isProd) {
    const ownOrigin = new URL(config.publicUrl).origin;
    app.addHook('onRequest', async (req) => {
      if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
      if (req.url.startsWith('/api/payments/callback')) return;
      const origin = req.headers.origin;
      if (origin && origin !== ownOrigin) throw forbidden();
    });
  }

  app.decorateRequest('session', null);
  app.addHook('onRequest', async (req) => {
    req.session = await sessionFromToken(req.cookies[SESSION_COOKIE]);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: { code: 'validation', message: 'Перевірте введені дані', details: err.flatten() } });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      return reply.status(404).send({ error: { code: 'not_found', message: 'Не знайдено' } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: { code: 'request', message: (err as Error).message } });
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'server', message: 'Щось пішло не так' } });
  });

  await app.register(publicRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api' });
  await app.register(customerRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api/admin' });
  if (!config.isProd) await app.register(devRoutes, { prefix: '/api/dev' });

  // Liveness + database reachability; used by Docker and the deploy smoke test.
  app.get('/api/health', { logLevel: 'warn' }, async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });
  return app;
}

export async function requireOwner(req: FastifyRequest, _reply: FastifyReply) {
  if (!req.session) throw unauthorized();
  if (req.session.role !== 'OWNER') throw forbidden();
}

export async function requireCustomer(req: FastifyRequest, _reply: FastifyReply) {
  if (!req.session?.customerId) throw unauthorized();
}
