import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { Countdown, ErrorState, Field, Loading, TextInput, TopBar, useCountdown } from '../components/ui';
import { dayMonth, money } from '../lib/format';

interface PaymentInfo {
  id: string;
  kind: 'BOOKING_FEE' | 'ORDER' | 'COD_PREPAYMENT';
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  holdExpiresAt: string | null;
  bookingToken: string | null;
  bookingDate: string | null;
  orderToken: string | null;
  orderNumber: number | null;
}

/** Card that the mock bank declines, to try the failure state. */
const DECLINE_CARD = '4000000000000002';

/**
 * C-06 payment. In this version the page plays the payment provider's hosted checkout (mock LiqPay):
 * it asks the dev API to "charge", which posts a signed callback to the server exactly as LiqPay would.
 * With a real provider, this page redirects to the provider instead.
 */
export function PaymentPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['payment', id], queryFn: () => api.get<PaymentInfo>(`/payments/${id}`) });
  const [state, setState] = useState<'idle' | 'processing' | 'failed'>('idle');
  const [card, setCard] = useState({ number: '', exp: '', cvv: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cd = useCountdown(q.data?.holdExpiresAt ?? null);

  const done = (p: PaymentInfo) => {
    if (p.bookingToken) nav(`/b/${p.bookingToken}/time`, { replace: true });
    else nav(`/o/${p.orderToken}/confirmed`, { replace: true });
  };
  useEffect(() => {
    if (q.data?.status === 'PAID') done(q.data);
  }, [q.data]);

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const p = q.data!;
  const expired = p.status === 'EXPIRED' || (cd && cd.ms === 0);
  const what = p.bookingDate ? `Плата за бронювання · ${dayMonth(p.bookingDate)}` : p.kind === 'COD_PREPAYMENT' ? `Передоплата · замовлення №${p.orderNumber}` : `Замовлення №${p.orderNumber}`;

  const charge = async (method: 'card' | 'apay' | 'gpay') => {
    if (method === 'card') {
      const e: Record<string, string> = {};
      const digits = card.number.replace(/\D/g, '');
      if (digits.length < 16) e.number = 'Перевірте номер картки';
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.exp)) e.exp = 'ММ/РР';
      if (!/^\d{3}$/.test(card.cvv)) e.cvv = '3 цифри';
      setErrors(e);
      if (Object.keys(e).length) return;
    }
    setState('processing');
    const outcome = method === 'card' && card.number.replace(/\D/g, '') === DECLINE_CARD ? 'failure' : 'success';
    try {
      const r = await api.post<{ status: string }>('/dev/liqpay/pay', { paymentId: p.id, method, outcome });
      if (r.status === 'PAID') {
        const fresh = await q.refetch();
        if (fresh.data?.status === 'PAID') {
          // paid after the hold ran out: the server refunds it automatically (BR-29)
          if (fresh.data.holdExpiresAt && new Date(fresh.data.holdExpiresAt) < new Date()) return setState('failed');
          return done(fresh.data);
        }
      }
      setState('failed');
    } catch {
      setState('failed');
    }
  };

  if (expired) {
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

  if (state === 'processing') {
    return (
      <main className="app">
        <section className="pad stack center" style={{ marginTop: 160, alignItems: 'center' }}>
          <span className="n-spinner" style={{ width: 40, height: 40, color: 'var(--burgundy)' }} />
          <h1 className="h2">Обробляємо оплату…</h1>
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
      {state === 'failed' && (
        <div className="pad mt-3">
          <div className="note note--err"><Icon name="info" sm /><span><b>Оплата не пройшла.</b> Банк відхилив оплату. Гроші не списано. Спробуйте ще раз або оберіть інший спосіб.</span></div>
        </div>
      )}
      <section className="pad sec center">
        <span className="n-label">{what}</span>
        <p style={{ font: '600 44px/48px var(--font-display)', color: 'var(--burgundy)', margin: '8px 0 4px' }}>{money(p.amount)}</p>
        <p className="n-meta" style={{ margin: 0, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Icon name="lock" sm />Сума зафіксована на час оплати</p>
      </section>
      <section className="pad sec stack" style={{ gap: 10 }}>
        <button className="n-btn n-btn--block" style={{ background: 'var(--burgundy-ink)', color: 'var(--on-burgundy)' }} onClick={() => charge('apay')}>Сплатити через Apple Pay</button>
        <button className="n-btn n-btn--secondary n-btn--block" style={{ color: 'var(--burgundy-ink)', boxShadow: 'inset 0 0 0 1.5px var(--burgundy-ink)' }} onClick={() => charge('gpay')}>Сплатити через Google Pay</button>
      </section>
      <div className="pad row" style={{ margin: '22px 0 14px' }}><i style={{ flex: 1, height: 1, background: 'var(--hairline)' }} /><span className="n-meta">або карткою</span><i style={{ flex: 1, height: 1, background: 'var(--hairline)' }} /></div>
      <section className="pad stack" style={{ gap: 14 }}>
        <Field label="Номер картки" id="cn" error={errors.number}>
          <TextInput id="cn" icon="card" inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" value={card.number} error={!!errors.number}
            onChange={(x) => setCard({ ...card, number: x.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ') })} />
        </Field>
        <div className="grid2">
          <Field label="Термін дії" id="ex" error={errors.exp}>
            <TextInput id="ex" inputMode="numeric" autoComplete="cc-exp" placeholder="ММ/РР" value={card.exp} error={!!errors.exp}
              onChange={(x) => { const d = x.replace(/\D/g, '').slice(0, 4); setCard({ ...card, exp: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} />
          </Field>
          <Field label="CVV" id="cv" error={errors.cvv}>
            <TextInput id="cv" inputMode="numeric" autoComplete="cc-csc" placeholder="•••" type="password" value={card.cvv} error={!!errors.cvv} onChange={(x) => setCard({ ...card, cvv: x.replace(/\D/g, '').slice(0, 3) })} />
          </Field>
        </div>
        <button className="n-btn n-btn--primary n-btn--block" style={{ marginTop: 6 }} onClick={() => charge('card')}>Сплатити {money(p.amount)}</button>
        <p className="n-meta center">Тестовий режим: картка 4000 0000 0000 0002 — відмова банку.</p>
      </section>
    </main>
  );
}
