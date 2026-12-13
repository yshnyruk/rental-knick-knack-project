import { ClientLink } from './ClientLink';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, qs } from '../api/client';
import { useShop, type Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Calendar } from '../components/Calendar';
import { Check, Loading, Radio, TopBar, useToast } from '../components/ui';
import { ContactFields, validateContact, type Errors } from '../customer/CheckoutPage';
import { dayMonth, money } from '../lib/format';

/** O-06: a booking received by phone or messenger (UC-09). Same availability rules as the website. */
export function NewBookingPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const shop = useShop();
  const [step, setStep] = useState(1);
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [contact, setContact] = useState({ name: '', phone: '', email: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [markPaid, setMarkPaid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; status: string; link: string } | null>(null);

  const m = month ?? shop.data?.today.slice(0, 7) ?? '';
  const avail = useQuery({
    queryKey: ['admin', 'availability', m],
    queryFn: () => api.get<{ total: number; taken: Record<string, number> }>(`/admin/availability${qs({ month: m })}`),
    enabled: !!m,
  });
  const free = useQuery({ queryKey: ['admin', 'free', date], queryFn: () => api.get<Costume[]>(`/admin/free-costumes${qs({ date })}`), enabled: !!date });

  if (!shop.data) return <Loading />;
  const s = shop.data;
  const names = free.data?.filter((c) => picked.includes(c.id)).map((c) => c.name) ?? [];
  const fee = picked.length * s.bookingFee;
  // BR-31: a booking entered without an email gets no message (the server counts a blank one as none), so the MT-01 confirmation is promised only with one.
  const hasEmail = !!contact.email.trim();

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ id: string; status: string; link: string }>('/admin/bookings', { date, costumeIds: picked, customer: { ...contact, email: contact.email || null }, markPaid });
      setCreated(r);
      qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      if (e instanceof ApiError) {
        toast(e.message, true);
        if (e.code === 'costume_taken') { setStep(2); free.refetch(); }
      }
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <main className="app">
        <TopBar back="/admin" title="Нове бронювання" />
        <section className="pad center stack" style={{ marginTop: 40, alignItems: 'center' }}>
          <span style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--green-tint)', color: 'var(--green)', display: 'grid', placeItems: 'center' }}><Icon name="check" /></span>
          <h1 className="h1">Бронювання створено</h1>
          <p className="body">{contact.name} · {date && dayMonth(date)}</p>
          <p className="n-meta">{names.join(', ')}</p>
          <div className="n-row-h" style={{ justifyContent: 'center' }}>
            {created.status === 'BOOKED' ? <span className="n-pill n-pill--success">Позначено як оплачене</span> : <span className="n-pill n-pill--warning">Очікує оплати · 20 хв</span>}
            <span className="n-pill n-pill--neutral">{hasEmail ? 'Підтвердження надіслано на email' : 'Без email — надішліть клієнтові посилання'}</span>
          </div>
        </section>
        <ClientLink kind="bookings" id={created.id} link={created.link} />
        <section className="pad sec stack">
          <Link className="n-btn n-btn--primary n-btn--owner n-btn--block" to={`/admin/bookings/${created.id}`}>Відкрити бронювання</Link>
          <Link className="n-btn n-btn--secondary n-btn--block" to="/admin">На головну</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="app app--bar">
      <TopBar back={step === 1 ? '/admin' : true} title="Нове бронювання" />
      <div className="steps" role="progressbar" aria-label={`Крок ${step} з 4`} aria-valuemin={1} aria-valuemax={4} aria-valuenow={step}>
        {[1, 2, 3, 4].map((n) => <i key={n} className={n <= step ? 'on' : undefined} />)}
      </div>
      <section className="pad" style={{ marginTop: 18 }}><span className="n-label n-label--lower">Крок {step} з 4{date && step > 1 ? ` · ${dayMonth(date)}` : ''}</span></section>

      {step === 1 && (
        <section className="pad sec">
          <h1 className="h2" style={{ marginBottom: 4 }}>День</h1>
          <p className="n-meta" style={{ marginBottom: 12 }}>Від сьогодні до {dayMonth(s.maxBookingDate)}</p>
          <Calendar
            from={s.today}
            to={s.maxBookingDate}
            today={s.today}
            selected={date}
            markFree
            onMonthChange={setMonth}
            taken={(d) => d.startsWith(m) && avail.data ? (avail.data.taken[d] ?? 0) >= avail.data.total : false}
            onSelect={(d) => { setDate(d); setPicked([]); if (d.slice(0, 7) !== m) setMonth(d.slice(0, 7)); }}
            legend={<><span><i className="n-dot" /> є вільні костюми</span><span>закреслено — усі зайняті</span></>}
          />
        </section>
      )}

      {step === 2 && (
        <section className="pad sec">
          <h1 className="h2" style={{ marginBottom: 12 }}>Вільні костюми</h1>
          {free.isLoading ? <Loading /> : free.data?.length === 0 ? <p className="body">На цей день вільних костюмів немає.</p> : (
            <div className="n-list">
              {free.data?.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button key={c.id} className="n-listrow" style={{ textAlign: 'left', cursor: 'pointer', border: on ? '1.5px solid var(--burgundy)' : undefined }} onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])} aria-pressed={on}>
                    <Check on={on} />
                    <div className="n-listrow__main"><p className="n-listrow__title">{c.name}</p><span className="n-meta">{c.ageMin}–{c.ageMax} · {c.heightMin}–{c.heightMax} см</span></div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="pad sec">
          <h1 className="h2" style={{ marginBottom: 12 }}>Клієнт</h1>
          <ContactFields value={contact} onChange={setContact} errors={errors} emailOptional />
        </section>
      )}

      {step === 4 && (
        <section className="pad sec stack">
          <h1 className="h2">Плата за бронювання</h1>
          <div className="card">
            <p className="n-meta" style={{ margin: '0 0 6px' }}>{contact.name} · {date && dayMonth(date)} · {names.join(', ')}</p>
            <div className="kv kv--total"><span>{picked.length} × {money(s.bookingFee)}</span><b>{money(fee)}</b></div>
          </div>
          <Radio on={markPaid} onClick={() => setMarkPaid(true)} title="Позначити як оплачене">Клієнт уже заплатив вам напряму</Radio>
          <Radio on={!markPaid} onClick={() => setMarkPaid(false)} title="Надіслати посилання на оплату">Костюми тримаємо 20 хвилин. Без оплати бронювання скасується.</Radio>
          <p className="n-meta">{hasEmail ? 'Клієнт отримає підтвердження на email із посиланням на бронювання.' : 'Email не вказано — підтвердження не надсилаємо. Після створення надішліть клієнтові посилання на бронювання.'}</p>
        </section>
      )}

      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          {step === 1 && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={!date} onClick={() => setStep(2)}>Далі{date ? ` · ${dayMonth(date)}` : ''}</button>}
          {step === 2 && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={!picked.length} onClick={() => setStep(3)}>Далі · {picked.length} {picked.length === 1 ? 'костюм' : picked.length < 5 ? 'костюми' : 'костюмів'}</button>}
          {step === 3 && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" onClick={() => { const e = validateContact(contact, false); setErrors(e); if (!Object.keys(e).length) setStep(4); }}>Далі</button>}
          {step === 4 && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={submit}>{markPaid || !hasEmail ? 'Створити' : 'Створити й надіслати'}</button>}
        </div>
      </div>
    </main>
  );
}
