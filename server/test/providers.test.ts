import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeData, envelope, liqpayDate, sign, toResult, verify } from '../src/integrations/payments/liqpayProtocol.js';
import { createLiqpay } from '../src/integrations/payments/liqpay.js';
import { createTurboSms, sendPayload, turboPhone } from '../src/integrations/messaging/turbosms.js';

const KEY = 'sandbox_private';

/** A fetch stand-in that records requests and answers with the given JSON. */
function fakeFetch(answer: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const formData = (init: RequestInit) => decodeData(new URLSearchParams(String(init.body)).get('data')!);

describe('LiqPay envelope', () => {
  it('signs as base64(sha1(key + data + key)), the SDK formula', () => {
    const data = 'eyJhIjoxfQ==';
    const expected = createHash('sha1').update(KEY + data + KEY).digest('base64');
    expect(sign(KEY, data)).toBe(expected);
  });
  it('accepts SHA-1 and SHA3-256 signatures, rejects anything else', () => {
    const { data, signature } = envelope(KEY, { order_id: 'p1' });
    expect(verify(KEY, data, signature)).toBe(true);
    expect(verify(KEY, data, sign(KEY, data, 'sha3-256'))).toBe(true);
    expect(verify('other', data, signature)).toBe(false);
    expect(verify(KEY, data, 'garbage')).toBe(false);
  });
  it('formats expired_date in UTC', () => {
    expect(liqpayDate(new Date('2026-12-02T10:05:09.123Z'))).toBe('2026-12-02 10:05:09');
  });
});

describe('LiqPay statuses', () => {
  const base = { order_id: 'p1', amount: 150, paytype: 'apay', payment_id: 42 };
  it('maps final and intermediate statuses', () => {
    expect(toResult({ ...base, status: 'success' }, { sandbox: false })).toEqual({
      orderId: 'p1', status: 'success', amount: 15000, method: 'APPLE_PAY', providerRef: '42',
    });
    for (const s of ['failure', 'error', 'try_again']) expect(toResult({ ...base, status: s }, { sandbox: false }).status).toBe('failure');
    for (const s of ['3ds_verify', 'processing', 'wait_accept', 'reversed']) expect(toResult({ ...base, status: s }, { sandbox: false }).status).toBe('pending');
  });
  it('treats "sandbox" as success only with sandbox keys', () => {
    expect(toResult({ ...base, status: 'sandbox' }, { sandbox: true }).status).toBe('success');
    expect(toResult({ ...base, status: 'sandbox' }, { sandbox: false }).status).toBe('pending');
  });
  it('rounds decimal hryvnias to kopecks', () => {
    expect(toResult({ ...base, amount: 7.34, status: 'success' }, { sandbox: false }).amount).toBe(734);
  });
});

describe('LiqPay adapter', () => {
  const lp = (f: typeof fetch) => createLiqpay({ publicKey: 'sandbox_pub', privateKey: KEY, algo: 'sha1', fetch: f });

  it('builds a signed checkout form for one payment method', () => {
    const c = lp(fakeFetch({}).fn).createCheckout({
      orderId: 'p1', amount: 15050, description: 'Бронювання', method: 'gpay',
      resultUrl: 'https://shop/pay/p1?returned=1', serverUrl: 'https://shop/api/payments/callback', expiresAt: new Date('2026-12-02T10:20:00Z'),
    });
    if (c.mode !== 'form') throw new Error('expected form');
    expect(c.action).toBe('https://www.liqpay.ua/api/3/checkout');
    expect(verify(KEY, c.fields.data, c.fields.signature)).toBe(true);
    expect(decodeData(c.fields.data)).toMatchObject({
      action: 'pay', public_key: 'sandbox_pub', amount: '150.50', currency: 'UAH', order_id: 'p1', paytypes: 'gpay',
      language: 'uk', server_url: 'https://shop/api/payments/callback', expired_date: '2026-12-02 10:20:00',
    });
  });

  it('rejects callbacks with a bad signature, another merchant or another currency', () => {
    const p = lp(fakeFetch({}).fn);
    const ok = envelope(KEY, { order_id: 'p1', status: 'success', amount: 150, public_key: 'sandbox_pub', currency: 'UAH' });
    expect(p.parseCallback(ok).status).toBe('success');
    expect(() => p.parseCallback({ data: ok.data, signature: 'x' })).toThrow(/signature/);
    expect(() => p.parseCallback(envelope(KEY, { order_id: 'p1', public_key: 'someone_else' }))).toThrow(/merchant/);
    expect(() => p.parseCallback(envelope(KEY, { order_id: 'p1', currency: 'USD' }))).toThrow(/currency/);
  });

  it('refunds by order and amount; reports declines and network errors', async () => {
    const ok = fakeFetch({ result: 'ok', status: 'reversed' });
    expect(await lp(ok.fn).refund('p1', 15000)).toEqual({ ok: true });
    expect(ok.calls[0].url).toBe('https://www.liqpay.ua/api/request');
    expect(formData(ok.calls[0].init)).toMatchObject({ action: 'refund', order_id: 'p1', amount: '150.00' });

    expect(await lp(fakeFetch({ result: 'error', err_description: 'insufficient funds' }).fn).refund('p1', 100)).toEqual({ ok: false, error: 'insufficient funds' });
    const broken = (async () => { throw new Error('ECONNRESET'); }) as unknown as typeof fetch;
    expect(await lp(broken).refund('p1', 100)).toEqual({ ok: false, error: 'ECONNRESET' });
  });

  it('asks for status; an unknown order is null', async () => {
    expect(await lp(fakeFetch({ result: 'ok', status: 'success', order_id: 'p1', amount: 150, payment_id: 7 }).fn).fetchStatus('p1'))
      .toMatchObject({ status: 'success', amount: 15000, providerRef: '7' });
    expect(await lp(fakeFetch({ result: 'error', err_code: 'payment_not_found' }).fn).fetchStatus('p1')).toBeNull();
  });
});

describe('TurboSMS', () => {
  it('uses 380… numbers and adds Viber only when a Viber sender is set', () => {
    expect(turboPhone('+380671234567')).toBe('380671234567');
    expect(sendPayload('+380671234567', 'hi', { sms: 'NAZVA' })).toEqual({ recipients: ['380671234567'], sms: { sender: 'NAZVA', text: 'hi' } });
    expect(sendPayload('+380671234567', 'hi', { sms: 'NAZVA', viber: 'Nazva' })).toMatchObject({ viber: { sender: 'Nazva', text: 'hi' } });
  });

  it('sends with a Bearer token and returns the message id', async () => {
    const f = fakeFetch({ response_code: 800, response_status: 'SUCCESS_MESSAGE_ACCEPTED', response_result: [{ phone: '380671234567', response_code: 0, message_id: 'm-1', response_status: 'OK' }] });
    const r = await createTurboSms({ token: 't0k', smsSender: 'NAZVA', fetch: f.fn }).send('+380671234567', 'Код: 1234');
    expect(r).toEqual({ channel: 'SMS', providerRef: 'm-1' });
    expect((f.calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer t0k');
    expect(f.calls[0].url).toBe('https://api.turbosms.ua/message/send.json');
  });

  it('records VIBER for hybrid sends', async () => {
    const f = fakeFetch({ response_code: 800, response_status: 'OK', response_result: [{ phone: '380671234567', response_code: 0, message_id: 'm-2', response_status: 'OK' }] });
    expect((await createTurboSms({ token: 't', smsSender: 'NAZVA', viberSender: 'Nazva', fetch: f.fn }).send('+380671234567', 'x')).channel).toBe('VIBER');
  });

  it('throws when the recipient is refused, so the failure is logged', async () => {
    const f = fakeFetch({ response_code: 802, response_status: 'SUCCESS_MESSAGE_PARTIAL_ACCEPTED', response_result: [{ phone: '380671234567', response_code: 406, message_id: null, response_status: 'NOT_ALLOWED_RECIPIENT_COUNTRY' }] });
    await expect(createTurboSms({ token: 't', smsSender: 'NAZVA', fetch: f.fn }).send('+380671234567', 'x')).rejects.toThrow(/NOT_ALLOWED_RECIPIENT_COUNTRY/);
    await expect(createTurboSms({ token: 't', smsSender: 'NAZVA', fetch: fakeFetch({ response_code: 301, response_status: 'INVALID_TOKEN', response_result: null }).fn }).send('+380671234567', 'x')).rejects.toThrow(/INVALID_TOKEN/);
  });
});
