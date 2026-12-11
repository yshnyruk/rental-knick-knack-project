import { describe, expect, it } from 'vitest';
import type { PaymentProvider } from '../src/integrations/payments/types.js';

/**
 * What the shop relies on from a payment provider, written once and run against the fake bank
 * (plata.fakeBank.test.ts, always) and against monobank with a test token (plata.live.ts, on request:
 * `npm run test:plata -w server`). If the two ever disagree, the fake bank is the one to fix.
 */
export interface Bench {
  provider: PaymentProvider;
  /** The customer pays the invoice on the bank's page. */
  pay(providerRef: string, pageUrl: string): Promise<void>;
  /** The refunds the bank lists for the invoice. */
  refunds(providerRef: string): Promise<{ extRef: string; amount: number; status: string }[]>;
}

const AMOUNT = 1000; // 10 UAH, in kopecks
const request = (reference: string) => ({
  reference,
  amount: AMOUNT,
  description: 'contract test',
  resultUrl: 'https://example.com/pay/x?returned=1',
  callbackUrl: 'https://example.com/api/payments/callback',
  expiresAt: new Date(Date.now() + 15 * 60_000),
});
const ref = () => `contract-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function paymentProviderContract(name: string, make: () => Bench | Promise<Bench>, timeout = 10_000) {
  describe(`payment provider contract: ${name}`, () => {
    const paid = async (b: Bench) => {
      const reference = ref();
      const { providerRef, checkout } = await b.provider.createCheckout(request(reference));
      await b.pay(providerRef!, checkout.url);
      return { providerRef: providerRef!, reference };
    };

    it('makes an invoice with a page to pay on, and reports it unpaid', async () => {
      const b = await make();
      const reference = ref();
      const { providerRef, checkout } = await b.provider.createCheckout(request(reference));
      expect(providerRef).toBeTruthy();
      expect(checkout).toMatchObject({ mode: 'redirect', url: expect.stringMatching(/^https:\/\//) });
      expect(await b.provider.fetchStatus(providerRef!)).toMatchObject({ reference, providerRef, status: 'pending', unpaid: true, amount: AMOUNT });
    }, timeout);

    it('knows nothing of an invoice it never made', async () => {
      const b = await make();
      expect(await b.provider.fetchStatus('not-an-invoice-of-ours')).toBeNull();
    }, timeout);

    it('withdraws an unpaid invoice, which then reads as a failed attempt', async () => {
      const b = await make();
      const { providerRef } = await b.provider.createCheckout(request(ref()));
      await b.provider.withdrawCheckout(providerRef!);
      expect((await b.provider.fetchStatus(providerRef!))?.status).toBe('failure');
    }, timeout);

    it('reports a payment: final, with our reference, the amount and the method', async () => {
      const b = await make();
      const { providerRef, reference } = await paid(b);
      expect(await b.provider.fetchStatus(providerRef)).toMatchObject({ reference, providerRef, status: 'success', amount: AMOUNT, method: 'CARD' });
    }, timeout);

    it('refunds once per reference however often it is asked, and once more for another', async () => {
      const b = await make();
      const { providerRef } = await paid(b);
      expect(await b.provider.refund(providerRef, 300, 'refund-a')).toEqual({ state: 'done' });
      expect(await b.provider.refund(providerRef, 300, 'refund-a')).toEqual({ state: 'done' });
      expect((await b.refunds(providerRef)).filter((r) => r.extRef === 'refund-a')).toHaveLength(1);
      expect(await b.provider.refund(providerRef, 200, 'refund-b')).toEqual({ state: 'done' });
      expect((await b.refunds(providerRef)).map((r) => [r.extRef, r.amount])).toEqual([['refund-a', 300], ['refund-b', 200]]);
    }, timeout);

    it('reads a refunded invoice as nothing to act on, since the payment itself stands', async () => {
      const b = await make();
      const { providerRef } = await paid(b);
      await b.provider.refund(providerRef, 300, 'refund-a');
      expect(await b.provider.fetchStatus(providerRef)).toMatchObject({ status: 'pending', unpaid: false });
    }, timeout);

    it('does not refund more than was paid', async () => {
      const b = await make();
      const { providerRef } = await paid(b);
      expect(await b.provider.refund(providerRef, AMOUNT + 1, 'too-much')).toMatchObject({ state: 'failed' });
      expect(await b.refunds(providerRef)).toHaveLength(0);
    }, timeout);
  });
}
