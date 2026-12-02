import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { Countdown, ErrorState, Loading, TopBar, useCountdown } from '../components/ui';
import { dayMonth, money } from '../lib/format';

interface PaymentInfo {
  id: string;
  kind: 'BOOKING_FEE' | 'ORDER' | 'COD_PREPAYMENT';
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  late: boolean;
  lastAttempt: 'failure' | null;
  holdExpiresAt: string | null;
  bookingToken: string | null;
  bookingDate: string | null;
  orderToken: string | null;
  orderNumber: number | null;
}

type Method = 'card' | 'apay' | 'gpay';
type Checkout = { mode: 'form'; action: string; fields: Record<string, string> } | { mode: 'mock' };

/** How long to wait for the bank's confirmation after the customer comes back from LiqPay. */
const CONFIRM_WAIT_MS = 60_000;

/** LiqPay's hosted checkout only accepts a form POST, so build one and submit it. */
function submitForm(c: { action: string; fields: Record<string, string> }) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = c.action;
  form.acceptCharset = 'utf-8';
  for (const [name, value] of Object.entries(c.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

/**
 * C-06 payment. Card details are entered on LiqPay's hosted page (NFR-08), never here:
 * each button opens LiqPay with only that method. LiqPay sends the customer back with ?returned=1,
 * and the page waits for the confirmation (asking the server to check with LiqPay).
 * With the mock provider (development) the buttons ask the dev API to simulate the bank instead.
 */
export function PaymentPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const returned = params.get('returned') === '1';
  const [returnedAt] = useState(() => Date.now());
  const [state, setState] = useState<'idle' | 'processing' | 'failed'>('idle');

  const q = useQuery({
    queryKey: ['payment', id, returned],
    queryFn: () => api.get<PaymentInfo>(`/payments/${id}${returned ? '?sync=1' : ''}`),
    refetchInterval: (query) => {
      const d = query.state.data;
      const waiting = returned && d?.status === 'PENDING' && !d.lastAttempt && Date.now() - returnedAt < CONFIRM_WAIT_MS;
      return waiting ? 3000 : false;
    },
  });
  const cd = useCountdown(q.data?.holdExpiresAt ?? null);

  useEffect(() => {
    const p = q.data;
    if (p?.status !== 'PAID') return;
    if (p.late) return setState('failed'); // paid after the hold ran out: refunded automatically (BR-29)
    if (p.bookingToken) nav(`/b/${p.bookingToken}/time`, { replace: true });
    else nav(`/o/${p.orderToken}/confirmed`, { replace: true });
  }, [q.data]);

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const p = q.data!;
  const expired = p.status === 'EXPIRED' || (cd && cd.ms === 0);
  const what = p.bookingDate ? `Плата за бронювання · ${dayMonth(p.bookingDate)}` : p.kind === 'COD_PREPAYMENT' ? `Передоплата · замовлення №${p.orderNumber}` : `Замовлення №${p.orderNumber}`;

  const waitingForBank = returned && p.status === 'PENDING' && !p.lastAttempt;
  const bankTimedOut = waitingForBank && Date.now() - returnedAt >= CONFIRM_WAIT_MS;
  const failed = state === 'failed' || (returned && p.lastAttempt === 'failure');

  /** Development only: the mock bank charges and posts a signed callback, as LiqPay would. */
  const mockCharge = async (method: Method, outcome: 'success' | 'failure') => {
    const r = await api.post<{ status: string }>('/dev/liqpay/pay', { paymentId: p.id, method, outcome });
    const fresh = await q.refetch();
    if (r.status !== 'PAID' || fresh.data?.status !== 'PAID') setState('failed');
  };

  const pay = async (method: Method) => {
    setState('processing');
    if (returned) setParams({}, { replace: true }); // a new attempt: forget the previous return from LiqPay
    try {
      const c = await api.post<Checkout>(`/payments/${p.id}/checkout`, { method });
      if (c.mode === 'form') return submitForm(c); // the browser leaves for LiqPay; keep the spinner
      await mockCharge(method, 'success');
    } catch {
      setState('failed');
    }
  };

  if (expired && p.status !== 'PAID') {
    return (
      <main className="app">
        <TopBar back="/" title="Оплата" />
        <section className="pad sec stack center">
          <div className="n-count n-count--expired" role="timer"><Icon name="info" /><span className="n-count__text">Час вийшов — {p.bookingDate ? 'бронювання' : 'замовлення'} скасовано</span></div>
          <p className="body">{p.bookingDate ? 'Костюми знову доступні для всіх. Якщо вони ще вільні, оформіть бронювання ще раз.' : 'Товари повернулися в продаж. Оформіть замовлення ще раз.'}</p>
          <button className="n-btn n-btn--primary n-btn--block" onClick={() => nav(p.bookingDate ? '/' : '/items')}>Спробувати знову</button>
        </section>
      </main>
    );
  }

  if (state === 'processing' || (waitingForBank && !bankTimedOut)) {
    return (
      <main className="app">
        <section className="pad stack center" style={{ marginTop: 160, alignItems: 'center' }}>
          <span className="n-spinner" style={{ width: 40, height: 40, color: 'var(--burgundy)' }} />
          <h1 className="h2">{waitingForBank ? 'Перевіряємо оплату…' : 'Обробляємо оплату…'}</h1>
          <p className="n-meta">Не закривайте сторінку</p>
        </section>
      </main>
    );
  }

  return (
    <main className="app" style={{ paddingBottom: 32 }}>
      <TopBar back={true} title="Оплата" />
      <div className="pad" style={{ marginTop: 8 }}>
        <Countdown until={p.holdExpiresAt} text={p.bookingDate ? 'Костюми заброньовано для вас ще' : 'Товари відкладено для вас ще'} />
      </div>
      {failed && !p.late && (
        <div className="pad mt-3">
          <div className="note note--err"><Icon name="info" sm /><span><b>Оплата не пройшла.</b> Банк відхилив оплату. Гроші не списано. Спробуйте ще раз або оберіть інший спосіб.</span></div>
        </div>
      )}
      {p.late && (
        <div className="pad mt-3">
          <div className="note note--err"><Icon name="info" sm /><span><b>Оплата надійшла після завершення часу.</b> Ми автоматично повернемо гроші на вашу картку.</span></div>
        </div>
      )}
      {bankTimedOut && (
        <div className="pad mt-3">
          <div className="note"><Icon name="info" sm /><span><b>Банк ще не підтвердив оплату.</b> Якщо гроші списано, {p.bookingDate ? 'бронювання' : 'замовлення'} підтвердиться автоматично, і ми надішлемо повідомлення. Не платіть повторно.</span></div>
        </div>
      )}
      <section className="pad sec center">
        <span className="n-label">{what}</span>
        <p style={{ font: '600 44px/48px var(--font-display)', color: 'var(--burgundy)', margin: '8px 0 4px' }}>{money(p.amount)}</p>
        <p className="n-meta" style={{ margin: 0, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Icon name="lock" sm />Сума зафіксована на час оплати</p>
      </section>
      {!p.late && !bankTimedOut && (
        <section className="pad sec stack" style={{ gap: 10 }}>
          <button className="n-btn n-btn--block" style={{ background: 'var(--burgundy-ink)', color: 'var(--on-burgundy)' }} onClick={() => pay('apay')}>Сплатити через Apple Pay</button>
          <button className="n-btn n-btn--secondary n-btn--block" style={{ color: 'var(--burgundy-ink)', boxShadow: 'inset 0 0 0 1.5px var(--burgundy-ink)' }} onClick={() => pay('gpay')}>Сплатити через Google Pay</button>
          <button className="n-btn n-btn--primary n-btn--block" onClick={() => pay('card')}><Icon name="card" sm />Сплатити карткою {money(p.amount)}</button>
          <p className="n-meta center" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}><Icon name="lock" sm />Безпечна оплата через LiqPay</p>
          {import.meta.env.DEV && (
            <button className="n-btn n-btn--ghost n-btn--block" onClick={() => { setState('processing'); mockCharge('card', 'failure').catch(() => setState('failed')); }}>
              Тест: відмова банку
            </button>
          )}
        </section>
      )}
    </main>
  );
}
