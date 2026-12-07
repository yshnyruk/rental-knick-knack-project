import { generateKeyPairSync, sign } from 'node:crypto';
import { config } from '../../config.js';
import { toResult, verifyBody } from './plataProtocol.js';
import type { PaymentProvider } from './types.js';

/**
 * Mock of plata by mono with the real callback format (see plataProtocol.ts). There is no hosted page:
 * C-06 asks /api/dev/plata/pay to simulate the bank, which sends a signed callback exactly as monobank would.
 */
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

export function encodeCallback(payload: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(payload));
  return { body, signature: sign('sha256', body, privateKey).toString('base64') };
}

export const mockPlata: PaymentProvider = {
  name: 'mock-plata',
  async createCheckout() {
    return { providerRef: null, checkout: { mode: 'mock' } };
  },
  async withdrawCheckout() {},
  async parseCallback(body, signature) {
    if (config.isProd) throw new Error('mock-plata callbacks are refused in production');
    if (!verifyBody(publicKey, body, signature)) throw new Error('Bad Plata signature');
    return toResult(JSON.parse(body.toString('utf8')));
  },
  async fetchStatus() {
    return null; // the mock bank answers synchronously; there is never a lost callback
  },
  async refund() {
    if (config.mockRefundFail) return { state: 'failed', error: 'mock: refund declined' };
    return { state: 'done' };
  },
};
