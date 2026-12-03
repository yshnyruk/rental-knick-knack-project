import type { Tx } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';

export interface CustomerInput {
  name: string;
  phone: string;
  email?: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Emails are stored and compared lowercase. Throws on an empty or malformed address. */
export function normalizeEmail(raw: string, field = 'email') {
  const email = raw?.trim().toLowerCase() ?? '';
  if (!email) throw badRequest('Введіть email', { field });
  if (!EMAIL_RE.test(email)) throw badRequest('Перевірте email — схоже, бракує частини адреси', { field });
  return email;
}

export function validateCustomer(c: CustomerInput) {
  const name = c.name?.trim();
  if (!name) throw badRequest('Введіть ім\'я', { field: 'name' });
  const phone = normalizePhone(c.phone ?? '');
  const email = c.email?.trim() ? normalizeEmail(c.email) : null;
  return { name, phone, email };
}

/**
 * Every customer gives a name and phone (BR-31).
 * Accounts are keyed by their verified sign-in email: a signed-in customer books as themselves and
 * their name and phone come from the form, but the email stays the sign-in one.
 * Guests are keyed by phone and email among guest records only. A phone proves nothing, so a guest
 * booking never lands in someone's account, and a guest record's email is never overwritten: else
 * anyone who knows a phone could put their own email on that record and claim its bookings by signing in.
 * A booking without an email (owner-entered) matches by phone alone and keeps the record's email.
 */
export async function upsertCustomer(tx: Tx, input: CustomerInput, sessionCustomerId?: string | null) {
  const c = validateCustomer(input);
  if (sessionCustomerId) {
    return tx.customer.update({ where: { id: sessionCustomerId }, data: { name: c.name, phone: c.phone } });
  }
  const existing = await tx.customer.findFirst({
    where: { phone: c.phone, hasAccount: false, ...(c.email ? { email: c.email } : {}) },
    orderBy: { createdAt: 'desc' },
  });
  if (!existing) return tx.customer.create({ data: c });
  return tx.customer.update({ where: { id: existing.id }, data: { name: c.name } });
}
