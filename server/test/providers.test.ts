import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPlata } from '../src/integrations/payments/plata.js';
import { toResult } from '../src/integrations/payments/plataProtocol.js';

function keys() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    /** As GET /api/merchant/pubkey returns it: base64 of the PEM. */
    pubkey: Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64'),
    signed: (payload: unknown) => {
      const body = Buffer.from(JSON.stringify(payload));
      return { body, signature: sign('sha256', body, privateKey).toString('base64') };
    },
  };
}

/** A fetch stand-in that records requests and answers by path. */
function fakeFetch(answers: Record<string, unknown>, status = 200) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ url: u, init });
    return new Response(JSON.stringify(answers[u.pathname] ?? {}), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const plata = (f: typeof fetch) => createPlata({ token: 'test-token', fetch: f });
const json = (init: RequestInit) => JSON.parse(String(init.body));
const invoice = { invoiceId: 'inv1', reference: 'p1', amount: 15000, ccy: 980, status: 'success', paymentInfo: { paymentMethod: 'apple' } };

describe('Plata statuses', () => {
  it('maps final and intermediate statuses', () => {
    expect(toResult(invoice)).toEqual({ reference: 'p1', providerRef: 'inv1', status: 'success', amount: 15000, method: 'APPLE_PAY' });
    for (const status of ['failure', 'expired']) expect(toResult({ ...invoice, status }).status).toBe('failure');
    for (const status of ['processing', 'hold', 'reversed']) expect(toResult({ ...invoice, status })).toMatchObject({ status: 'pending', unpaid: false });
    expect(toResult({ ...invoice, status: 'created' })).toMatchObject({ status: 'pending', unpaid: true });
  });
  it('counts monobank, wallet and card-number payments as card', () => {
    for (const paymentMethod of ['pan', 'monobank', 'wallet', 'direct']) expect(toResult({ ...invoice, paymentInfo: { paymentMethod } }).method).toBe('CARD');
    expect(toResult({ ...invoice, paymentInfo: { paymentMethod: 'google' } }).method).toBe('GOOGLE_PAY');
  });
  it('says when the invoice last changed, which for a payment is when it was made', () => {
    expect(toResult({ ...invoice, modifiedDate: '2026-12-07T20:51:21Z' }).at).toEqual(new Date('2026-12-07T20:51:21Z'));
  });
  it('refuses another currency', () => {
    expect(() => toResult({ ...invoice, ccy: 840 })).toThrow(/currency/);
  });
});

describe('Plata adapter', () => {
  it('creates an invoice that expires with the hold and returns its page', async () => {
    const f = fakeFetch({ '/api/merchant/invoice/create': { invoiceId: 'inv1', pageUrl: 'https://pay.mbnk.biz/inv1' } });
    const r = await plata(f.fn).createCheckout({
      reference: 'p1', amount: 15050, description: 'Бронювання',
      resultUrl: 'https://shop/pay/p1?returned=1', callbackUrl: 'https://shop/api/payments/callback', expiresAt: new Date(Date.now() + 600_000),
    });
    expect(r).toEqual({ providerRef: 'inv1', checkout: { mode: 'redirect', url: 'https://pay.mbnk.biz/inv1' } });
    expect(f.calls[0].url.href).toBe('https://api.monobank.ua/api/merchant/invoice/create');
    expect(f.calls[0].init.headers).toMatchObject({ 'x-token': 'test-token' });
    const sent = json(f.calls[0].init);
    expect(sent).toMatchObject({
      amount: 15050, ccy: 980, merchantPaymInfo: { reference: 'p1', destination: 'Бронювання' },
      redirectUrl: 'https://shop/pay/p1?returned=1', webHookUrl: 'https://shop/api/payments/callback',
    });
    expect(sent.validity).toBeGreaterThan(590);
    expect(sent.validity).toBeLessThanOrEqual(600);
  });

  it('accepts callbacks signed by monobank and rejects everything else', async () => {
    const mono = keys();
    const f = fakeFetch({ '/api/merchant/pubkey': { key: mono.pubkey } });
    const p = plata(f.fn);
    const ok = mono.signed(invoice);
    expect(await p.parseCallback(ok.body, ok.signature)).toMatchObject({ reference: 'p1', status: 'success', amount: 15000 });
    await expect(p.parseCallback(Buffer.from(JSON.stringify({ ...invoice, amount: 1 })), ok.signature)).rejects.toThrow(/signature/);
    const forged = keys().signed(invoice);
    await expect(p.parseCallback(forged.body, forged.signature)).rejects.toThrow(/signature/);
    // The key is cached, and forged callbacks can't make us re-fetch it over and over.
    expect(f.calls.length).toBe(1);
  });

  describe('refund', () => {
    const status = '/api/merchant/invoice/status';
    const cancel = '/api/merchant/invoice/cancel';
    const listed = (...states: string[]) => ({ ...invoice, cancelList: states.map((s) => ({ status: s, extRef: 'r1', amount: 100 })) });
    const sends = (f: ReturnType<typeof fakeFetch>) => f.calls.filter((c) => c.url.pathname === cancel);
    const refund = (f: typeof fetch) => plata(f).refund('inv1', 100, 'r1');

    it('sends by invoice, amount and our reference when the invoice does not list it yet', async () => {
      for (const [answer, state] of [['success', 'done'], ['processing', 'pending'], ['failure', 'failed']]) {
        const f = fakeFetch({ [status]: { ...invoice, cancelList: [{ status: 'success', extRef: 'another' }] }, [cancel]: { status: answer } });
        expect((await refund(f.fn)).state).toBe(state);
        expect(sends(f).map((c) => json(c.init))).toEqual([{ invoiceId: 'inv1', amount: 100, extRef: 'r1' }]);
      }
    });

    it('never sends a refund the invoice already lists as done or in progress', async () => {
      for (const [states, state] of [[['success'], 'done'], [['processing'], 'pending'], [['failure', 'success'], 'done'], [['something-new'], 'pending']] as const) {
        const f = fakeFetch({ [status]: listed(...states) });
        expect((await refund(f.fn)).state).toBe(state);
        expect(sends(f)).toEqual([]);
      }
    });

    it('sends again after a listed failure', async () => {
      const f = fakeFetch({ [status]: listed('failure'), [cancel]: { status: 'success' } });
      expect((await refund(f.fn)).state).toBe('done');
      expect(sends(f).length).toBe(1);
    });

    it('does not send when it cannot look the refund up, and reports errors as failed', async () => {
      const down = fakeFetch({ [status]: { errText: 'busy' } }, 429);
      expect(await refund(down.fn)).toMatchObject({ state: 'failed', error: expect.stringContaining('busy') });
      expect(sends(down)).toEqual([]);
      const broken = (async () => { throw new Error('ECONNRESET'); }) as unknown as typeof fetch;
      expect(await refund(broken)).toEqual({ state: 'failed', error: 'ECONNRESET' });
    });
  });

  it('asks for an invoice status and withdraws an unpaid invoice', async () => {
    const f = fakeFetch({ '/api/merchant/invoice/status': invoice });
    expect(await plata(f.fn).fetchStatus('inv1')).toMatchObject({ status: 'success', providerRef: 'inv1' });
    expect(f.calls[0].url.search).toBe('?invoiceId=inv1');
    await plata(f.fn).withdrawCheckout('inv1');
    expect(f.calls[1].url.pathname).toBe('/api/merchant/invoice/remove');
    expect(json(f.calls[1].init)).toEqual({ invoiceId: 'inv1' });
    expect(await plata(fakeFetch({}, 404).fn).fetchStatus('nope')).toBeNull();
  });
});
