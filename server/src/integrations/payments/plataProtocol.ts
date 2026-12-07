import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import type { CallbackResult } from './types.js';

/**
 * Plata wire format, shared by the real adapter and the mock (pure, no I/O).
 * Callbacks carry the same JSON as the invoice status, and an X-Sign header:
 * base64 ECDSA (DER) signature over SHA-256 of the raw body.
 */
export const UAH = 980;

/** GET /api/merchant/pubkey gives the key as base64 of its PEM. */
export const parsePublicKey = (key: string) => createPublicKey(Buffer.from(key, 'base64').toString('utf8'));

export const verifyBody = (key: KeyObject, body: Buffer, signature: string) => verify('sha256', body, key, Buffer.from(signature, 'base64'));

const METHODS: Record<string, CallbackResult['method']> = { apple: 'APPLE_PAY', google: 'GOOGLE_PAY' };

/**
 * success is final; failure and expired are failed attempts (the customer may try again with a new invoice);
 * everything else (created, processing, hold, reversed) needs no action from us.
 * "reversed" is what an invoice reads after any refund, partial ones included.
 */
export function toResult(p: Record<string, unknown>): CallbackResult {
  if (p.ccy !== undefined && p.ccy !== UAH) throw new Error(`Unexpected currency ${p.ccy}`);
  const s = String(p.status ?? '');
  const status: CallbackResult['status'] = s === 'success' ? 'success' : s === 'failure' || s === 'expired' ? 'failure' : 'pending';
  const info = p.paymentInfo as { paymentMethod?: string } | undefined;
  return {
    reference: String(p.reference ?? ''),
    providerRef: String(p.invoiceId ?? ''),
    status,
    ...(status === 'pending' ? { unpaid: s === 'created' } : {}),
    amount: Number(p.amount),
    method: METHODS[info?.paymentMethod ?? ''] ?? 'CARD',
    ...(p.modifiedDate ? { at: new Date(String(p.modifiedDate)) } : {}),
  };
}
