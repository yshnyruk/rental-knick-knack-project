/**
 * Who a booking or order is for, and what an account can see (E-07, BR-31).
 *
 * Every booking and order keeps its own contact details, as given. Nothing is looked up by phone or
 * carried over from an earlier one: a phone proves nothing. An account exists only for someone who
 * has proved an email by signing in, and it shows whatever carries that email.
 */
import { prisma, type Tx } from '../db.js';
import { isPersonName, MAX_NAME_LENGTH } from '../domain/checkout.js';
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
  if (email.length > 254 || !EMAIL_RE.test(email)) throw badRequest('Перевірте email — схоже, бракує частини адреси', { field });
  return email;
}

/** byOwner: the owner may note who it is ("Наталія (мама Ані)"); a name typed on the website may not. */
function validate(c: CustomerInput, { byOwner = false } = {}) {
  const name = c.name?.trim();
  if (!name) throw badRequest('Введіть ім\'я', { field: 'name' });
  if (name.length > MAX_NAME_LENGTH) throw badRequest(`Ім'я — до ${MAX_NAME_LENGTH} символів`, { field: 'name' });
  if (!byOwner && !isPersonName(name)) throw badRequest('Ім\'я — лише літери, пробіли, апостроф і дефіс', { field: 'name' });
  const phone = normalizePhone(c.phone ?? '');
  const email = c.email?.trim() ? normalizeEmail(c.email) : null;
  return { name, phone, email };
}

/**
 * The contact columns of a new booking or order. A signed-in customer books with their sign-in email,
 * whatever the form says, and their name and phone become the account's.
 */
export async function contactFor(tx: Tx, input: CustomerInput, { accountId, byOwner }: { accountId?: string | null; byOwner?: boolean } = {}) {
  const account = accountId ? await tx.customer.findUniqueOrThrow({ where: { id: accountId } }) : null;
  const c = validate(account ? { ...input, email: account.email } : input, { byOwner });
  if (account) await tx.customer.update({ where: { id: account.id }, data: { name: c.name, phone: c.phone } });
  return { contactName: c.name, contactPhone: c.phone, contactEmail: c.email };
}

/** The contact details of a stored booking or order. */
export const contactOf = (r: { contactName: string; contactPhone: string; contactEmail: string | null }) => ({
  name: r.contactName,
  phone: r.contactPhone,
  email: r.contactEmail,
});

/** The account of a verified email. A new one starts with the name and phone last given with it. */
export async function accountFor(email: string) {
  const account = await prisma.customer.findUnique({ where: { email } });
  if (account) return account;
  const latest = { where: { contactEmail: email }, orderBy: { createdAt: 'desc' } } as const;
  const [booking, order] = await Promise.all([
    // not the owner's entries: their name may be the owner's own note
    prisma.booking.findFirst({ ...latest, where: { ...latest.where, source: 'WEBSITE' } }),
    prisma.order.findFirst(latest),
  ]);
  const last = [booking, order].filter((r) => r !== null).sort((a, b) => +b.createdAt - +a.createdAt)[0];
  // upsert: two sign-ins at once make one account
  return prisma.customer.upsert({
    where: { email },
    update: {},
    create: { email, name: last?.contactName ?? '', phone: last?.contactPhone ?? '' },
  });
}

export async function profileOf(accountId: string) {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: accountId } });
  return { name: c.name, phone: c.phone, email: c.email };
}

/** The email is the sign-in address and stays; name and phone are editable and only prefill new forms. */
export async function updateProfile(accountId: string, input: { name: string; phone: string }) {
  const v = validate(input);
  const c = await prisma.customer.update({ where: { id: accountId }, data: { name: v.name, phone: v.phone } });
  return { name: c.name, phone: c.phone, email: c.email };
}

/** Which bookings and orders an account shows (C-19). */
export async function ownedBy(accountId: string) {
  const { email } = await prisma.customer.findUniqueOrThrow({ where: { id: accountId } });
  return { contactEmail: email };
}
