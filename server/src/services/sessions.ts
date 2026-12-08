/**
 * Who is signed in. A session remembers only the email that was proved; what it may do is decided on
 * every request, so changing OWNER_EMAIL takes the owner's rights away from the old address at once.
 */
import { prisma } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/crypto.js';

const DAY_MS = 864e5;
export const SESSION_DAYS = 60;
/** The owner's session also ends when left unused this long: it can change the whole shop. */
export const OWNER_IDLE_DAYS = 14;
const TOUCH_MS = 3600_000;

export type Caller = { sessionId: string; lastSeenAt: Date | null } & ({ role: 'OWNER' } | { role: 'CUSTOMER'; accountId: string });

const ownerIdleSince = () => new Date(Date.now() - OWNER_IDLE_DAYS * DAY_MS);

/** Returns the secret for the cookie; only its hash is stored. */
export async function startSession(email: string, accountId: string | null) {
  const token = randomToken(32);
  await prisma.session.create({
    data: { id: sha256(token), email, customerId: accountId, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS) },
  });
  return token;
}

export async function callerFor(token: string | undefined): Promise<Caller | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({ where: { id: sha256(token) } });
  if (!s || s.expiresAt < new Date()) return null;
  const owner = s.email === config.ownerEmail;
  if (owner && s.lastUsedAt < ownerIdleSince()) return null;
  if (!owner && !s.customerId) return null; // the owner address has changed since this sign-in
  if (Date.now() - s.lastUsedAt.getTime() > TOUCH_MS) {
    await prisma.session.updateMany({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
  }
  const base = { sessionId: s.id, lastSeenAt: s.lastSeenAt };
  return owner ? { ...base, role: 'OWNER' } : { ...base, role: 'CUSTOMER', accountId: s.customerId! };
}

export async function endSession(token: string | undefined) {
  if (token) await prisma.session.deleteMany({ where: { id: sha256(token) } });
}

/** "Вийти на всіх пристроях". */
export async function endAllOwnerSessions() {
  await prisma.session.deleteMany({ where: { email: config.ownerEmail } });
}

/** Remembers when the owner last opened "Today" (O-02). */
export async function markSeen(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId }, data: { lastSeenAt: new Date() } });
}

/** The scheduled job: sessions that can no longer be used, and codes too old to count towards any limit. */
export async function purgeSignIns() {
  await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date() } }, { email: config.ownerEmail, lastUsedAt: { lt: ownerIdleSince() } }] },
  });
  await prisma.otpCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - DAY_MS) } } });
}
