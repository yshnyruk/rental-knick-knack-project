/**
 * Payment provider port. Shaped after LiqPay (https://www.liqpay.ua/en/doc/api/internet_acquiring/checkout):
 * - checkout: the customer is sent to a hosted page (form POST of `data` + `signature`);
 *   the provider then POSTs `data` + `signature` to our server_url;
 * - status: ask the provider when the callback is late or lost;
 * - refund: by order_id and amount.
 */
export type PayMethod = 'card' | 'apay' | 'gpay';

export interface CheckoutRequest {
  orderId: string; // our Payment.id → LiqPay order_id
  amount: number; // kopecks
  description: string;
  method: PayMethod; // the C-06 button the customer pressed; the hosted page offers only that method
  resultUrl: string; // where the customer returns
  serverUrl: string; // callback (absolute URL)
  expiresAt?: Date | null; // the hold end (BR-28): the provider refuses payment after it
}

/**
 * How the browser gets to the hosted page.
 * - form: the page POSTs `fields` to `action` (LiqPay requires a POST, not a link);
 * - mock: no provider; the page simulates the bank through the dev API.
 */
export type Checkout = { mode: 'form'; action: string; fields: Record<string, string> } | { mode: 'mock' };

export interface CallbackResult {
  orderId: string;
  /** pending = not final yet (3-D Secure, processing…): nothing to do until a final status arrives. */
  status: 'success' | 'failure' | 'pending';
  amount: number; // kopecks
  method: 'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY';
  providerRef: string;
}

export interface PaymentProvider {
  name: string;
  createCheckout(req: CheckoutRequest): Checkout;
  /** Verifies and decodes a server callback. Throws on a bad signature. */
  parseCallback(body: { data: string; signature: string }): CallbackResult;
  /** Current state at the provider; null if the provider knows nothing about the order yet. */
  fetchStatus(orderId: string): Promise<CallbackResult | null>;
  refund(orderId: string, amount: number): Promise<{ ok: boolean; error?: string }>;
}
