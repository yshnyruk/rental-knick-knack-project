import type { Role, Session } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, badRequest } from '../lib/errors.js';
import { otpCode, randomToken, sha256 } from '../lib/crypto.js';
import { normalizeEmail } from './customers.js';
import { sendNow, T } from './messages.js';

/**
 * Sign-in with a one-time code sent by email (C-20, O-01).
 * The owner signs in the same way with OWNER_EMAIL (FR-22: one sign-in).
 */
const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 45 * 1000;
const MAX_ATTEMPTS = 5;
// Each code allows 5 guesses; capping codes per address keeps guessing hopeless and inboxes unflooded.
const MAX_CODES_PER_HOUR = 5;
export const SESSION_DAYS = 60;

const NOT_OWNER = 'Ця адреса не має доступу до кабінету';

export async function requestCode(rawEmail: string, as: 'customer' | 'owner') {
  const email = normalizeEmail(rawEmail);
  if (as === 'owner' && email !== config.ownerEmail) throw new AppError(403, 'not_owner', NOT_OWNER, { field: 'email' });
  const last = await prisma.otpCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < RESEND_MS) {
    throw new AppError(429, 'too_soon', 'Надіслати ще раз можна трохи пізніше', { retryInMs: RESEND_MS - (Date.now() - last.createdAt.getTime()) });
  }
  const lastHour = await prisma.otpCode.count({ where: { email, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
  if (lastHour >= MAX_CODES_PER_HOUR) throw new AppError(429, 'too_many', 'Забагато спроб. Спробуйте за годину.', { field: 'email' });
  const code = otpCode();
  await prisma.otpCode.create({ data: { email, codeHash: sha256(`${email}:${code}`), expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  try {
    await sendNow({ template: 'OTP', email, text: T.otp(code) });
  } catch (e) {
    console.error('sign-in code not sent', e);
    throw new AppError(502, 'send_failed', 'Не вдалося надіслати лист. Спробуйте ще раз за хвилину.', { field: 'email' });
  }
  return { email, resendInMs: RESEND_MS, devCode: config.devShowOtp ? code : undefined };
}

export async function verifyCode(rawEmail: string, code: string, as: 'customer' | 'owner') {
  const email = normalizeEmail(rawEmail);
  const otp = await prisma.otpCode.findFirst({ where: { email, usedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.expiresAt < new Date() || otp.attempts >= MAX_ATTEMPTS) throw badRequest('Код застарів. Надішліть новий.', { field: 'code' });
  if (otp.codeHash !== sha256(`${email}:${code.trim()}`)) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    throw badRequest('Невірний код', { field: 'code' });
  }
  await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });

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
  return s;
}

export async function signOut(token: string | undefined) {
  if (token) await prisma.session.deleteMany({ where: { id: sha256(token) } });
}
