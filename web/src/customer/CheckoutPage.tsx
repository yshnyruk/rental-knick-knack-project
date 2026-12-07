import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useMe, useShop } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Field, Loading, TextInput, TopBar, useToast } from '../components/ui';
import { addDays, dayMonth, money } from '../lib/format';
import { basket, contact } from '../lib/store';
import { useBasketCostumes } from './BasketPage';

export type Errors = Partial<Record<'name' | 'phone' | 'email' | string, string>>;

/** The website needs an email (the shop messages by email only); the owner's own booking form doesn't. */
export function validateContact(c: { name: string; phone: string; email: string }, emailRequired = true): Errors {
  const e: Errors = {};
  if (!c.name.trim()) e.name = 'Введіть ім\'я';
  const digits = c.phone.replace(/\D/g, '');
  if (!/^(380\d{9}|0\d{9})$/.test(digits)) e.phone = 'Введіть номер у форматі +380 XX XXX XX XX';
  if (!c.email.trim()) {
    if (emailRequired) e.email = 'Введіть email — на нього надішлемо посилання';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email.trim())) e.email = 'Перевірте email — схоже, бракує частини адреси';
  return e;
}

/** Contacts block shared by both checkouts (C-05, C-14). */
export function ContactFields({ value, onChange, errors, emailLocked, emailOptional }: { value: { name: string; phone: string; email: string }; onChange: (v: { name: string; phone: string; email: string }) => void; errors: Errors; emailLocked?: boolean; emailOptional?: boolean }) {
  const emailHint = emailLocked ? 'Пошта вашого акаунта' : emailOptional ? 'Без email клієнт не отримає повідомлень' : 'Сюди надішлемо посилання й підтвердження';
  return (
    <div className="stack">
      <Field label="Ім'я" id="c-name" error={errors.name}>
        <TextInput id="c-name" value={value.name} onChange={(name) => onChange({ ...value, name })} error={!!errors.name} autoComplete="name" placeholder="Як до вас звертатися" />
      </Field>
      <Field label="Телефон" id="c-phone" error={errors.phone}>
        <TextInput id="c-phone" value={value.phone} onChange={(phone) => onChange({ ...value, phone })} error={!!errors.phone} type="tel" inputMode="tel" autoComplete="tel" placeholder="+380 XX XXX XX XX" />
      </Field>
      <Field label="Email" optional={emailOptional} id="c-email" error={errors.email} hint={emailHint}>
        <TextInput id="c-email" value={value.email} onChange={(email) => onChange({ ...value, email })} error={!!errors.email} type="email" autoComplete="email" placeholder="name@example.com" disabled={emailLocked} />
      </Field>
    </div>
  );
}

export function useContactForm() {
  const me = useMe();
  const stored = contact.use();
  const [v, setV] = useState(stored);
  useEffect(() => {
    const c = me.data?.customer;
    // Signed in: the email is the account's sign-in address; the phone is theirs once they've booked.
    if (c) setV((x) => ({ name: x.name || c.name, phone: c.phone || x.phone, email: c.email ?? '' }));
  }, [me.data]);
  return { v, setV, signedIn: me.data?.role === 'CUSTOMER' };
}

/** C-05 booking checkout. */
export function CheckoutPage() {
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const shop = useShop();
  const { b, costumes, loading } = useBasketCostumes();
  const { v, setV, signedIn } = useContactForm();
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  // Set once the booking is made. Emptying the basket then re-renders this page before the next one opens,
  // and the empty-basket redirect below would take over. A ref, because that render skips pending state updates.
  const placed = useRef(false);

  if (placed.current || loading || !shop.data) return <Loading />;
  const s = shop.data;
  const ok = costumes.filter((c) => c.data && c.data.free !== false);
  if (!b.date || ok.length === 0) {
    nav('/basket', { replace: true });
    return null;
  }
  const n = ok.length;

  const submit = async () => {
    const e = validateContact(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    contact.set(v);
    try {
      const r = await api.post<{ token: string; paymentId: string }>('/bookings', {
        date: b.date,
        costumeIds: ok.map((c) => c.id),
        customer: { name: v.name, phone: v.phone, email: v.email || null },
      });
      placed.current = true;
      basket.set({ date: b.date, costumeIds: [] });
      nav(`/pay/${r.paymentId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) setErrors({ [err.field]: err.message });
        toast(err.message, true);
        qc.invalidateQueries({ queryKey: ['costume'] });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app app--bar">
      <TopBar back="/basket" title="Оформлення" />
      <section className="pad" style={{ marginTop: 8 }}>
        <span className="n-label">Бронювання на {dayMonth(b.date)}</span>
        <h1 className="h2" style={{ marginTop: 6 }}>Ваші контакти</h1>
        <p className="n-meta" style={{ marginTop: 4 }}>{ok.map((c) => c.data!.name).join(', ')}</p>
      </section>

      {!signedIn && (
        <section className="pad sec">
          <div className="seg" role="tablist">
            <button onClick={() => nav('/profile?next=/checkout')}>Увійти</button>
            <button className="is-on" aria-selected="true">Продовжити як гість</button>
          </div>
          <p className="n-meta mt-2">Посилання на бронювання надішлемо на ваш email</p>
        </section>
      )}

      <section className="pad sec">
        <ContactFields value={v} onChange={setV} errors={errors} emailLocked={signedIn} />
      </section>

      <section className="pad sec">
        <div className="card stack" style={{ gap: 12 }}>
          <div className="info"><Icon name="clock" /><span>Забрати {dayMonth(b.date)} після {s.pickupTime}<br />Повернути {dayMonth(addDays(b.date, 1))} до {s.returnTime}</span></div>
          <div className="info"><Icon name="pin" /><span>{s.pickupAddress}</span></div>
          <div className="info"><Icon name="card" /><span>При отриманні: решта {money(n * (s.costumePrice - s.bookingFee))} і застава {money(n * s.deposit)}</span></div>
          <div className="info"><Icon name="undo" /><span>Скасування до 00:00 дня оренди — плату повернемо</span></div>
        </div>
      </section>

      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <div className="n-actionbar__sum"><span className="n-meta">{n} × {money(s.bookingFee)}</span><span className="n-price">{money(n * s.bookingFee)}</span></div>
          <button className="n-btn n-btn--primary" disabled={busy} onClick={submit}>{busy ? <span className="n-spinner" /> : `Сплатити ${money(n * s.bookingFee)}`}</button>
        </div>
      </div>
    </main>
  );
}
