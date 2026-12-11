import { paymentProviderContract, type Bench } from './paymentProvider.contract.js';
import { createPlata } from '../src/integrations/payments/plata.js';

/**
 * The same contract against the real monobank, with a TEST token (https://api.monobank.ua): `npm run test:plata -w server`.
 * MONO_TEST_TOKEN is read here and nowhere else; the shop's own MONO_TOKEN is never used by a test.
 * A test token moves no money and accepts any card number that passes the Luhn check, e.g. 4242 4242 4242 4242.
 * monobank has no way to pay an invoice by API, so each paid test prints a link and waits for you to pay it.
 */
const token = process.env.MONO_TEST_TOKEN;
if (!token) throw new Error('Set MONO_TEST_TOKEN to a monobank TEST token (not the live one) to run this');

const API = 'https://api.monobank.ua/api/merchant';
const provider = createPlata({ token });
const WAIT_MS = 5 * 60_000;

paymentProviderContract('monobank (test token)', (): Bench => ({
  provider,
  async pay(providerRef, pageUrl) {
    console.log(`\n>>> Pay this invoice with any Luhn-valid test card (waiting up to 5 minutes):\n>>> ${pageUrl}\n`);
    const until = Date.now() + WAIT_MS;
    while ((await provider.fetchStatus(providerRef))?.status !== 'success') {
      if (Date.now() > until) throw new Error('The invoice was not paid in time');
      await new Promise((r) => setTimeout(r, 2000));
    }
  },
  async refunds(providerRef) {
    const res = await fetch(`${API}/invoice/status?${new URLSearchParams({ invoiceId: providerRef })}`, { headers: { 'x-token': token } });
    const { cancelList = [] } = (await res.json()) as { cancelList?: { extRef: string; amount: number; status: string }[] };
    return cancelList.map(({ extRef, amount, status }) => ({ extRef, amount, status }));
  },
}), 6 * 60_000);
