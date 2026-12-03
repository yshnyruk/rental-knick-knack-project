import { config } from '../../config.js';
import { decodeData, envelope, toResult, verify } from './liqpayProtocol.js';
import type { PaymentProvider } from './types.js';

/**
 * Mock of LiqPay with the real envelope (see liqpayProtocol.ts). There is no hosted page:
 * C-06 asks /api/dev/liqpay/pay to simulate the bank, which posts a signed callback exactly as LiqPay would.
 */
const PRIVATE_KEY = 'sandbox_mock_private_key';

export const encodeCallback = (payload: Record<string, unknown>) => envelope(PRIVATE_KEY, payload);

export const mockLiqpay: PaymentProvider = {
  name: 'mock-liqpay',
  createCheckout() {
    return { mode: 'mock' };
  },
  parseCallback({ data, signature }) {
    // The mock's key is public (it is in this file): in production anyone could sign a "paid" callback.
    if (config.isProd) throw new Error('mock-liqpay callbacks are refused in production');
    if (!verify(PRIVATE_KEY, data, signature)) throw new Error('Bad LiqPay signature');
    return toResult(decodeData(data), { sandbox: true });
  },
  async fetchStatus() {
    return null; // the mock bank answers synchronously; there is never a lost callback
  },
  async refund() {
    if (config.mockRefundFail) return { ok: false, error: 'mock: refund declined' };
    return { ok: true };
  },
};
