/**
 * Payment provider port. Shaped after monobank acquiring, "plata by mono" (https://monobank.ua/api-docs/acquiring):
 * - checkout: we create an invoice and send the customer to its hosted page;
 *   the provider then POSTs a signed JSON callback to our server;
 * - status: ask the provider when the callback is late or lost;
 * - refund: by invoice and amount.
 */
export interface CheckoutRequest {
  reference: string; // our Payment.id, echoed back in callbacks
  amount: number; // kopecks
  description: string;
  resultUrl: string; // where the customer returns
  callbackUrl: string; // absolute URL
  expiresAt?: Date | null; // the hold end (BR-28): the provider refuses payment after it
}

/**
 * How the browser gets to the hosted page.
 * - redirect: go to `url`;
 * - mock: no provider; the page simulates the bank through the dev API.
 */
export type Checkout = { mode: 'redirect'; url: string } | { mode: 'mock' };

export interface CallbackResult {
  reference: string; // Payment.id
  providerRef: string; // the invoice
  /** pending = not final yet (3-D Secure, processing…): nothing to do until a final status arrives. */
  status: 'success' | 'failure' | 'pending';
  /** Pending and nobody has tried to pay yet, so the invoice can safely be withdrawn. */
  unpaid?: boolean;
  amount: number; // kopecks
  method: 'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY';
  /** When the invoice last changed; for a success, when it was paid. Absent = now. */
  at?: Date;
}

export interface PaymentProvider {
  name: string;
  /** providerRef is the new invoice, to be kept on the payment; null if there is none (mock). */
  createCheckout(req: CheckoutRequest): Promise<{ checkout: Checkout; providerRef: string | null }>;
  /** Makes an unpaid invoice unpayable. */
  withdrawCheckout(providerRef: string): Promise<void>;
  /** Verifies and decodes a server callback from its exact bytes. Throws on a bad signature. */
  parseCallback(body: Buffer, signature: string): Promise<CallbackResult>;
  /** Current state at the provider; null if it knows nothing about the invoice. */
  fetchStatus(providerRef: string): Promise<CallbackResult | null>;
  /**
   * Makes sure the refund with this reference (our Refund.id) happens once: safe to call again after any
   * outcome, including an unknown one. Never throws.
   */
  refund(providerRef: string, amount: number, reference: string): Promise<RefundResult>;
}

/** pending = accepted, not finished: ask again later. failed = not done: try again. */
export type RefundResult = { state: 'done' } | { state: 'pending' } | { state: 'failed'; error: string };
