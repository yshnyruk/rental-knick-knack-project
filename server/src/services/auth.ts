import type { Role, Session } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, badRequest } from '../lib/errors.js';
import { otpCode, randomToken, sha256 } from '../lib/crypto.js';
import { normalizePhone } from '../lib/phone.js';
import { Outbox, T } from './messages.js';

/**
 * Sign-in by phone with a one-time code sent by Viber/SMS (C-20, O-01).
 * The owner signs in the same way with OWNER_PHONE (FR-22: one sign-in).
 */
const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 45 * 1000;
const MAX_ATTEMPTS = 5;
export const SESSION_DAYS = 60;

export async function requestCode(rawPhone: string, as: 'customer' | 'owner') {
  const phone = normalizePhone(rawPhone);
  if (as === 'owner' && phone !== config.ownerPhone) throw new AppError(403, 'not_owner', 'Цей номер не має доступу до кабінету');
  const last = await prisma.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < RESEND_MS) {
    throw new AppError(429, 'too_soon', 'Надіслати ще раз можна трохи пізніше', { retryInMs: RESEND_MS - (Date.now() - last.createdAt.getTime()) });
  }
  const code = otpCode();
  await prisma.otpCode.create({ data: { phone, codeHash: sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  const out = new Outbox();
  out.items.push({ template: 'OTP', phone, text: T.otp(code) });
  await out.flush();
  return { phone, resendInMs: RESEND_MS, devCode: config.devShowOtp ? code : undefined };
}

export async function verifyCode(rawPhone: string, code: string, as: 'customer' | 'owner') {
  const phone = normalizePhone(rawPhone);
  const otp = await prisma.otpCode.findFirst({ where: { phone, usedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.expiresAt < new Date() || otp.attempts >= MAX_ATTEMPTS) throw badRequest('Код застарів. Надішліть новий.', { field: 'code' });
  if (otp.codeHash !== sha256(`${phone}:${code.trim()}`)) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    throw badRequest('Невірний код', { field: 'code' });
  }
  await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });

  let role: Role = 'CUSTOMER';
  let customerId: string | null = null;
  if (as === 'owner') {
    if (phone !== config.ownerPhone) throw new AppError(403, 'not_owner', 'Цей номер не має доступу до кабінету');
    role = 'OWNER';
  } else {
    const existing = await prisma.customer.findUnique({ where: { phone } });
    const c = existing
      ? await prisma.customer.update({ where: { id: existing.id }, data: { hasAccount: true } })
      : await prisma.customer.create({ data: { phone, name: '', hasAccount: true } });
    customerId = c.id;
  }
  const token = randomToken(32);
  await prisma.session.create({
    data: { id: sha256(token), role, customerId, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) },
  });
  return { token, role };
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
