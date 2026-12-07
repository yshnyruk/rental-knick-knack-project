import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import type { Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Calendar } from '../components/Calendar';
import { Empty, ErrorState, Field, Loading, Radio, Sheet, TopBar, useAction } from '../components/ui';
import { BOOKING_STATUS, type BookingView } from '../customer/BookingPages';
import { addDays, dateTime, dayMonth, formatPhone, money, weekdayDayMonth, weekdayShort } from '../lib/format';

interface Row {
  id: string;
  date: string;
  status: keyof typeof BOOKING_STATUS;
  feePaidBy: 'ONLINE' | 'OWNER_MARKED' | null;
  name: string;
  phone: string;
  costumes: string[];
  plannedPickupSlot: string | null;
}

export const FEE_TEXT = (b: { status: string; feePaidBy: string | null }) =>
  b.status === 'AWAITING_PAYMENT' ? ['Очікує оплати', 'warning'] : b.feePaidBy === 'OWNER_MARKED' ? ['Позначено як оплачене', 'neutral'] : ['Оплачено онлайн', 'success'];

const STATUSES: [string, string][] = [['', 'Усі'], ['BOOKED', 'Заброньовано'], ['PICKED_UP', 'Видано'], ['FINISHED', 'Завершено'], ['CANCELED', 'Скасовано'], ['NO_SHOW', 'Неявка']];

function useToday() {
  return useQuery({ queryKey: ['shop'], queryFn: () => api.get<{ today: string; maxBookingDate: string; pickupTime: string }>('/shop'), staleTime: 60_000 }).data;
}

export function BookingRow({ b, showDate }: { b: Row; showDate?: boolean }) {
  const [st, tone] = BOOKING_STATUS[b.status];
  const [fee, feeTone] = FEE_TEXT(b);
  return (
    <Link to={`/admin/bookings/${b.id}`} className="n-listrow" style={{ alignItems: 'flex-start' }}>
      <div className="n-listrow__main">
        <p className="n-listrow__title">{b.name}</p>
        <span className="n-meta">{formatPhone(b.phone)}{showDate ? ` · ${dayMonth(b.date)}` : ''}</span>
        <span className="body" style={{ fontSize: 14 }}>{b.costumes.join(', ')}</span>
        {b.plannedPickupSlot && <span className="n-meta">Планує прийти {b.plannedPickupSlot}</span>}
      </div>
      <div className="n-listrow__end">
        <span className={`n-pill n-pill--${tone}`}>{st}</span>
        {b.status !== 'CANCELED' && b.status !== 'NO_SHOW' && <span className={`n-pill n-pill--${feeTone}`}>{fee}</span>}
      </div>
    </Link>
  );
}

/** O-03 bookings by day (date strip) or by status. */
export function BookingsPage() {
  const shop = useToday();
  const [sp, setSp] = useSearchParams();
  const today = shop?.today ?? '';
  const status = sp.get('status') ?? '';
  const date = sp.get('date') ?? (status ? '' : today);
  const start = sp.get('from') ?? (today ? addDays(today, -1) : '');
  const days = start ? Array.from({ length: 14 }, (_, i) => addDays(start, i)) : [];
  const counts = useQuery({
    queryKey: ['admin', 'days', start],
    queryFn: () => api.get<Record<string, number>>(`/admin/bookings/days${qs({ from: days[0], to: days[13] })}`),
    enabled: !!start,
  });
  const q = useQuery({
    queryKey: ['admin', 'bookings', date, status],
    queryFn: () => api.get<Row[]>(`/admin/bookings${qs({ date, status })}`),
    enabled: !!today,
  });
  const set = (patch: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
    setSp(n, { replace: true });
  };

  return (
    <main className="app">
      <TopBar title="Бронювання" right={<Link className="n-btn n-btn--primary n-btn--icon" to="/admin/bookings/new" aria-label="Нове бронювання"><Icon name="plus" /></Link>} />
      <section className="pad" style={{ marginTop: 4 }}>
        <div className="seg" role="tablist">
          <button className="is-on" role="tab" aria-selected="true">По днях</button>
          <Link to="/admin/occupancy" role="tab" className="link-reset" style={{ flex: 1, display: 'grid', placeItems: 'center', font: '700 14px/18px var(--font-sans)', color: 'var(--rose-ink)' }}>Календар</Link>
        </div>
      </section>

      <div className="datestrip" style={{ marginTop: 16 }}>
        <button className="dsd" aria-label="Раніше" onClick={() => set({ from: addDays(start, -7) })}><Icon name="back" sm /></button>
        {days.map((d) => (
          <button key={d} className={`dsd ${d === date ? 'is-on' : ''}`} onClick={() => set({ date: d, status: '' })} aria-pressed={d === date}>
            {weekdayShort(d)}
            <b>{Number(d.slice(8))}</b>
            {!!counts.data?.[d] && <i />}
          </button>
        ))}
        <button className="dsd" aria-label="Пізніше" onClick={() => set({ from: addDays(start, 7) })}><Icon name="next" sm /></button>
      </div>

      <div className="hscroll" style={{ marginTop: 14 }}>
        {STATUSES.map(([k, t]) => (
          <button key={k} className={`n-chip n-glass ${status === k && (k || date) ? 'n-chip--selected' : ''}`} onClick={() => set(k ? { status: k, date: '' } : { status: '', date: date || today })}>{t}</button>
        ))}
      </div>

      <section className="pad sec">
        {date && <p className="n-label" style={{ margin: '0 0 10px' }}>{weekdayDayMonth(date)} · видача після {shop?.pickupTime}</p>}
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : q.data!.length === 0 ? (
          <Empty icon="calendar" title="Бронювань немає" body={date ? 'На цей день ще ніхто не забронював.' : 'Немає бронювань з таким статусом.'} />
        ) : (
          <div className="n-list">{q.data!.map((b) => <BookingRow key={b.id} b={b} showDate={!date} />)}</div>
        )}
      </section>
    </main>
  );
}

/** O-04 costume occupancy calendar. */
export function OccupancyPage() {
  const shop = useToday();
  const [month, setMonth] = useState<string | null>(null);
  const [costumeId, setCostumeId] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const m = month ?? shop?.today.slice(0, 7) ?? '';
  const costumes = useQuery({ queryKey: ['admin', 'costumes'], queryFn: () => api.get<Costume[]>('/admin/costumes') });
  const occ = useQuery({
    queryKey: ['admin', 'occ', m, costumeId],
    queryFn: () => api.get<{ from: string; to: string; total: number; days: Record<string, number> }>(`/admin/occupancy${qs({ month: m, costumeId })}`),
    enabled: !!m,
  });
  const dayQ = useQuery({
    queryKey: ['admin', 'occ-day', day],
    queryFn: () => api.get<{ id: string; name: string; status: string; booking: { id: string; name: string; status: string } | null }[]>(`/admin/occupancy/day${qs({ date: day })}`),
    enabled: !!day,
  });
  if (!shop || !occ.data) return <Loading />;
  const o = occ.data;
  const sel = day ?? shop.today;
  return (
    <main className="app">
      <TopBar back="/admin/bookings" title="Зайнятість" />
      <div className="hscroll">
        <button className={`n-chip n-glass ${!costumeId ? 'n-chip--selected' : ''}`} onClick={() => setCostumeId('')}>Усі костюми</button>
        {costumes.data?.filter((c) => c.status !== 'TAKEN_OUT').map((c) => (
          <button key={c.id} className={`n-chip n-glass ${costumeId === c.id ? 'n-chip--selected' : ''}`} onClick={() => setCostumeId(c.id)}>{c.name}</button>
        ))}
      </div>
      <section className="pad sec">
        <Calendar
          key={m}
          from={`${m}-01`}
          to={o.to}
          today={shop.today}
          selected={sel}
          onSelect={setDay}
          renderExtra={(iso) => (
            <span style={{ display: 'block', font: '600 10px/12px var(--font-sans)', color: o.days[iso] === o.total ? 'var(--error)' : 'var(--rose-ink)' }}>
              {o.days[iso] ? (costumeId ? '●' : `${o.days[iso]}/${o.total}`) : '—'}
            </span>
          )}
        />
        <div className="row mt-3" style={{ justifyContent: 'space-between' }}>
          <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); setMonth(d.toISOString().slice(0, 7)); }}><Icon name="back" sm />Місяць</button>
          <span className="n-meta">{costumeId ? '● — заброньовано' : `Число — скільки костюмів заброньовано з ${o.total}`}</span>
          <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); setMonth(d.toISOString().slice(0, 7)); }}>Місяць<Icon name="next" sm /></button>
        </div>
      </section>
      {day && (
        <section className="pad sec">
          <h2 className="h2" style={{ marginBottom: 12 }}>{dayMonth(day)}</h2>
          {dayQ.isLoading ? <Loading rows={2} /> : (
            <div className="n-list">
              {dayQ.data?.filter((c) => !costumeId || c.id === costumeId).map((c) => (
                <div key={c.id} className="n-listrow">
                  <div className="n-listrow__main"><p className="n-listrow__title">{c.name}</p>{c.status === 'HIDDEN' && <span className="n-meta">Приховано</span>}</div>
                  {c.booking ? <Link to={`/admin/bookings/${c.booking.id}`} className="n-pill n-pill--brand" style={{ textDecoration: 'none' }}>{c.booking.name}</Link> : <span className="n-pill n-pill--success">Вільний</span>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}

interface OwnerBooking extends BookingView {
  id: string;
  history: { id: string; action: string; actor: 'CUSTOMER' | 'OWNER' | 'SYSTEM'; reason: string | null; details: string | null; createdAt: string }[];
  refunds: { id: string; amount: number; status: string; manual: boolean }[];
}

export const ACTOR: Record<string, string> = { CUSTOMER: 'клієнт', OWNER: 'власниця', SYSTEM: 'система' };

export function History({ items }: { items: OwnerBooking['history'] }) {
  return (
    <div className="hist">
      {items.map((h) => (
        <div key={h.id} className="hist__i">
          <span>
            <b>{h.action}</b> <span className="muted">· {ACTOR[h.actor]}{h.details ? `, ${h.details}` : ''}</span>
            {h.reason && <><br /><span className="muted">Причина: {h.reason}</span></>}
            <br /><span className="muted">{dateTime(h.createdAt)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** O-05 booking (owner): swap, cancel with or without refund, picked up, finished, change history. */
export function OwnerBookingPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const q = useQuery({ queryKey: ['admin', 'booking', id], queryFn: () => api.get<OwnerBooking>(`/admin/bookings/${id}`) });
  const shop = useToday();
  const [swapLine, setSwapLine] = useState<string | null>(null);
  const [cancelLine, setCancelLine] = useState<string | 'ALL' | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const b = q.data!;
  const lines = b.lines.filter((l) => l.status === 'BOOKED');
  const n = lines.length;
  const [st, tone] = BOOKING_STATUS[b.status];
  const [fee] = FEE_TEXT(b);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const act = async (path: string, ok: string) => {
    if (await run(() => api.post(`/admin/bookings/${id}/${path}`), ok)) refresh();
  };
  const shownLines = b.status === 'CANCELED' || b.status === 'NO_SHOW' ? b.lines : lines;

  return (
    <main className="app app--bar">
      <TopBar back={true} title={dayMonth(b.date)} right={<span className={`n-pill n-pill--${tone}`}>{st}</span>} />
      <section className="pad" style={{ marginTop: 8 }}>
        <div className="between">
          <div>
            <h1 className="h2">{b.customer.name}</h1>
            <p className="n-meta" style={{ margin: '4px 0 0' }}>{formatPhone(b.customer.phone)}{b.customer.email ? ` · ${b.customer.email}` : ''}</p>
          </div>
          <a className="n-call" href={`tel:${b.customer.phone}`} aria-label="Подзвонити"><Icon name="phone" /></a>
        </div>
        {(b.plannedPickupSlot || b.plannedReturnSlot) && (
          <p className="n-meta mt-2">Планує: {b.plannedPickupSlot && `отримання ${b.plannedPickupSlot}`}{b.plannedPickupSlot && b.plannedReturnSlot && ' · '}{b.plannedReturnSlot && `повернення ${b.plannedReturnSlot}`}</p>
        )}
      </section>

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>Костюми</h2>
        <div className="n-list">
          {shownLines.map((l) => (
            <div key={l.id} className="n-listrow" style={{ flexWrap: 'wrap', opacity: l.status === 'CANCELED' && b.status !== 'CANCELED' ? 0.5 : 1 }}>
              <div className="n-listrow__main">
                <p className="n-listrow__title">{l.costume.name}</p>
                {l.costume.status !== 'SHOWN' && l.status === 'BOOKED' && <span className="n-pill n-pill--warning" style={{ alignSelf: 'flex-start' }}>{l.costume.status === 'TAKEN_OUT' ? 'Знято з оренди' : 'Приховано'}</span>}
              </div>
              <span className={`n-pill n-pill--${l.status === 'BOOKED' ? tone : 'muted'}`}>{l.status === 'BOOKED' ? st : 'Скасовано'}</span>
              {b.canChange && l.status === 'BOOKED' && (
                <div className="row" style={{ width: '100%', flexWrap: 'wrap' }}>
                  <button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setSwapLine(l.id)}>Замінити</button>
                  {b.status !== 'AWAITING_PAYMENT' && <button className="n-btn n-btn--ghost n-btn--sm" style={{ color: 'var(--error)' }} onClick={() => setCancelLine(l.id)}>Скасувати</button>}
                </div>
              )}
            </div>
          ))}
        </div>
        {b.canChange && <p className="n-meta mt-3">Заміну робіть лише за згодою клієнта.</p>}
      </section>

      <section className="pad sec">
        <div className="card">
          <p className="n-label" style={{ margin: '0 0 4px' }}>Суми на момент бронювання</p>
          <p className="n-meta" style={{ margin: '0 0 8px' }}>Зміни в налаштуваннях їх не торкаються</p>
          <div className="kv"><span>Вартість оренди</span><b>{n} × {money(b.price)}</b></div>
          <div className="kv"><span>Плата за бронювання<br /><span className="n-meta">{fee.toLowerCase()}</span></span><b>{money(n * b.bookingFee)}</b></div>
          <div className="kv"><span>Застава<br /><span className="n-meta">повертається</span></span><b>{money(n * b.deposit)}</b></div>
          <div className="kv kv--total"><span>Отримати при видачі<br /><span className="n-meta">решта {money(n * (b.price - b.bookingFee))} + застава {money(n * b.deposit)}</span></span><b>{money(n * (b.price - b.bookingFee + b.deposit))}</b></div>
        </div>
      </section>

      {b.refunds.length > 0 && (
        <section className="pad sec stack" style={{ gap: 8 }}>
          {b.refunds.map((r) => (
            <div key={r.id} className={`note ${r.status === 'FLAGGED' ? 'note--err' : r.manual && r.status === 'PENDING' ? 'note--warn' : 'note--ok'}`}>
              <Icon name="card" sm /><span>Повернення {money(r.amount)} — {r.status === 'DONE' ? 'виконано' : r.status === 'FLAGGED' ? 'не вдалося, поверніть вручну' : r.status === 'RETURNED_PERSONALLY' ? 'повернено особисто' : r.manual ? 'поверніть особисто' : 'в обробці'}</span>
            </div>
          ))}
        </section>
      )}

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>Історія змін</h2>
        <History items={b.history} />
      </section>

      {b.canChange && (
        <section className="pad sec">
          <button className="n-btn n-btn--destructive n-btn--block" onClick={() => setCancelLine('ALL')}>Скасувати все бронювання</button>
        </section>
      )}

      {((b.status === 'BOOKED' && shop && b.date <= shop.today) || b.status === 'PICKED_UP') && (
        <div className="fixed-bottom">
          <div className="n-actionbar n-glass">
            {b.status === 'BOOKED' ? (
              <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={() => act('picked-up', 'Позначено як видано')}><Icon name="check" />Видано</button>
            ) : (
              <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={() => act('finished', 'Бронювання завершено')}><Icon name="check" />Усі костюми повернуто</button>
            )}
          </div>
        </div>
      )}

      <OwnerSwapSheet booking={b} lineId={swapLine} onClose={() => setSwapLine(null)} onDone={refresh} />
      <OwnerCancelSheet booking={b} target={cancelLine} onClose={() => setCancelLine(null)} onDone={() => { refresh(); if (cancelLine === 'ALL') nav(-1); }} />
    </main>
  );
}

export function OwnerSwapSheet({ booking, lineId, onClose, onDone }: { booking: { id: string; date: string; lines: BookingView['lines'] }; lineId: string | null; onClose: () => void; onDone: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const { run, busy } = useAction();
  const free = useQuery({ queryKey: ['admin', 'free', booking.date], queryFn: () => api.get<Costume[]>(`/admin/free-costumes?date=${booking.date}`), enabled: !!lineId });
  const line = booking.lines.find((l) => l.id === lineId);
  const close = () => { setPick(null); onClose(); };
  return (
    <Sheet open={!!lineId} onClose={close} title={line ? `Замінити «${line.costume.name}»` : ''} footer={<>
      <button className="n-btn n-btn--secondary" onClick={close}>Скасувати</button>
      <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={!pick || busy} onClick={async () => {
        if (await run(() => api.post(`/admin/bookings/${booking.id}/swap`, { lineId, costumeId: pick }), 'Костюм замінено')) { onDone(); close(); }
      }}>Замінити</button>
    </>}>
      <p className="n-meta" style={{ marginTop: -8, marginBottom: 12 }}>Вільні {dayMonth(booking.date)} · лише за згодою клієнта</p>
      {free.isLoading ? <Loading rows={2} /> : free.data?.length === 0 ? <p className="body">На цей день немає вільних костюмів.</p> : (
        <div className="n-list">
          {free.data?.map((c) => (
            <button key={c.id} className="n-listrow" style={{ textAlign: 'left', cursor: 'pointer', border: pick === c.id ? '1.5px solid var(--burgundy)' : undefined }} onClick={() => setPick(c.id)} aria-pressed={pick === c.id}>
              <div className="n-listrow__main"><p className="n-listrow__title">{c.name}</p><span className="n-meta">{c.ageMin}–{c.ageMax} · {c.heightMin}–{c.heightMax} см</span></div>
              {pick === c.id && <span className="n-pill n-pill--brand">Обрано</span>}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

export function OwnerCancelSheet({ booking, target, onClose, onDone }: { booking: BookingView & { id: string }; target: string | 'ALL' | null; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const [refund, setRefund] = useState(true);
  const [reason, setReason] = useState('');
  const lines = booking.lines.filter((l) => l.status === 'BOOKED');
  const targets = target === 'ALL' ? lines : lines.filter((l) => l.id === target);
  const paid = booking.status === 'BOOKED';
  const amount = paid && refund ? targets.length * booking.bookingFee : 0;
  return (
    <Sheet open={target !== null} onClose={onClose} title={target === 'ALL' ? 'Скасувати бронювання' : `Скасувати «${targets[0]?.costume.name ?? ''}»`} footer={<>
      <button className="n-btn n-btn--secondary" onClick={onClose}>Назад</button>
      <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy} onClick={async () => {
        if (await run(() => api.post(`/admin/bookings/${booking.id}/cancel`, { lineIds: target === 'ALL' ? 'ALL' : [target], refund, reason: reason || undefined }), 'Скасовано · MT-05 надіслано')) { onDone(); onClose(); }
      }}>{amount > 0 ? `Скасувати й повернути ${money(amount)}` : 'Скасувати'}</button>
    </>}>
      <div className="stack">
        {paid && (
          <>
            <Radio on={refund} onClick={() => setRefund(true)} title="Повернути плату за бронювання">Костюм не можемо видати (пошкоджено, у ремонті, не повернули), або скасування до 00:00 дня оренди</Radio>
            <Radio on={!refund} onClick={() => setRefund(false)} title="Без повернення">Не підійшов і клієнт відмовився від заміни, або скасування в день оренди</Radio>
            {booking.feePaidBy === 'OWNER_MARKED' && refund && <div className="note note--warn"><Icon name="info" sm /><span>Плату отримано напряму — повернете її особисто. Нагадування буде в «Оплатах».</span></div>}
          </>
        )}
        <Field label="Причина" optional id="oc-reason">
          <div className="n-input"><input id="oc-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Запишеться в історію змін" /></div>
        </Field>
      </div>
    </Sheet>
  );
}
