import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeBank, type FakeBank } from '../src/integrations/payments/fakeBank.js';
import { createPlata } from '../src/integrations/payments/plata.js';
import { paymentProviderContract, type Bench } from './paymentProvider.contract.js';

/** The real plata adapter against the fake bank used in development and in the integration tests. */
function setup() {
  const bank = createFakeBank({ pageUrl: (id) => `https://bank.example/${id}` });
  const provider = createPlata({ token: 'mock-token', fetch: bank.fetch });
  return { bank, provider };
}

paymentProviderContract('fake bank', (): Bench => {
  const { bank, provider } = setup();
  const idOf = (url: string) => url.split('/').pop()!;
  return {
    provider,
    async pay(_ref, url) {
      bank.act(idOf(url), 'pay');
    },
    async refunds(ref) {
      return (bank.invoice(ref).cancelList ?? []).map(({ extRef, amount, status }) => ({ extRef, amount, status }));
    },
  };
});

describe('the fake bank itself', () => {
  let bank: FakeBank;
  let provider: ReturnType<typeof setup>['provider'];
  beforeEach(() => ({ bank, provider } = setup()));
  afterEach(() => vi.useRealTimers());

  const invoice = async (extra: { expiresAt?: Date } = {}) => {
    const { providerRef } = await provider.createCheckout({
      reference: 'p1', amount: 5000, description: 'x', resultUrl: 'https://shop/pay/p1?returned=1', callbackUrl: 'https://shop/cb', ...extra,
    });
    return providerRef!;
  };

  it('signs callbacks the adapter accepts, and nothing else', async () => {
    const id = await invoice();
    const { callback } = bank.act(id, 'pay');
    expect(await provider.parseCallback(callback!.body, callback!.signature)).toMatchObject({ reference: 'p1', providerRef: id, status: 'success', amount: 5000 });
    await expect(provider.parseCallback(Buffer.from(callback!.body.toString().replace('5000', '1')), callback!.signature)).rejects.toThrow(/signature/);
    const other = createFakeBank({ pageUrl: () => '' }).encodeCallback({ invoiceId: id, status: 'success' });
    await expect(provider.parseCallback(other.body, other.signature)).rejects.toThrow(/signature/);
  });

  it('lets a declined customer try again on the same invoice, but not pay one that is gone', async () => {
    const id = await invoice();
    expect((await provider.parseCallback(...Object.values(bank.act(id, 'decline').callback!) as [Buffer, string])).status).toBe('failure');
    bank.act(id, 'pay');
    expect((await provider.fetchStatus(id))?.status).toBe('success');
    await expect(async () => bank.act(id, 'pay')).rejects.toThrow(/can't be paid/);
  });

  it('sends no callback while 3-D Secure is open or when the callback is lost; the status still tells', async () => {
    const a = await invoice();
    expect(bank.act(a, 'processing').callback).toBeNull();
    expect(await provider.fetchStatus(a)).toMatchObject({ status: 'pending', unpaid: false });
    const b = await invoice();
    expect(bank.act(b, 'pay-lost-callback').callback).toBeNull();
    expect((await provider.fetchStatus(b))?.status).toBe('success');
    expect(bank.finishProcessing(a, 'pay').callback).not.toBeNull();
  });

  it('stops accepting payment once the validity has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const id = await invoice({ expiresAt: new Date(Date.now() + 120_000) });
    vi.setSystemTime(Date.now() + 121_000);
    expect((await provider.fetchStatus(id))?.status).toBe('failure');
    expect(() => bank.act(id, 'pay')).toThrow(/can't be paid/);
  });

  it('repeats a refund reference when nobody looks first, as monobank does', async () => {
    const id = await invoice();
    bank.act(id, 'pay');
    const cancel = (extRef: string) => bank.fetch('https://api.monobank.ua/api/merchant/invoice/cancel', { method: 'POST', headers: { 'x-token': 't' }, body: JSON.stringify({ invoiceId: id, amount: 1000, extRef }) });
    await cancel('same');
    await cancel('same');
    expect(bank.invoice(id).cancelList).toHaveLength(2);
  });

  it('keeps a refund processing until the bank decides, and lets a declined one be sent again', async () => {
    const id = await invoice();
    bank.act(id, 'pay');
    bank.setRefundMode('processing');
    expect(await provider.refund(id, 1000, 'r1')).toEqual({ state: 'pending' });
    expect(await provider.refund(id, 1000, 'r1')).toEqual({ state: 'pending' }); // not sent again
    expect(bank.invoice(id).cancelList).toHaveLength(1);
    bank.settleRefunds('success');
    expect(await provider.refund(id, 1000, 'r1')).toEqual({ state: 'done' });

    bank.setRefundMode('declined');
    expect(await provider.refund(id, 500, 'r2')).toMatchObject({ state: 'failed' });
    bank.setRefundMode('ok');
    expect(await provider.refund(id, 500, 'r2')).toEqual({ state: 'done' });
  });
});
