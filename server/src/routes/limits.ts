/**
 * How each public write is protected from being hammered. Every one names its guard in
 * `config: { guard }`, and the app refuses to start if one doesn't, so a new route can't skip the question.
 * The owner's routes (/api/admin) need a session and are not listed.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../lib/errors.js';
import { slidingWindow } from '../lib/rateLimit.js';

const HOUR = 3600_000;

interface Counted {
  max: number;
  key: (req: FastifyRequest) => string;
  message: string;
  field?: string;
}

// Generous per address, since mobile carriers put many people behind one.
const COUNTED = {
  // bookings and orders together: each holds costumes or stock, and can send an email
  checkout: { max: 15, key: (req) => req.ip, message: 'Забагато замовлень з вашої мережі. Спробуйте пізніше.' },
  // Per-address limits live in services/auth.ts; this stops one client mailing many addresses.
  signInCode: { max: 60, key: (req) => req.ip, message: 'Забагато запитів. Спробуйте пізніше.', field: 'email' },
  // Guesses from one client across all addresses and codes.
  signInGuess: { max: 60, key: (req) => req.ip, message: 'Забагато спроб. Спробуйте пізніше.', field: 'code' },
  returnPhoto: { max: 20, key: (req) => (req.params as { token: string }).token, message: 'Забагато фото. Спробуйте пізніше.' },
} satisfies Record<string, Counted>;

/** Needing no counter: an unguessable address, a signature, a session, or nothing is written. */
type Uncounted = 'secretAddress' | 'signature' | 'session' | 'readOnly';
export type Guard = keyof typeof COUNTED | Uncounted;

declare module 'fastify' {
  interface FastifyContextConfig {
    guard?: Guard;
  }
}

/** Call before any route is registered. */
export function guardPublicWrites(app: FastifyInstance) {
  app.addHook('onRoute', (route) => {
    const writes = [route.method].flat().some((m) => m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS');
    const exempt = route.url.startsWith('/api/admin/') || route.url.startsWith('/api/dev/');
    if (writes && !exempt && !route.config?.guard) throw new Error(`Public write without a guard: ${route.url} (see routes/limits.ts)`);
  });

  const windows = new Map(Object.entries(COUNTED).map(([name, c]) => [name, { ...(c as Counted), window: slidingWindow(c.max, HOUR) }]));
  app.addHook('preHandler', async (req) => {
    const limit = windows.get(req.routeOptions.config.guard ?? '');
    if (limit && !limit.window.take(limit.key(req))) {
      throw new AppError(429, 'too_many', limit.message, limit.field ? { field: limit.field } : undefined);
    }
  });
}
