import { createHash, timingSafeEqual } from 'node:crypto';
import type { CallbackResult } from './types.js';

/**
 * LiqPay wire format, shared by the real adapter and the mock (pure, no I/O):
 * data = base64(JSON), signature = base64(hash(private_key + data + private_key)).
 * LiqPay's official SDKs and examples use SHA-1; the newer doc text mentions SHA3-256.
 * We sign with the configured algorithm and accept either on incoming callbacks.
 */
export type SignAlgo = 'sha1' | 'sha3-256';

export const encodeData = (payload: Record<string, unknown>) => Buffer.from(JSON.stringify(payload)).toString('base64');
export const decodeData = (data: string): Record<string, unknown> => JSON.parse(Buffer.from(data, 'base64').toString('utf8'));

export const sign = (privateKey: string, data: string, algo: SignAlgo = 'sha1') =>
  createHash(algo).update(privateKey + data + privateKey).digest('base64');

export function verify(privateKey: string, data: string, signature: string): boolean {
  const got = Buffer.from(signature);
  return (['sha1', 'sha3-256'] as const).some((algo) => {
    const want = Buffer.from(sign(privateKey, data, algo));
    return want.length === got.length && timingSafeEqual(want, got);
  });
}

export function envelope(privateKey: string, payload: Record<string, unknown>, algo: SignAlgo = 'sha1') {
  const data = encodeData(payload);
  return { data, signature: sign(privateKey, data, algo) };
}

/** LiqPay expired_date: UTC "YYYY-MM-DD HH:mm:ss". */
export const liqpayDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

const FAILED = new Set(['failure', 'error', 'try_again']);
const PAYTYPE: Record<string, CallbackResult['method']> = { card: 'CARD', apay: 'APPLE_PAY', gpay: 'GOOGLE_PAY' };

/**
 * Maps a decoded callback/status payload to our result.
 * success is final; failure/error/try_again are failed attempts (the customer may try again);
 * everything else (3ds_verify, processing, wait_*, reversed…) needs no action from us.
 * "sandbox" is the success status of test payments, accepted only with sandbox keys.
 */
export function toResult(p: Record<string, unknown>, opts: { sandbox: boolean }): CallbackResult {
  const s = String(p.status ?? '');
  const status: CallbackResult['status'] =
    s === 'success' || (s === 'sandbox' && opts.sandbox) ? 'success' : FAILED.has(s) ? 'failure' : 'pending';
  return {
    orderId: String(p.order_id),
    status,
    amount: Math.round(Number(p.amount) * 100),
    method: PAYTYPE[String(p.paytype)] ?? 'CARD',
    providerRef: String(p.payment_id ?? ''),
  };
}
