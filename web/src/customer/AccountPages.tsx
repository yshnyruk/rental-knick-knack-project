import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, qs } from '../api/client';
import { useMe, type Costume, type Item } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Field, Loading, Photo, TextInput, TopBar, useAction, useToast } from '../components/ui';
import { dateTime, dayMonth, money, kyivIso } from '../lib/format';
import { deviceLinks, isClosed, isOrderDone, type DeviceLink } from '../lib/deviceLinks';
import { basket, contact } from '../lib/store';
import { BOOKING_STATUS, useBooking } from './BookingPages';
import { ORDER_STATUS, useOrder } from './OrderPages';
import { ContactSheet } from './ContactSheet';
import type { Activity } from '../../../shared/wire.js';

/** C-18 search over costumes and knick-knacks (FR-04). */
export function SearchPage() {
  const [sp, setSp] = useSearchParams();
  const [text, setText] = useState(sp.get('q') ?? '');
  const b = basket.use();
  const [debounced, setDebounced] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(text.trim());
      setSp(text.trim() ? { q: text.trim() } : {}, { replace: true });
    }, 250);
    return () => clearTimeout(t);
  }, [text]);
  const q = useQuery({
    queryKey: ['search', debounced, b.date],
    queryFn: () => api.get<{ costumes: Costume[]; items: Item[] }>(`/search${qs({ q: debounced, date: b.date })}`),
    enabled: debounced.length > 0,
  });
  return (
    <main className="app">
      <header className="n-topbar n-glass sticky" style={{ gap: 8 }}>
        <Link to="/" className="n-btn n-btn--ghost n-btn--icon" aria-label="Назад"><Icon name="back" /></Link>
        <div className="n-input n-search" style={{ flex: 1, height: 44 }}>
          <Icon name="search" style={{ color: 'var(--rose)' }} />
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Костюм або виріб" aria-label="Пошук" enterKeyHint="search" />
          {text && <button className="n-btn n-btn--ghost n-btn--icon" style={{ width: 28, height: 28 }} aria-label="Очистити" onClick={() => setText('')}><Icon name="close" sm /></button>}
        </div>
      </header>
      {!debounced ? (
        <div className="pad mt-6"><Empty icon="search" title="Що шукаємо?" body="Назва костюма, виробу або річ із комплекту — наприклад, «крила»." /></div>
      ) : q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : q.data!.costumes.length + q.data!.items.length === 0 ? (
        <div className="pad mt-6"><Empty icon="search" title={`За запитом «${debounced}» нічого`} body="Перевірте написання або спробуйте інше слово." /></div>
      ) : (
        <>
          {q.data!.costumes.length > 0 && (
            <section className="pad sec">
              <p className="n-label" style={{ margin: '0 0 10px' }}>Костюми · {q.data!.costumes.length}</p>
              <div className="n-list">
                {q.data!.costumes.map((c) => (
                  <Link key={c.id} to={`/costumes/${c.id}${b.date ? `?date=${b.date}` : ''}`} className="n-listrow">
                    <Photo src={c.photos[0]?.url} className="n-listrow__thumb" />
                    <div className="n-listrow__main"><p className="n-listrow__title">{c.name}</p><span className="n-meta">{c.pieces.join(', ')}</span></div>
                    {c.free === true && <span className="n-pill n-pill--success">Вільний</span>}
                    {c.free === false && <span className="n-pill n-pill--muted">Зайнятий</span>}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {q.data!.items.length > 0 && (
            <section className="pad sec">
              <p className="n-label n-label--craft" style={{ margin: '0 0 10px' }}>Вироби · {q.data!.items.length}</p>
              <div className="n-list">
                {q.data!.items.map((i) => (
                  <Link key={i.id} to={`/items/${i.id}`} className="n-listrow">
                    <Photo src={i.photos[0]?.url} className="n-listrow__thumb" alt2 />
                    <div className="n-listrow__main"><p className="n-listrow__title">{i.name}</p><span className="n-meta">{i.stock > 0 ? 'В наявності' : 'Розпродано'}</span></div>
                    <span className="n-price" style={{ fontSize: 17 }}>{money(i.price)}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

/** One link kept on this device, with its live status; it removes itself once the link stops opening or the record is closed. */
function DeviceLinkRow({ link }: { link: DeviceLink }) {
  const booking = useBooking(link.token, { enabled: link.kind === 'b', fresh: true });
  const order = useOrder(link.token, { enabled: link.kind === 'o', fresh: true });
  const q = link.kind === 'b' ? booking : order;
  const gone = q.error instanceof ApiError && q.error.status === 404;
  const closed = link.kind === 'b' ? !!booking.data && isClosed('b', booking.data.status) : !!order.data && isOrderDone(order.data);
  useEffect(() => {
    if (gone || closed) deviceLinks.forget(link.token);
  }, [gone, closed, link.token]);
  if (!q.data || closed) return null;
  const forget = <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => deviceLinks.forget(link.token)}>Забути</button>;
  if (link.kind === 'b' && booking.data) {
    const b = booking.data;
    const [t, tone] = BOOKING_STATUS[b.status];
    return (
      <div className="n-listrow" style={{ flexWrap: 'wrap' }}>
        <Link to={`/b/${link.token}`} className="n-listrow__main" style={{ textDecoration: 'none', color: 'inherit' }}>
          <p className="n-listrow__title">{dayMonth(b.date)}</p><span className="n-meta">{b.lines.filter((l) => l.status === 'BOOKED').map((l) => l.costume.name).join(', ')}</span>
        </Link>
        <span className={`n-pill n-pill--${tone}`}>{t}</span>
        {forget}
      </div>
    );
  }
  if (link.kind === 'o' && order.data) {
    const o = order.data;
    const [t, tone] = ORDER_STATUS[o.status];
    return (
      <div className="n-listrow" style={{ flexWrap: 'wrap' }}>
        <Link to={`/o/${link.token}`} className="n-listrow__main" style={{ textDecoration: 'none', color: 'inherit' }}>
          <p className="n-listrow__title">№{o.number} · {money(o.total)}</p><span className="n-meta">{o.lines.map((l) => l.name).join(', ')}</span>
        </Link>
        <span className={`n-pill n-pill--${tone}`}>{t}</span>
        {forget}
      </div>
    );
  }
  return null;
}

/** «На цьому пристрої»: guest links remembered after paying here (decisions.md, «Every payer leaves with their link»). */
function DeviceLinks() {
  const links = deviceLinks.use();
  if (links.length === 0) return null;
  return (
    <section className="pad sec" data-testid="device-links">
      <p className="n-label" style={{ margin: '0 0 10px' }}>На цьому пристрої</p>
      <div className="n-list">{links.map((l) => <DeviceLinkRow key={l.token} link={l} />)}</div>
    </section>
  );
}

/** C-19 "Мої": account holders see everything; guests see the links kept on this device and are told to use the link they were given or to write to us (FR-26). */
export function MinePage() {
  const me = useMe();
  const [tab, setTab] = useState<'b' | 'o'>('b');
  const [contactOpen, setContactOpen] = useState(false);
  const act = useQuery({ queryKey: ['activity'], queryFn: () => api.get<Activity>('/me/activity'), enabled: me.data?.role === 'CUSTOMER' });
  if (me.isLoading) return <Loading />;
  if (me.data?.role !== 'CUSTOMER') {
    return (
      <main className="app">
        <TopBar wordmark />
        <section className="pad" style={{ marginTop: 20 }}>
          <span className="n-label">Гість</span>
          <h1 className="h-hero" style={{ marginTop: 8 }}>Мої</h1>
        </section>
        <DeviceLinks />
        <section className="pad sec">
          <Empty icon="chat" title="Ваші бронювання — за посиланням" body="Ви оформлювали як гість. Відкрийте посилання на бронювання чи замовлення, яке у вас є, або увійдіть з email, щоб переглянути чи змінити їх. Не знайшли посилання — напишіть нам." action={<div className="row" style={{ justifyContent: 'center' }}>
            <Link className="n-btn n-btn--primary n-btn--sm" to="/profile?next=/mine">Увійти</Link>
            <button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setContactOpen(true)}>Напишіть нам</button>
          </div>} />
        </section>
        <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
      </main>
    );
  }
  const today = kyivIso(new Date()); // booking days are Kyiv days
  const current = act.data?.bookings.filter((b) => ['BOOKED', 'PICKED_UP'].includes(b.status) && b.date >= today) ?? [];
  const past = act.data?.bookings.filter((b) => !current.includes(b)) ?? [];
  const currentOrders = act.data?.orders.filter((o) => ['PLACED', 'SENT'].includes(o.status)) ?? [];
  const pastOrders = act.data?.orders.filter((o) => !currentOrders.includes(o)) ?? [];

  const bRow = (b: Activity['bookings'][number]) => {
    const [t, tone] = BOOKING_STATUS[b.status];
    return (
      <Link key={b.token} to={`/b/${b.token}`} className="n-listrow">
        <div className="n-listrow__main"><p className="n-listrow__title">{dayMonth(b.date)}</p><span className="n-meta">{b.costumes.join(', ')}</span></div>
        <span className={`n-pill n-pill--${tone}`}>{t}</span>
      </Link>
    );
  };
  const oRow = (o: Activity['orders'][number]) => {
    const [t, tone] = ORDER_STATUS[o.status];
    return (
      <Link key={o.token} to={`/o/${o.token}`} className="n-listrow">
        <div className="n-listrow__main"><p className="n-listrow__title">№{o.number} · {money(o.total)}</p><span className="n-meta">{o.items.join(', ')} · {dateTime(o.createdAt)}</span></div>
        <span className={`n-pill n-pill--${tone}`}>{t}</span>
      </Link>
    );
  };
  return (
    <main className="app">
      <TopBar wordmark />
      <section className="pad" style={{ marginTop: 20 }}>
        <span className="n-label">Акаунт · {me.data.customer?.name || me.data.customer?.phone}</span>
        <h1 className="h-hero" style={{ marginTop: 8 }}>Мої</h1>
      </section>
      <section className="pad sec">
        <div className="seg" role="tablist">
          <button className={tab === 'b' ? 'is-on' : ''} onClick={() => setTab('b')} role="tab" aria-selected={tab === 'b'}>Бронювання</button>
          <button className={tab === 'o' ? 'is-on' : ''} onClick={() => setTab('o')} role="tab" aria-selected={tab === 'o'}>Замовлення</button>
        </div>
      </section>
      {act.isLoading ? <Loading /> : act.error ? <ErrorState error={act.error} retry={() => act.refetch()} /> : tab === 'b' ? (
        current.length + past.length === 0 ? <div className="pad sec"><Empty icon="list" title="Тут поки порожньо" body="Ваші бронювання з'являться тут." action={<Link className="n-btn n-btn--primary n-btn--sm" to="/">До костюмів</Link>} /></div> : (
          <>
            {current.length > 0 && <section className="pad sec"><p className="n-label" style={{ margin: '0 0 10px' }}>Поточні</p><div className="n-list">{current.map(bRow)}</div></section>}
            {past.length > 0 && <section className="pad sec"><p className="n-label" style={{ margin: '0 0 10px' }}>Минулі</p><div className="n-list">{past.map(bRow)}</div></section>}
          </>
        )
      ) : currentOrders.length + pastOrders.length === 0 ? <div className="pad sec"><Empty icon="list" title="Тут поки порожньо" body="Ваші замовлення з'являться тут." action={<Link className="n-btn n-btn--primary n-btn--sm" to="/items">До виробів</Link>} /></div> : (
        <>
          {currentOrders.length > 0 && <section className="pad sec"><p className="n-label" style={{ margin: '0 0 10px' }}>Поточні</p><div className="n-list">{currentOrders.map(oRow)}</div></section>}
          {pastOrders.length > 0 && <section className="pad sec"><p className="n-label" style={{ margin: '0 0 10px' }}>Минулі</p><div className="n-list">{pastOrders.map(oRow)}</div></section>}
        </>
      )}
    </main>
  );
}

/** Email + one-time code sign-in, shared by C-20 and O-01. */
export function SignInForm({ as, onDone }: { as: 'customer' | 'owner'; onDone: (role: 'OWNER' | 'CUSTOMER') => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sent]);

  // `resend` keeps the user on the code step: errors show under the code field, and a 429 restarts the countdown.
  const send = async (resend = false) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ resendInMs: number; devCode?: string }>('/auth/code', { email, as });
      setSent(true);
      setCode('');
      setDevCode(r.devCode ?? null);
      setResendAt(Date.now() + r.resendInMs);
      if (resend) toast('Надіслали новий код');
    } catch (e) {
      if (!(e instanceof ApiError)) return;
      const retryInMs = Number(e.details?.retryInMs) || 0;
      if (retryInMs > 0) setResendAt(Date.now() + retryInMs);
      // A code went out moments ago (e.g. the page was reloaded): go straight to entering it.
      if (!resend && e.code === 'too_soon') {
        setSent(true);
        return;
      }
      setError({ field: resend ? 'code' : e.field ?? 'email', message: e.message });
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ role: 'OWNER' | 'CUSTOMER' }>('/auth/verify', { email, code, as });
      await qc.invalidateQueries({ queryKey: ['me'] });
      toast('Ви увійшли');
      onDone(r.role);
    } catch (e) {
      if (e instanceof ApiError) setError({ field: 'code', message: e.message });
    } finally {
      setBusy(false);
    }
  };
  const left = Math.max(0, Math.ceil((resendAt - now) / 1000));
  return (
    <div className="stack">
      <Field label="Email" id="si-email" error={error?.field === 'email' ? error.message : null}>
        <TextInput id="si-email" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" value={email} onChange={setEmail} error={error?.field === 'email'} disabled={sent} />
      </Field>
      {sent && (
        <Field label="Код із листа" id="si-code" error={error?.field === 'code' ? error.message : null}
          hint={<>Надіслали на {email}. Немає листа — перевірте «Спам».</>}>
          <TextInput id="si-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(x) => setCode(x.replace(/\D/g, ''))} error={error?.field === 'code'} autoFocus />
        </Field>
      )}
      {sent && (
        // Outside the field hint, which is hidden while the code field shows an error ("Код застарів…").
        <div className="resend" aria-live="polite">
          <span className="n-field__hint">Не прийшов код?</span>
          {left > 0
            ? <span className="n-meta">Надіслати ще раз через {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
            : <button type="button" className="resend__btn" disabled={busy} onClick={() => send(true)}>Надіслати ще раз</button>}
        </div>
      )}
      {devCode && <div className="note note--warn"><Icon name="info" sm /><span>Тестовий режим: код {devCode}. Повідомлення також видно на сторінці /dev.</span></div>}
      {!sent ? (
        <button className="n-btn n-btn--primary n-btn--block" disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={() => send()}>Отримати код</button>
      ) : (
        <>
          <button className="n-btn n-btn--primary n-btn--block" disabled={busy || code.length !== 6} onClick={verify}>Увійти</button>
          <button className="n-btn n-btn--ghost" onClick={() => { setSent(false); setCode(''); setDevCode(null); setError(null); }}>Змінити email</button>
        </>
      )}
    </div>
  );
}

/** C-20 sign-in and profile. */
export function ProfilePage() {
  const me = useMe();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const [contactOpen, setContactOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '' });
  useEffect(() => {
    if (me.data?.customer) setForm({ name: me.data.customer.name, phone: me.data.customer.phone });
  }, [me.data]);
  if (me.isLoading) return <Loading />;
  // The owner signed in on the main site goes to the admin.
  if (me.data?.role === 'OWNER') return <Navigate to="/admin" replace />;

  if (me.data?.role !== 'CUSTOMER') {
    return (
      <main className="app">
        <TopBar wordmark />
        <section className="pad" style={{ marginTop: 20 }}>
          <span className="n-label">Вхід</span>
          <h1 className="h-hero" style={{ marginTop: 8 }}>Увійти</h1>
          <p className="h-hero-i" style={{ fontSize: 22, lineHeight: '28px' }}>за email</p>
        </section>
        <section className="pad sec"><SignInForm as="customer" onDone={(role) => nav(role === 'OWNER' ? '/admin' : sp.get('next') ?? '/mine')} /></section>
        <section className="pad sec stack">
          <p className="n-meta center">Бронювати й замовляти можна і без акаунта — як гість.</p>
          <button className="n-btn n-btn--ghost" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
        </section>
        <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
      </main>
    );
  }
  return (
    <main className="app">
      <TopBar wordmark />
      <section className="pad" style={{ marginTop: 20 }}>
        <span className="n-label">Акаунт</span>
        <h1 className="h-hero" style={{ marginTop: 8 }}>Профіль</h1>
      </section>
      <section className="pad sec stack">
        <Field label="Ім'я" id="p-name"><TextInput id="p-name" value={form.name} onChange={(name) => setForm({ ...form, name })} autoComplete="name" /></Field>
        <Field label="Телефон" id="p-phone"><TextInput id="p-phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(phone) => setForm({ ...form, phone })} placeholder="+380 XX XXX XX XX" /></Field>
        <Field label="Email" id="p-email" hint="Пошту для входу змінити не можна"><TextInput id="p-email" value={me.data.customer!.email ?? ''} onChange={() => {}} disabled /></Field>
        <button className="n-btn n-btn--primary n-btn--block" disabled={busy} onClick={async () => {
          if (await run(() => api.put('/me', { name: form.name, phone: form.phone }), 'Збережено')) qc.invalidateQueries({ queryKey: ['me'] });
        }}>Зберегти</button>
      </section>
      <section className="pad sec stack">
        <button className="n-btn n-btn--ghost" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
        <button className="n-btn n-btn--destructive" onClick={async () => { await api.post('/auth/logout');
          // the device may be shared: forget the details kept to prefill checkout, and what was loaded
          contact.set({ name: '', phone: '', email: '' });
          deviceLinks.clear();
          qc.clear();
          nav('/'); }}>Вийти</button>
      </section>
      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
    </main>
  );
}
