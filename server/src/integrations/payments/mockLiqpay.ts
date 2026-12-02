import { createHash } from 'node:crypto';
import { config } from '../../config.js';
import type { CallbackResult, CheckoutRequest, PaymentProvider } from './types.js';

/**
 * Mock of LiqPay. Uses the real LiqPay envelope: data = base64(JSON), signature = base64(sha1(private_key + data + private_key)).
 * The "hosted checkout" is our own /pay/:id page (C-06); it asks /api/mock/liqpay/pay to simulate the bank,
 * which then posts a signed callback exactly as LiqPay would.
 */
const PRIVATE_KEY = 'sandbox_mock_private_key';

export const sign = (data: string) =>
  createHash('sha1').update(PRIVATE_KEY + data + PRIVATE_KEY).digest('base64');

export function encodeCallback(payload: Record<string, unknown>) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64');
  return { data, signature: sign(data) };
}

const PAYTYPE: Record<string, CallbackResult['method']> = { card: 'CARD', apay: 'APPLE_PAY', gpay: 'GOOGLE_PAY' };

export const mockLiqpay: PaymentProvider = {
  name: 'mock-liqpay',
  async createCheckout(req: CheckoutRequest) {
    return { checkoutUrl: `${config.publicUrl}/pay/${req.orderId}` };
  },
  parseCallback({ data, signature }) {
    if (sign(data) !== signature) throw new Error('Bad LiqPay signature');
    const p = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
    return {
      orderId: p.order_id,
      status: p.status === 'success' ? 'success' : 'failure',
      amount: Math.round(Number(p.amount) * 100),
      method: PAYTYPE[p.paytype] ?? 'CARD',
      providerRef: String(p.payment_id),
    };
  },
  async refund() {
    if (config.mockRefundFail) return { ok: false, error: 'mock: refund declined' };
    return { ok: true };
  },
};
