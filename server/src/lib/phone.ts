import { badRequest } from './errors.js';

/** Normalizes Ukrainian numbers to +380XXXXXXXXX. */
export function normalizePhone(input: string): string {
  let d = input.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0') && d.length === 10) d = '38' + d;
  if (d.startsWith('80') && d.length === 11) d = '3' + d;
  if (!/^380\d{9}$/.test(d)) throw badRequest('Введіть номер у форматі +380 XX XXX XX XX', { field: 'phone' });
  return '+' + d;
}

export function formatPhone(p: string): string {
  const m = /^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+380 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}
