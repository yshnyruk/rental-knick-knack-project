import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, badRequest } from '../lib/errors.js';
import { otpCode, safeEqual, sha256 } from '../lib/crypto.js';
import { accountFor, normalizeEmail } from './customers.js';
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

const NOT_OWNER = 'Ця адреса не має доступу до кабінету';

export async function requestCode(rawEmail: string, as: 'customer' | 'owner') {
  const email = normalizeEmail(rawEmail);
  if (as === 'owner' && email !== config.ownerEmail) throw new AppError(403, 'not_owner', NOT_OWNER, { field: 'email' });
  const lim = limitsFor(email);
  // Under a lock per address until the code is stored, so requests made at once can't all pass the limits.
  const code = otpCode();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
    const last = await tx.otpCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' } });
    if (last && Date.now() - last.createdAt.getTime() < lim.resendMs) {
      throw new AppError(429, 'too_soon', 'Надіслати ще раз можна трохи пізніше', { retryInMs: lim.resendMs - (Date.now() - last.createdAt.getTime()) });
    }
    const recent = await tx.otpCode.findMany({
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
    await tx.otpCode.create({ data: { email, codeHash: sha256(`${email}:${code}`), expiresAt: new Date(Date.now() + lim.ttlMs) } });
  });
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
  // Only the newest code counts: an older one must not come back to life once the newest is used.
  const otp = await prisma.otpCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.usedAt || otp.expiresAt < new Date()) throw badRequest('Код застарів. Надішліть новий.', { field: 'code' });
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

  // OWNER_EMAIL is the owner even from the customer sign-in (C-20), so the owner can sign in on the
  // main site and land in the admin.
  if (email === config.ownerEmail) return { email, role: 'OWNER' as const, accountId: null };
  if (as === 'owner') throw new AppError(403, 'not_owner', NOT_OWNER, { field: 'email' });
  return { email, role: 'CUSTOMER' as const, accountId: (await accountFor(email)).id };
}
