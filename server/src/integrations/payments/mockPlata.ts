import { config } from '../../config.js';
import { createFakeBank } from './fakeBank.js';
import { createPlata } from './plata.js';
import type { PaymentProvider } from './types.js';

/**
 * Development and test provider: the real plata adapter talking to a fake monobank (fakeBank.ts), so the
 * adapter's own code runs everywhere. The hosted page is /dev/bank/:invoice, where you play the customer;
 * the dev routes then deliver the bank's signed callback.
 */
export const bank = createFakeBank({
  pageUrl: (invoiceId) => `${config.publicUrl}/dev/bank/${invoiceId}`,
  refundMode: config.mockRefundFail ? 'declined' : 'ok',
});

export const encodeCallback = bank.encodeCallback;

const plata = createPlata({ token: 'mock-token', fetch: bank.fetch });

export const mockPlata: PaymentProvider = {
  ...plata,
  name: 'mock-plata',
  async parseCallback(body, signature) {
    if (config.isProd) throw new Error('mock-plata callbacks are refused in production');
    return plata.parseCallback(body, signature);
  },
};
