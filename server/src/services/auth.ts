import type { Role, Session } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, badRequest } from '../lib/errors.js';
import { otpCode, randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { normalizeEmail } from './customers.js';
import { sendNow, T } from './messages.js';

/**
 * Sign-in with a one-time code sent by email (C-20, O-01).
 * The owner signs in the same way with OWNER_EMAIL (FR-22: one sign-in).
 */
// Limits are relaxed for typos and slow mail, more so for the owner (OWNER_EMAIL), who signs in often.
// Worst case for a guesser: codes/hour × guesses/code out of 1,000,000 six-digit codes, and every
// code also lands in the real inbox, so a flood is noticed.
const LIMITS = {
  customer: { ttlMs: 10 * 60_000, resendMs: 30_000, guessesPerCode: 10, codesPerHour: 10 },
  owner: { ttlMs: 15 * 60_000, resendMs: 15_000, guessesPerCode: 10, codesPerHour: 20 },
};
const limitsFor = (email: string) => (email === config.ownerEmail ? LIMITS.owner : LIMITS.customer);
const HOUR_MS = 3600_000;
export const SESSION_DAYS = 60;

const NOT_OWNER = 'Ця адреса не має доступу до кабінету';

export async function requestCode(rawEmail: string, as: 'customer' | 'owner') {
  const email = normalizeEmail(rawEmail);
  if (as === 'owner' && email !== config.ownerEmail) throw new AppError(403, 'not_owner', NOT_OWNER, { field: 'email' });
  const lim = limitsFor(email);
  const last = await prisma.otpCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < lim.resendMs) {
    throw new AppError(429, 'too_soon', 'Надіслати ще раз можна трохи пізніше', { retryInMs: lim.resendMs - (Date.now() - last.createdAt.getTime()) });
  }
  const recent = await prisma.otpCode.findMany({
    where: { email, createdAt: { gt: new Date(Date.now() - HOUR_MS) } },
    orderBy: { createdAt: 'desc' },
    take: lim.codesPerHour,
    select: { createdAt: true },
  });
  if (recent.length >= lim.codesPerHour) {
    // The oldest of the last N codes leaves the window first: say exactly when a new code is allowed.
    const retryInMs = recent[recent.length - 1].createdAt.getTime() + HOUR_MS - Date.now();
    const min = Math.max(1, Math.ceil(retryInMs / 60_000));
    throw new AppError(429, 'too_many', `Забагато кодів. Спробуйте через ${min} хв.`, { field: 'email', retryInMs });
  }
  const code = otpCode();
  await prisma.otpCode.create({ data: { email, codeHash: sha256(`${email}:${code}`), expiresAt: new Date(Date.now() + lim.ttlMs) } });
  try {
    await sendNow({ template: 'OTP', email, text: T.otp(code) });
  } catch (e) {
    console.error('sign-in code not sent', e);
    throw new AppError(502, 'send_failed', 'Не вдалося надіслати лист. Спробуйте ще раз за хвилину.', { field: 'email' });
  }
  return { email, resendInMs: lim.resendMs, devCode: config.devShowOtp ? code : undefined };
}

export async function verifyCode(rawEmail: string, code: string, as: 'customer' | 'owner') {
  const email = normalizeEmail(rawEmail);
  const otp = await prisma.otpCode.findFirst({ where: { email, usedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.expiresAt < new Date()) throw badRequest('Код застарів. Надішліть новий.', { field: 'code' });
  // Take a guess slot before comparing, atomically: parallel requests can't exceed the limit.
  const slot = await prisma.otpCode.updateMany({
    where: { id: otp.id, usedAt: null, attempts: { lt: limitsFor(email).guessesPerCode } },
    data: { attempts: { increment: 1 } },
  });
  if (slot.count === 0) throw badRequest('Забагато невдалих спроб. Надішліть новий код.', { field: 'code' });
  if (!safeEqual(otp.codeHash, sha256(`${email}:${code.trim()}`))) throw badRequest('Невірний код', { field: 'code' });
  // Use the code once: of two parallel correct requests only one gets a session.
  const used = await prisma.otpCode.updateMany({ where: { id: otp.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count === 0) throw badRequest('Код застарів. Надішліть новий.', { field: 'code' });

  let role: Role = 'CUSTOMER';
  let customerId: string | null = null;
  // OWNER_EMAIL always gets the owner session, even from the customer sign-in (C-20), so the
  // owner can sign in on the main site and land in the admin.
  if (email === config.ownerEmail) {
    role = 'OWNER';
  } else if (as === 'owner') {
    throw new AppError(403, 'not_owner', NOT_OWNER, { field: 'email' });
  } else {
    customerId = (await accountFor(email)).id;
  }
  const token = randomToken(32);
  await prisma.session.create({
    data: { id: sha256(token), role, customerId, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) },
  });
  return { token, role };
}

/**
 * The account for a verified email: the existing one, else the latest guest record that gave this
 * email (their bookings then show under "Мої"), else a new record that gets its phone at the first booking.
 */
async function accountFor(email: string) {
  const account = await prisma.customer.findFirst({ where: { email, hasAccount: true }, orderBy: { createdAt: 'asc' } });
  if (account) return account;
  const guest = await prisma.customer.findFirst({ where: { email, hasAccount: false }, orderBy: { createdAt: 'desc' } });
  if (guest) return prisma.customer.update({ where: { id: guest.id }, data: { hasAccount: true } });
  return prisma.customer.create({ data: { email, name: '', hasAccount: true } });
}

export async function sessionFromToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({ where: { id: sha256(token) } });
  if (!s || s.expiresAt < new Date()) return null;
  // A customer session for OWNER_EMAIL (made before the owner could sign in on the main site,
  // or before OWNER_EMAIL was set to this address) becomes the owner session.
  if (s.role === 'CUSTOMER' && s.customerId) {
    const c = await prisma.customer.findUnique({ where: { id: s.customerId }, select: { email: true } });
    if (c?.email && normalizeEmail(c.email) === config.ownerEmail) {
      return prisma.session.update({ where: { id: s.id }, data: { role: 'OWNER', customerId: null } });
    }
  }
  return s;
}

export async function signOut(token: string | undefined) {
  if (token) await prisma.session.deleteMany({ where: { id: sha256(token) } });
}
