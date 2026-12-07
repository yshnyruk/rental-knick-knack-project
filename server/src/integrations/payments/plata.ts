import type { KeyObject } from 'node:crypto';
import { config } from '../../config.js';
import { parsePublicKey, toResult, UAH, verifyBody } from './plataProtocol.js';
import type { PaymentProvider } from './types.js';

/**
 * Real plata by mono (monobank internet acquiring). A test token from https://api.monobank.ua moves no money
 * and accepts any card number that passes the Luhn check (no Apple Pay / Google Pay).
 */
const API = 'https://api.monobank.ua/api/merchant';
const KEY_REFETCH_MS = 60_000;

class PlataError extends Error {
  constructor(readonly status: number, body: string) {
    super(`Plata HTTP ${status}: ${body.slice(0, 300)}`);
  }
}

export function createPlata(opts: { token: string; fetch?: typeof fetch }): PaymentProvider {
  const http = opts.fetch ?? fetch;

  /** Throws on network errors and non-2xx answers. */
  async function request(path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await http(`${API}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-token': opts.token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new PlataError(res.status, text);
    return text ? JSON.parse(text) : {};
  }

  let key: { value: KeyObject; at: number } | null = null;
  async function publicKey(refresh = false) {
    if (!key || (refresh && Date.now() - key.at > KEY_REFETCH_MS)) {
      key = { value: parsePublicKey(String((await request('pubkey')).key)), at: Date.now() };
    }
    return key.value;
  }

  return {
    name: 'plata',

    async createCheckout(req) {
      const seconds = req.expiresAt ? Math.floor((req.expiresAt.getTime() - Date.now()) / 1000) : null;
      const r = await request('invoice/create', {
        amount: req.amount,
        ccy: UAH,
        merchantPaymInfo: { reference: req.reference, destination: req.description },
        redirectUrl: req.resultUrl,
        webHookUrl: req.callbackUrl,
        ...(seconds === null ? {} : { validity: Math.max(60, seconds) }),
      });
      return { providerRef: String(r.invoiceId), checkout: { mode: 'redirect', url: String(r.pageUrl) } };
    },

    async withdrawCheckout(invoiceId) {
      await request('invoice/remove', { invoiceId });
    },

    async parseCallback(body, signature) {
      // monobank rotates the key rarely: re-fetch it only when a signature stops matching.
      if (!verifyBody(await publicKey(), body, signature) && !verifyBody(await publicKey(true), body, signature)) {
        throw new Error('Bad Plata signature');
      }
      return toResult(JSON.parse(body.toString('utf8')));
    },

    async fetchStatus(invoiceId) {
      try {
        return toResult(await request(`invoice/status?${new URLSearchParams({ invoiceId })}`));
      } catch (e) {
        if (e instanceof PlataError && e.status === 404) return null;
        throw e;
      }
    },

    async refund(invoiceId, amount, reference) {
      try {
        // monobank pays again for a repeated extRef (checked 2026-12-07 with a test token), so look before sending.
        const { cancelList } = await request(`invoice/status?${new URLSearchParams({ invoiceId })}`);
        const earlier = ((cancelList ?? []) as { extRef?: string; status?: string }[]).filter((c) => c.extRef === reference);
        if (earlier.some((c) => c.status === 'success')) return { state: 'done' };
        // Anything but a failure (processing, or a status we don't know) may still go through: don't send again.
        if (earlier.some((c) => c.status !== 'failure')) return { state: 'pending' };
        const r = await request('invoice/cancel', { invoiceId, amount, extRef: reference });
        if (r.status === 'success') return { state: 'done' };
        if (r.status === 'processing') return { state: 'pending' };
        return { state: 'failed', error: String(r.status ?? 'refund declined') };
      } catch (e) {
        return { state: 'failed', error: (e as Error).message };
      }
    },
  };
}

export const plata = (): PaymentProvider => createPlata({ token: config.monoToken });
