import { generateKeyPairSync, sign } from 'node:crypto';
import { UAH } from './plataProtocol.js';

/**
 * A fake monobank acquiring server: the same HTTP interface as https://api.monobank.ua/api/merchant, answered
 * in memory. The real adapter (plata.ts) talks to it through its `fetch`, so development and the tests run the
 * adapter's own code, not a stand-in for it. It keeps what monobank was seen to do (docs/decisions.md):
 * - a repeated refund extRef pays again, so the adapter must look before it sends;
 * - an invoice reads `reversed` after any refund, partial ones included;
 * - a removed invoice reads `expired`, and so does one whose `validity` has passed;
 * - a refund can be `processing` for a while; callbacks carry the invoice status and an X-Sign signature.
 * What nobody can do here: pay. A person (or a test) plays the customer with `act`.
 */
export type InvoiceStatus = 'created' | 'processing' | 'success' | 'failure' | 'expired' | 'reversed';
export type RefundMode = 'ok' | 'declined' | 'processing';
/** What the customer does on the hosted page. */
export type Scenario = 'pay' | 'decline' | 'processing' | 'pay-lost-callback';

interface Cancel {
  status: 'processing' | 'success' | 'failure';
  amount: number;
  ccy: number;
  extRef: string;
  createdDate: string;
  modifiedDate: string;
}

interface Invoice {
  invoiceId: string;
  reference: string;
  amount: number;
  status: InvoiceStatus;
  createdAt: number;
  modifiedAt: number;
  validityMs: number;
  redirectUrl: string;
  webHookUrl: string;
  paid: boolean;
  cancelList: Cancel[];
}

export class BankRefusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const iso = (ms: number) => new Date(ms).toISOString();

export function createFakeBank(opts: { pageUrl: (invoiceId: string) => string; refundMode?: RefundMode }) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const invoices = new Map<string, Invoice>();
  let refundMode: RefundMode = opts.refundMode ?? 'ok';
  let counter = 0;
  let down = false;

  /** The invoice as monobank states it, in the answer of invoice/status and in callbacks. */
  function view(inv: Invoice) {
    if (inv.status === 'created' && Date.now() > inv.createdAt + inv.validityMs) {
      inv.status = 'expired';
      inv.modifiedAt = inv.createdAt + inv.validityMs;
    }
    return {
      invoiceId: inv.invoiceId,
      status: inv.status,
      amount: inv.amount,
      ccy: UAH,
      reference: inv.reference,
      createdDate: iso(inv.createdAt),
      modifiedDate: iso(inv.modifiedAt),
      ...(inv.paid ? { paymentInfo: { paymentMethod: 'pan' } } : {}),
      ...(inv.cancelList.length ? { cancelList: inv.cancelList } : {}),
    };
  }

  const find = (id: unknown) => {
    const inv = invoices.get(String(id));
    if (!inv) throw new BankRefusal(404, 'invoice not found');
    return inv;
  };

  function encodeCallback(payload: Record<string, unknown>) {
    const body = Buffer.from(JSON.stringify(payload));
    return { body, signature: sign('sha256', body, privateKey).toString('base64') };
  }

  function route(method: string, path: string, query: URLSearchParams, body: Record<string, any>): unknown {
    if (method === 'GET' && path === 'pubkey') {
      return { key: Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64') };
    }
    if (method === 'POST' && path === 'invoice/create') {
      if (!Number.isInteger(body.amount) || body.amount <= 0) throw new BankRefusal(400, 'bad amount');
      if (body.ccy !== UAH) throw new BankRefusal(400, 'bad currency');
      const invoiceId = `mock_${++counter}`;
      const now = Date.now();
      invoices.set(invoiceId, {
        invoiceId,
        reference: String(body.merchantPaymInfo?.reference ?? ''),
        amount: body.amount,
        status: 'created',
        createdAt: now,
        modifiedAt: now,
        validityMs: (Number(body.validity) || 24 * 3600) * 1000,
        redirectUrl: String(body.redirectUrl ?? ''),
        webHookUrl: String(body.webHookUrl ?? ''),
        paid: false,
        cancelList: [],
      });
      return { invoiceId, pageUrl: opts.pageUrl(invoiceId) };
    }
    if (method === 'GET' && path === 'invoice/status') return view(find(query.get('invoiceId')));
    if (method === 'POST' && path === 'invoice/remove') {
      const inv = find(body.invoiceId);
      if (view(inv).status !== 'created') throw new BankRefusal(400, `invoice is ${inv.status}`);
      inv.status = 'expired';
      inv.modifiedAt = Date.now();
      return {};
    }
    if (method === 'POST' && path === 'invoice/cancel') {
      const inv = find(body.invoiceId);
      if (inv.status !== 'success' && inv.status !== 'reversed') throw new BankRefusal(400, 'invoice is not paid');
      const refunded = inv.cancelList.filter((c) => c.status !== 'failure').reduce((s, c) => s + c.amount, 0);
      if (!Number.isInteger(body.amount) || body.amount <= 0 || body.amount > inv.amount - refunded) throw new BankRefusal(400, 'bad refund amount');
      const now = iso(Date.now());
      // No look-up by extRef: a repeated one pays again, as the real bank does.
      const status = refundMode === 'ok' ? 'success' : refundMode === 'declined' ? 'failure' : 'processing';
      inv.cancelList.push({ status, amount: body.amount, ccy: UAH, extRef: String(body.extRef ?? ''), createdDate: now, modifiedDate: now });
      if (status !== 'failure') {
        inv.status = 'reversed';
        inv.modifiedAt = Date.now();
      }
      return { status, createdDate: now, modifiedDate: now };
    }
    throw new BankRefusal(404, `unknown request ${method} ${path}`);
  }

  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    if (down) throw new TypeError('fetch failed: ECONNRESET');
    const u = new URL(String(url));
    const path = u.pathname.replace(/^\/api\/merchant\//, '');
    if (!new Headers(init?.headers).get('x-token')) return reply(401, { errCode: 'forbidden', errText: 'no token' });
    try {
      return reply(200, route(init?.method ?? 'GET', path, u.searchParams, init?.body ? JSON.parse(String(init.body)) : {}));
    } catch (e) {
      if (e instanceof BankRefusal) return reply(e.status, { errCode: 'refused', errText: e.message });
      throw e;
    }
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    encodeCallback,

    /** The customer acts on the hosted page. Returns the callback monobank would send, if any, and where the customer goes next. */
    act(invoiceId: string, scenario: Scenario) {
      const inv = find(invoiceId);
      const current = view(inv).status;
      if (current !== 'created' && current !== 'failure') throw new BankRefusal(409, `The invoice is ${current}: it can't be paid any more`);
      inv.status = scenario === 'pay' || scenario === 'pay-lost-callback' ? 'success' : scenario === 'decline' ? 'failure' : 'processing';
      inv.paid = inv.status === 'success';
      inv.modifiedAt = Date.now();
      const send = scenario === 'pay' || scenario === 'decline';
      return { callback: send ? encodeCallback(view(inv)) : null, resultUrl: inv.redirectUrl, webHookUrl: inv.webHookUrl };
    },

    /** An invoice made behind the shop's back (dev helpers and tests); the shop's own go through the adapter. */
    openInvoice(o: { reference: string; amount: number; redirectUrl: string }) {
      const r = route('POST', 'invoice/create', new URLSearchParams(), { amount: o.amount, ccy: UAH, merchantPaymInfo: { reference: o.reference }, redirectUrl: o.redirectUrl }) as { invoiceId: string };
      return r.invoiceId;
    },

    /** An invoice stuck in 3-D Secure ends one way or the other. */
    finishProcessing(invoiceId: string, outcome: 'pay' | 'decline') {
      const inv = find(invoiceId);
      if (inv.status !== 'processing') throw new BankRefusal(409, `The invoice is ${inv.status}`);
      inv.status = outcome === 'pay' ? 'success' : 'failure';
      inv.paid = outcome === 'pay';
      inv.modifiedAt = Date.now();
      return { callback: encodeCallback(view(inv)) };
    },

    setRefundMode(mode: RefundMode) {
      refundMode = mode;
    },
    get refundMode() {
      return refundMode;
    },
    /** Refunds that were "processing" end as monobank eventually decides. */
    settleRefunds(outcome: 'success' | 'failure') {
      for (const inv of invoices.values()) {
        for (const c of inv.cancelList) if (c.status === 'processing') Object.assign(c, { status: outcome, modifiedDate: iso(Date.now()) });
      }
    },

    /** The bank can't be reached (tests). */
    setDown(value: boolean) {
      down = value;
    },
    /** Time passes for an invoice: everything that happened to it happened `ms` earlier (tests). */
    age(invoiceId: string, ms: number) {
      const inv = find(invoiceId);
      inv.createdAt -= ms;
      inv.modifiedAt -= ms;
    },
    invoice: (invoiceId: string) => view(find(invoiceId)),
    recentInvoices: () => [...invoices.values()].reverse().slice(0, 20).map(view),
    /** Forget everything (tests). */
    reset() {
      invoices.clear();
      down = false;
      refundMode = opts.refundMode ?? 'ok';
    },
  };
}

export type FakeBank = ReturnType<typeof createFakeBank>;
