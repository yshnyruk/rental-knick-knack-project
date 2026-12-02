import type { Tx } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';

export interface CustomerInput {
  name: string;
  phone: string;
  email?: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateCustomer(c: CustomerInput) {
  const name = c.name?.trim();
  if (!name) throw badRequest('Введіть ім\'я', { field: 'name' });
  const phone = normalizePhone(c.phone ?? '');
  const email = c.email?.trim() || null;
  if (email && !EMAIL_RE.test(email)) throw badRequest('Перевірте email — схоже, бракує частини адреси', { field: 'email' });
  return { name, phone, email };
}

/**
 * Customers are keyed by phone (BR-31). A signed-in customer books as themselves;
 * a guest's details update the record only if that phone has no account (an account's profile is the owner's own).
 */
export async function upsertCustomer(tx: Tx, input: CustomerInput, sessionCustomerId?: string | null) {
  const c = validateCustomer(input);
  if (sessionCustomerId) {
    return tx.customer.update({ where: { id: sessionCustomerId }, data: { name: c.name, email: c.email ?? undefined } });
  }
  const existing = await tx.customer.findUnique({ where: { phone: c.phone } });
  if (!existing) return tx.customer.create({ data: c });
  if (existing.hasAccount) return existing;
  return tx.customer.update({ where: { id: existing.id }, data: { name: c.name, email: c.email ?? existing.email } });
}
