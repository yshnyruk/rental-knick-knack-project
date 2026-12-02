/**
 * Payment provider port. Shaped after LiqPay (https://www.liqpay.ua/documentation/api/aquiring/checkout/doc):
 * - checkout: the customer is sent to a hosted page; the provider then POSTs `data` + `signature` to our server_url;
 * - refund: by order_id and amount.
 */
export interface CheckoutRequest {
  orderId: string; // our Payment.id → LiqPay order_id
  amount: number; // kopecks
  description: string;
  resultUrl: string; // where the customer returns
  serverUrl: string; // callback
}

export interface CallbackResult {
  orderId: string;
  status: 'success' | 'failure';
  amount: number; // kopecks
  method: 'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY';
  providerRef: string;
}

export interface PaymentProvider {
  name: string;
  createCheckout(req: CheckoutRequest): Promise<{ checkoutUrl: string }>;
  /** Verifies and decodes a server callback. Throws on a bad signature. */
  parseCallback(body: { data: string; signature: string }): CallbackResult;
  refund(orderId: string, amount: number): Promise<{ ok: boolean; error?: string }>;
}
