import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Countdown, ErrorState, Loading, Photo, Sheet, TextInput, TopBar, useAction } from '../components/ui';
import { addDays, ages, dayMonth, dayMonthWeekday, heights, money } from '../lib/format';
import { ContactSheet } from './ContactSheet';

export interface BookingView {
  token: string;
  number: number;
  date: string;
  status: 'AWAITING_PAYMENT' | 'BOOKED' | 'PICKED_UP' | 'FINISHED' | 'CANCELED' | 'NO_SHOW';
  source: 'WEBSITE' | 'OWNER';
  customer: { name: string; phone: string; email: string | null };
  price: number;
  bookingFee: number;
  deposit: number;
  pickupTime: string;
  returnTime: string;
  pickupAddress: string;
  plannedPickupSlot: string | null;
  plannedReturnSlot: string | null;
  feePaidBy: 'ONLINE' | 'OWNER_MARKED' | null;
  holdExpiresAt: string | null;
  pendingPaymentId: string | null;
  canChange: boolean;
  feeRefundable: boolean;
  activeCount: number;
  lines: {
    id: string;
    status: 'BOOKED' | 'CANCELED';
    costume: { id: string; name: string; ageMin: number; ageMax: number; heightMin: number; heightMax: number; status: string; cover: string | null };
  }[];
}

export const BOOKING_STATUS: Record<BookingView['status'], [string, string]> = {
  AWAITING_PAYMENT: ['Очікує оплати', 'warning'],
  BOOKED: ['Заброньовано', 'brand'],
  PICKED_UP: ['Видано', 'success'],
  FINISHED: ['Завершено', 'neutral'],
  CANCELED: ['Скасовано', 'muted'],
  NO_SHOW: ['Неявка', 'danger'],
};

export const useBooking = (token?: string) =>
  useQuery({ queryKey: ['booking', token], queryFn: () => api.get<BookingView>(`/bookings/${token}`) });

// ---------- C-06·1 planned times ----------

function hourSlots(fromHH: number, toHH: number) {
  const out: string[] = [];
  for (let h = fromHH; h < toHH; h++) out.push(`${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00`);
  return out;
}

export function TimePage() {
  const { token } = useParams();
  const nav = useNavigate();
  const q = useBooking(token);
  const { run, busy } = useAction();
  const [pickup, setPickup] = useState<string | null>(null);
  const [ret, setRet] = useState<string | null>(null);
  const [customPickup, setCustomPickup] = useState('');
  const [customReturn, setCustomReturn] = useState('');
  const [init, setInit] = useState(false);

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const b = q.data!;
  if (!init) {
    setInit(true);
    setPickup(b.plannedPickupSlot);
    setRet(b.plannedReturnSlot);
  }
  const ph = Number(b.pickupTime.slice(0, 2));
  const rh = Number(b.returnTime.slice(0, 2));
  const pickupSlots = hourSlots(ph, Math.max(ph + 1, 20));
  const returnSlots = hourSlots(Math.min(8, rh - 1), rh);
  const isCustom = (v: string | null, slots: string[]) => v !== null && !slots.includes(v);
  const late = (t: string, limitHH: number, after: boolean) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return false;
    const mins = Number(m[1]) * 60 + Number(m[2]);
    return after ? mins < limitHH * 60 : mins > limitHH * 60;
  };

  const save = async () => {
    const p = isCustom(pickup, pickupSlots) ? (customPickup ? `≈ ${customPickup}` : null) : pickup;
    const r = isCustom(ret, returnSlots) ? (customReturn ? `≈ ${customReturn}` : null) : ret;
    const ok = await run(() => api.post(`/bookings/${token}/times`, { pickup: p, return: r }));
    if (ok) nav(`/b/${token}/confirmed`, { replace: true });
  };

  // a render function, not a nested component: keeps input focus across renders
  const slotGroup = ({ label, slots, value, set, custom, setCustom, limitHH, after }: { label: string; slots: string[]; value: string | null; set: (v: string | null) => void; custom: string; setCustom: (v: string) => void; limitHH: number; after: boolean }) => (
    <section className="pad sec">
      <p className="n-label" style={{ margin: '0 0 10px' }}>{label}</p>
      <div className="n-row-h">
        {slots.map((s) => (
          <button key={s} className={`n-chip n-glass ${value === s ? 'n-chip--selected' : ''}`} onClick={() => set(value === s ? null : s)}>{s}</button>
        ))}
        <button className={`n-chip n-glass ${isCustom(value, slots) ? 'n-chip--selected' : ''}`} onClick={() => set(isCustom(value, slots) ? null : 'custom')}>Інший час</button>
      </div>
      {isCustom(value, slots) && (
        <div className="stack mt-3" style={{ gap: 8 }}>
          <TextInput value={custom || (value && value !== 'custom' ? value.replace('≈ ', '') : '')} onChange={setCustom} type="time" aria-label="Ваш час" />
          {custom && late(custom, limitHH, after) && (
            <div className="note note--warn"><Icon name="info" sm /><span>Це {after ? 'раніше' : 'пізніше'} за звичайний час. Ми зв'яжемося з вами, щоб підтвердити або запропонувати інший.</span></div>
          )}
        </div>
      )}
    </section>
  );

  return (
    <main className="app app--bar">
      <TopBar title="Час отримання і повернення" />
      <div className="pad"><div className="note note--ok"><Icon name="check" sm /><span>Оплату прийнято — костюми заброньовано на {dayMonth(b.date)}</span></div></div>
      <section className="pad sec">
        <span className="n-label">Останній крок</span>
        <h1 className="h2" style={{ marginTop: 6 }}>Коли плануєте прийти?</h1>
        <p className="n-meta mt-2">Приблизний час допоможе нам підготувати костюми до вашого приходу.</p>
      </section>
      {slotGroup({ label: `Отримання · ${dayMonth(b.date)} · після ${b.pickupTime}`, slots: pickupSlots, value: pickup, set: setPickup, custom: customPickup, setCustom: setCustomPickup, limitHH: ph, after: true })}
      {slotGroup({ label: `Повернення · ${dayMonth(addDays(b.date, 1))} · до ${b.returnTime}`, slots: returnSlots, value: ret, set: setRet, custom: customReturn, setCustom: setCustomReturn, limitHH: rh, after: false })}
      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <button className="n-btn n-btn--ghost" onClick={() => nav(`/b/${token}/confirmed`, { replace: true })}>Вказати пізніше</button>
          <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy} onClick={save}>Готово</button>
        </div>
      </div>
    </main>
  );
}

// ---------- C-07 confirmed ----------

export function BookingConfirmedPage() {
  const { token } = useParams();
  const q = useBooking(token);
  const [contactOpen, setContactOpen] = useState(false);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const b = q.data!;
  const lines = b.lines.filter((l) => l.status === 'BOOKED');
  const n = lines.length;
  return (
    <main className="app">
      <section className="pad center stack" style={{ marginTop: 48, alignItems: 'center' }}>
        <span style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--green-tint)', color: 'var(--green)', display: 'grid', placeItems: 'center' }}><Icon name="check" /></span>
        <h1 className="h1">Бронювання підтверджено</h1>
        <p className="h-hero-i" style={{ fontSize: 22, lineHeight: '28px' }}>чекаємо вас {dayMonth(b.date)}</p>
      </section>
      <section className="pad sec n-list">
        {lines.map((l) => (
          <div key={l.id} className="n-listrow">
            <Photo src={l.costume.cover} className="n-listrow__thumb" />
            <div className="n-listrow__main"><p className="n-listrow__title">{l.costume.name}</p><span className="n-meta">{ages(l.costume.ageMin, l.costume.ageMax)}</span></div>
          </div>
        ))}
      </section>
      <section className="pad sec">
        <div className="card">
          <div className="kv"><span>{b.feePaidBy === 'OWNER_MARKED' ? 'Сплачено' : 'Сплачено онлайн'}</span><b>{money(n * b.bookingFee)}</b></div>
          <div className="kv"><span>При отриманні<br /><span className="n-meta">решта вартості {money(n * (b.price - b.bookingFee))} · застава {money(n * b.deposit)}, повертається</span></span><b>{money(n * (b.price - b.bookingFee + b.deposit))}</b></div>
        </div>
      </section>
      <section className="pad sec stack">
        <div className="info"><Icon name="clock" /><span>Забрати {dayMonth(b.date)} після {b.pickupTime}{b.plannedPickupSlot && <span className="n-meta"> · ви плануєте {b.plannedPickupSlot}</span>}<br />Повернути {dayMonth(addDays(b.date, 1))} до {b.returnTime}{b.plannedReturnSlot && <span className="n-meta"> · ви плануєте {b.plannedReturnSlot}</span>}</span></div>
        <div className="info"><Icon name="pin" /><span>{b.pickupAddress}<br /><span className="n-meta">Примірка — під час отримання</span></span></div>
        {b.customer.email && <div className="info"><Icon name="chat" /><span>Підтвердження надіслано на {b.customer.email}</span></div>}
      </section>
      <section className="pad sec stack">
        <Link className="n-btn n-btn--primary n-btn--block" to={`/b/${token}`}>Деталі бронювання</Link>
        <Link className="n-btn n-btn--secondary n-btn--block" to="/">До костюмів</Link>
        <button className="n-btn n-btn--ghost" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
      </section>
      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
    </main>
  );
}

// ---------- C-08 booking details, C-09 swap, C-10 cancel ----------

export function BookingPage() {
  const { token } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useBooking(token);
  const { run, busy } = useAction();
  const [swapLine, setSwapLine] = useState<string | null>(null);
  const [cancel, setCancel] = useState<string[] | 'ALL' | null>(null);
  const [contactOpen, setContactOpen] = useState(false);

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const b = q.data!;
  const lines = b.lines.filter((l) => l.status === 'BOOKED');
  const shownLines = b.status === 'CANCELED' || b.status === 'NO_SHOW' ? b.lines : lines;
  const n = lines.length;
  const [statusText, tone] = BOOKING_STATUS[b.status];
  const paid = b.status !== 'AWAITING_PAYMENT';
  const refresh = () => qc.invalidateQueries({ queryKey: ['booking', token] });

  const doCancel = async () => {
    const r = await run(() => api.post<{ refunded: number }>(`/bookings/${token}/cancel`, { lineIds: cancel }), 'Скасування підтверджено');
    setCancel(null);
    if (r) refresh();
  };

  return (
    <main className="app">
      <TopBar back={true} title="Бронювання" right={<span className={`n-pill n-pill--${tone}`}>{statusText}</span>} />
      <section className="pad" style={{ marginTop: 8 }}>
        <h1 className="h1">{dayMonthWeekday(b.date)}</h1>
      </section>

      {b.status === 'AWAITING_PAYMENT' && b.pendingPaymentId && (
        <section className="pad sec stack">
          <Countdown until={b.holdExpiresAt} text="Костюми тримаємо для вас ще" />
          <button className="n-btn n-btn--primary n-btn--block" onClick={() => nav(`/pay/${b.pendingPaymentId}`)}>Сплатити {money(n * b.bookingFee)}</button>
        </section>
      )}

      {b.status === 'PICKED_UP' && (
        <section className="pad sec">
          <div className="note"><Icon name="lock" sm /><span>Костюми вже у вас, тому скасувати чи замінити їх не можна. Поверніть усе {dayMonth(addDays(b.date, 1))} до {b.returnTime} за адресою {b.pickupAddress}.</span></div>
        </section>
      )}

      {(b.status === 'BOOKED' || b.status === 'AWAITING_PAYMENT') && (
        <section className="pad sec stack">
          <div className="info"><Icon name="clock" />
            <span style={{ flex: 1 }}>
              Забрати після {b.pickupTime}{b.plannedPickupSlot && <><br /><span className="n-meta">Ви плануєте {b.plannedPickupSlot}</span></>}<br />
              Повернути {dayMonth(addDays(b.date, 1))} до {b.returnTime}{b.plannedReturnSlot && <><br /><span className="n-meta">Ви плануєте {b.plannedReturnSlot}</span></>}
            </span>
            {b.status === 'BOOKED' && <Link to={`/b/${token}/time`} className="n-btn n-btn--ghost n-btn--sm">Змінити</Link>}
          </div>
          <div className="info"><Icon name="pin" /><span>{b.pickupAddress}</span></div>
        </section>
      )}

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>Костюми</h2>
        <div className="n-list">
          {shownLines.map((l) => {
            // A hidden costume's bookings stay as they are (BR-39); only one taken out of rental needs a swap.
            const problem = l.status === 'BOOKED' && l.costume.status === 'TAKEN_OUT' && b.canChange;
            return (
              <div key={l.id} className="n-listrow" style={{ flexWrap: 'wrap', opacity: l.status === 'CANCELED' && b.status !== 'CANCELED' ? 0.5 : 1 }}>
                <Photo src={l.costume.cover} className="n-listrow__thumb" />
                <div className="n-listrow__main">
                  <p className="n-listrow__title">{l.costume.name}</p>
                  <span className="n-meta">{ages(l.costume.ageMin, l.costume.ageMax)} · {heights(l.costume.heightMin, l.costume.heightMax)}</span>
                  <span className="n-meta">Бронювання {money(b.bookingFee)}{paid ? ' · оплачено' : ''}</span>
                  {problem && <span className="n-pill n-pill--warning" style={{ alignSelf: 'flex-start' }}>Недоступний — оберіть заміну</span>}
                </div>
                {b.canChange && l.status === 'BOOKED' && (
                  <div className="row" style={{ width: '100%', justifyContent: 'flex-end' }}>
                    <button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setSwapLine(l.id)}><Icon name="swap" sm /> Замінити</button>
                    {b.status !== 'AWAITING_PAYMENT' && <button className="n-btn n-btn--ghost n-btn--sm" style={{ color: 'var(--error)' }} onClick={() => setCancel([l.id])}>Скасувати</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {b.status !== 'CANCELED' && b.status !== 'NO_SHOW' && (
        <section className="pad sec">
          <div className="card">
            <div className="kv"><span>{!paid ? 'До сплати онлайн' : b.feePaidBy === 'OWNER_MARKED' ? 'Сплачено' : 'Сплачено онлайн'}</span><b>{money(n * b.bookingFee)}</b></div>
            <div className="kv"><span>{b.status === 'PICKED_UP' || b.status === 'FINISHED' ? 'Сплачено при отриманні' : 'При отриманні'}<br /><span className="n-meta">решта {money(n * (b.price - b.bookingFee))} · застава {money(n * b.deposit)}</span></span><b>{money(n * (b.price - b.bookingFee + b.deposit))}</b></div>
          </div>
        </section>
      )}

      {b.canChange && (
        <section className="pad sec stack">
          <div className="info"><Icon name="undo" /><span className="n-meta">{b.feeRefundable ? `Скасування до 00:00 ${dayMonth(b.date)} — повернемо ${money(b.bookingFee)} за кожен костюм. Пізніше плата не повертається.` : 'День оренди вже почався — при скасуванні плата за бронювання не повертається.'}</span></div>
          <button className="n-btn n-btn--destructive n-btn--block" onClick={() => setCancel('ALL')}>Скасувати все бронювання</button>
        </section>
      )}

      <section className="pad sec">
        <button className="n-btn n-btn--ghost n-btn--block" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
      </section>

      <SwapSheet token={token!} lineId={swapLine} booking={b} onClose={() => setSwapLine(null)} onDone={refresh} />

      <Sheet
        open={cancel !== null}
        onClose={() => setCancel(null)}
        title={cancel === 'ALL' ? 'Скасувати все бронювання?' : 'Скасувати костюм?'}
        footer={
          <>
            <button className="n-btn n-btn--secondary" onClick={() => setCancel(null)}>Залишити</button>
            <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy} onClick={doCancel}>{cancel === 'ALL' ? 'Скасувати все' : 'Скасувати'}</button>
          </>
        }
      >
        {cancel && (() => {
          const targets = cancel === 'ALL' ? lines : lines.filter((l) => cancel.includes(l.id));
          const refund = paid && b.feeRefundable ? targets.length * b.bookingFee : 0;
          const remaining = lines.filter((l) => !targets.includes(l));
          return (
            <div className="stack">
              <p className="n-label" style={{ margin: 0 }}>{b.feeRefundable ? 'До 00:00 дня оренди' : 'Після 00:00 дня оренди'}</p>
              {targets.map((l) => (<div key={l.id} className="between"><span className="title-sm">{l.costume.name}</span><span className="n-meta">бронювання {money(b.bookingFee)}</span></div>))}
              {remaining.length > 0 && <p className="n-meta">{remaining.map((l) => l.costume.name).join(', ')} {remaining.length > 1 ? 'залишаться' : 'залишиться'} в бронюванні.</p>}
              {!paid ? (
                <div className="note"><Icon name="info" sm /><span>Бронювання ще не оплачене — нічого не списано.</span></div>
              ) : refund > 0 ? (
                <div className="note note--ok"><Icon name="card" sm /><span>Повернемо {money(refund)} на вашу картку</span></div>
              ) : (
                <div className="note note--warn"><Icon name="info" sm /><span><b>Повернення коштів не передбачено.</b> День оренди вже почався — плату за бронювання не повертаємо.</span></div>
              )}
            </div>
          );
        })()}
      </Sheet>
      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
    </main>
  );
}

function SwapSheet({ token, lineId, booking, onClose, onDone }: { token: string; lineId: string | null; booking: BookingView; onClose: () => void; onDone: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const { run, busy } = useAction();
  const options = useQuery({
    queryKey: ['swap-options', token, lineId],
    queryFn: () => api.get<{ costumes: Costume[] }>(`/bookings/${token}/swap-options`),
    enabled: !!lineId,
  });
  const line = booking.lines.find((l) => l.id === lineId);
  const inBooking = new Set(booking.lines.filter((l) => l.status === 'BOOKED').map((l) => l.costume.id));
  const list = (options.data?.costumes ?? []).filter((c) => !inBooking.has(c.id));
  const close = () => { setPick(null); onClose(); };
  return (
    <Sheet
      open={!!lineId}
      onClose={close}
      title={line ? `Замінити «${line.costume.name}»` : ''}
      footer={
        <>
          <button className="n-btn n-btn--secondary" onClick={close}>Скасувати</button>
          <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={!pick || busy} onClick={async () => {
            const ok = await run(() => api.post(`/bookings/${token}/swap`, { lineId, costumeId: pick }), 'Костюм замінено');
            if (ok) { onDone(); close(); }
          }}>Замінити</button>
        </>
      }
    >
      <p className="n-meta" style={{ marginTop: -8, marginBottom: 12 }}>Вільні {dayMonth(booking.date)} · заміна безкоштовна</p>
      {options.isLoading ? <Loading rows={2} /> : list.length === 0 ? <p className="body">На цей день немає інших вільних костюмів.</p> : (
        <div className="n-list">
          {list.map((c) => (
            <button key={c.id} className="n-listrow" style={{ textAlign: 'left', cursor: 'pointer', border: pick === c.id ? '1.5px solid var(--burgundy)' : undefined }} onClick={() => setPick(c.id)} aria-pressed={pick === c.id}>
              <Photo src={c.photos[0]?.url} className="n-listrow__thumb" />
              <div className="n-listrow__main">
                <p className="n-listrow__title">{c.name}</p>
                <span className="n-meta">{c.pieces.join(', ')}</span>
                <span className="n-meta">{ages(c.ageMin, c.ageMax)} · {heights(c.heightMin, c.heightMax)}</span>
              </div>
              {pick === c.id && <span className="n-pill n-pill--brand">Обрано</span>}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
