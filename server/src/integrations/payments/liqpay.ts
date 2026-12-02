import { config } from '../../config.js';
import { decodeData, envelope, liqpayDate, toResult, verify, type SignAlgo } from './liqpayProtocol.js';
import type { CallbackResult, PaymentProvider } from './types.js';

/**
 * Real LiqPay (https://www.liqpay.ua/en/doc/api). Test with sandbox_ keys: no money moves,
 * test card 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined.
 */
const CHECKOUT_URL = 'https://www.liqpay.ua/api/3/checkout';
const API_URL = 'https://www.liqpay.ua/api/request';
const VERSION = 3;

export function createLiqpay(opts: { publicKey: string; privateKey: string; algo: SignAlgo; fetch?: typeof fetch }): PaymentProvider {
  const { publicKey, privateKey, algo } = opts;
  const http = opts.fetch ?? fetch;
  const sandbox = publicKey.startsWith('sandbox_');

  /** Server-to-server call; throws on network errors and non-JSON answers. */
  async function request(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const env = envelope(privateKey, { version: VERSION, public_key: publicKey, ...payload }, algo);
    const res = await http(API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(env).toString(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`LiqPay HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  return {
    name: 'liqpay',

    createCheckout(req) {
      const payload: Record<string, unknown> = {
        version: VERSION,
        public_key: publicKey,
        action: 'pay',
        amount: (req.amount / 100).toFixed(2),
        currency: 'UAH',
        description: req.description,
        order_id: req.orderId,
        result_url: req.resultUrl,
        server_url: req.serverUrl,
        language: 'uk',
        paytypes: req.method,
      };
      if (req.expiresAt) payload.expired_date = liqpayDate(req.expiresAt);
      return { mode: 'form', action: CHECKOUT_URL, fields: envelope(privateKey, payload, algo) };
    },

    parseCallback({ data, signature }) {
      if (!verify(privateKey, data, signature)) throw new Error('Bad LiqPay signature');
      const p = decodeData(data);
      if (p.public_key && p.public_key !== publicKey) throw new Error('LiqPay callback for another merchant');
      if (p.currency && p.currency !== 'UAH') throw new Error(`Unexpected currency ${p.currency}`);
      return toResult(p, { sandbox });
    },

    async fetchStatus(orderId): Promise<CallbackResult | null> {
      const p = await request({ action: 'status', order_id: orderId });
      // An order the customer never paid for is reported as an error ("payment not found").
      if (p.result !== 'ok' || !p.status) return null;
      return toResult(p, { sandbox });
    },

    async refund(orderId, amount) {
      try {
        const p = await request({ action: 'refund', order_id: orderId, amount: (amount / 100).toFixed(2) });
        if (p.result === 'ok' && (p.status === 'reversed' || p.status === 'success')) return { ok: true };
        return { ok: false, error: String(p.err_description ?? p.err_code ?? p.status ?? 'refund declined') };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  };
}

export const liqpay = (): PaymentProvider =>
  createLiqpay({ publicKey: config.liqpay.publicKey, privateKey: config.liqpay.privateKey, algo: config.liqpay.signAlgo });
