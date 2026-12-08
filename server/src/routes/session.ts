/** The session as the HTTP side sees it: the cookie, who is asking, and the two guards. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { callerFor, endSession, SESSION_DAYS, startSession, type Caller } from '../services/sessions.js';

const COOKIE = 'nazva_session';

declare module 'fastify' {
  interface FastifyRequest {
    caller: Caller | null;
  }
}

/** Needs @fastify/cookie registered first. */
export function readSessions(app: FastifyInstance) {
  app.decorateRequest('caller', null);
  app.addHook('onRequest', async (req) => {
    req.caller = await callerFor(req.cookies[COOKIE]);
  });
}

export async function signIn(reply: FastifyReply, email: string, accountId: string | null) {
  reply.setCookie(COOKIE, await startSession(email, accountId), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function signOut(req: FastifyRequest, reply: FastifyReply) {
  await endSession(req.cookies[COOKIE]);
  reply.clearCookie(COOKIE, { path: '/' });
}

/** The account making the request, if a customer is signed in. */
export const accountOf = (req: FastifyRequest) => (req.caller?.role === 'CUSTOMER' ? req.caller.accountId : null);

export async function requireOwner(req: FastifyRequest, _reply: FastifyReply) {
  if (!req.caller) throw unauthorized();
  if (req.caller.role !== 'OWNER') throw forbidden();
}

export async function requireCustomer(req: FastifyRequest, _reply: FastifyReply) {
  if (req.caller?.role !== 'CUSTOMER') throw unauthorized();
}
