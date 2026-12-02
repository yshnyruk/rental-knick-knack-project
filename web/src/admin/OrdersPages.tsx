import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Field, Loading, Sheet, TextInput, TopBar, useAction } from '../components/ui';
import { METHOD_TEXT, ORDER_STATUS, type OrderView } from '../customer/OrderPages';
import { POST_NAMES, dateTime, dayMonth, formatPhone, kg, kyivIso, money } from '../lib/format';
import { History } from './BookingsPages';

interface Row {
  id: string;
  number: number;
  status: keyof typeof ORDER_STATUS;
  fulfilment: 'PICKUP' | 'POST';
  postService: string | null;
  paymentMethod: keyof typeof METHOD_TEXT;
  name: string;
  phone: string;
  items: string[];
  total: number;
  createdAt: string;
  pickupDeadline: string | null;
  trackingNumber: string | null;
}

const FILTERS: [string, string][] = [['PLACED', 'Чекають'], ['', 'Усі'], ['COLLECTED', 'Видано'], ['SENT', 'Надіслано'], ['RECEIVED', 'Отримано'], ['RETURNED', 'Посилка повернулась'], ['CANCELED', 'Скасовано']];

function daysLeft(deadline: string) {
  const end = new Date(deadline).getTime();
  return Math.max(0, Math.ceil((end - Date.now()) / 864e5));
}

/** O-07 orders: pickup and post tabs. */
export function OrdersPage() {
  const [sp, setSp] = useSearchParams();
  const f = (sp.get('f') ?? 'PICKUP') as 'PICKUP' | 'POST';
  const status = sp.get('status') ?? 'PLACED';
  const q = useQuery({ queryKey: ['admin', 'orders', f, status], queryFn: () => api.get<{ counts: Record<string, number>; orders: Row[] }>(`/admin/orders${qs({ fulfilment: f, status })}`) });
  const set = (patch: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) n.set(k, v);
    setSp(n, { replace: true });
  };
  const filters = FILTERS.filter(([k]) => !(f === 'PICKUP' && ['SENT', 'RECEIVED', 'RETURNED'].includes(k)) && !(f === 'POST' && k === 'COLLECTED'));
  return (
    <main className="app">
      <TopBar title="Замовлення" />
      <section className="pad" style={{ marginTop: 4 }}>
        <div className="seg" role="tablist">
          <button className={f === 'PICKUP' ? 'is-on' : ''} onClick={() => set({ f: 'PICKUP', status: 'PLACED' })}>Самовивіз · {q.data?.counts.PICKUP ?? 0}</button>
          <button className={f === 'POST' ? 'is-on' : ''} onClick={() => set({ f: 'POST', status: 'PLACED' })}>Пошта · {q.data?.counts.POST ?? 0}</button>
        </div>
      </section>
      <div className="hscroll" style={{ marginTop: 14 }}>
        {filters.map(([k, t]) => <button key={k} className={`n-chip n-glass ${status === k ? 'n-chip--selected' : ''}`} onClick={() => set({ status: k })}>{t}</button>)}
      </div>
      <section className="pad sec">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : q.data!.orders.length === 0 ? (
          <Empty icon="box" title="Замовлень немає" body={status === 'PLACED' ? (f === 'PICKUP' ? 'Ніхто не чекає на самовивіз.' : 'Немає посилок до відправлення.') : 'Немає замовлень з таким статусом.'} />
        ) : (
          <div className="n-list">
            {q.data!.orders.map((o) => {
              const [st, tone] = ORDER_STATUS[o.status];
              const left = o.pickupDeadline && o.status === 'PLACED' ? daysLeft(o.pickupDeadline) : null;
              return (
                <Link key={o.id} to={`/admin/orders/${o.id}`} className="n-listrow" style={{ alignItems: 'flex-start' }}>
                  <div className="n-listrow__main">
                    <p className="n-listrow__title">№{o.number} · {o.name}</p>
                    <span className="body" style={{ fontSize: 14 }}>{o.items.join(', ')} · {money(o.total)}</span>
                    {left !== null && (
                      left <= 1 ? <span className="n-pill n-pill--warning" style={{ alignSelf: 'flex-start' }}>Останній день · до {dayMonth(kyivIso(o.pickupDeadline!))}</span>
                        : <span className="n-meta">Залишилось {left} дн. · до {dayMonth(kyivIso(o.pickupDeadline!))}</span>
                    )}
                    {o.fulfilment === 'POST' && <span className="n-meta">{POST_NAMES[o.postService!]}{o.trackingNumber ? ` · ТТН ${o.trackingNumber}` : ''}</span>}
                  </div>
                  <div className="n-listrow__end">
                    {status !== 'PLACED' && <span className={`n-pill n-pill--${tone}`}>{st}</span>}
                    <span className={`n-pill n-pill--${o.paymentMethod === 'ONLINE' ? 'success' : 'neutral'}`}>{o.paymentMethod === 'ONLINE' ? 'Оплачено онлайн' : o.paymentMethod === 'CASH_ON_PICKUP' ? 'Готівкою' : 'Накладений'}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
        {f === 'PICKUP' && status === 'PLACED' && <p className="n-meta mt-4">Не забране за 3 дні скасовується автоматично, онлайн-оплата повертається.</p>}
      </section>
    </main>
  );
}

interface OwnerOrder extends OrderView {
  id: string;
  history: { id: string; action: string; actor: 'CUSTOMER' | 'OWNER' | 'SYSTEM'; reason: string | null; details: string | null; createdAt: string }[];
  payments: { kind: string; amount: number; method: string | null; kept: boolean; paidAt: string }[];
}

/** O-08 order: collected / sent (+tracking) / parcel returned / cancel for a wrong stock count. */
export function OwnerOrderPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const q = useQuery({ queryKey: ['admin', 'order', id], queryFn: () => api.get<OwnerOrder>(`/admin/orders/${id}`) });
  const [sendOpen, setSendOpen] = useState(false);
  const [ttn, setTtn] = useState('');
  const [returnedOpen, setReturnedOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('Товару немає в наявності');
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const o = q.data!;
  const [st, tone] = ORDER_STATUS[o.status];
  const lines = o.status === 'CANCELED' ? o.lines : o.lines.filter((l) => l.quantity > l.canceledQty);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const post = async (path: string, body: unknown, ok: string) => {
    if (await run(() => api.post(`/admin/orders/${id}/${path}`, body), ok)) { refresh(); return true; }
    return false;
  };
  const left = o.pickupDeadline && o.status === 'PLACED' ? daysLeft(o.pickupDeadline) : null;
  const cashDue = o.paymentMethod === 'CASH_ON_PICKUP' ? o.total : 0;

  return (
    <main className="app app--bar">
      <TopBar back={true} title={`№${o.number}`} right={<span className={`n-pill n-pill--${tone}`}>{st}</span>} />
      <section className="pad" style={{ marginTop: 8 }}>
        <div className="between">
          <div><h1 className="h2">{o.customer.name}</h1><p className="n-meta" style={{ margin: '4px 0 0' }}>{formatPhone(o.customer.phone)}{o.customer.email ? ` · ${o.customer.email}` : ''}</p></div>
          <a className="n-call" href={`tel:${o.customer.phone}`} aria-label="Подзвонити"><Icon name="phone" /></a>
        </div>
        {left !== null && <div className={`note ${left <= 1 ? 'note--warn' : ''} mt-3`}><Icon name="clock" sm /><span>{left <= 1 ? 'Останній день' : `Залишилось ${left} дн.`} · до {dayMonth(kyivIso(o.pickupDeadline!))}. Якщо не заберуть, замовлення скасується автоматично.</span></div>}
      </section>

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>Товари</h2>
        <div className="card">
          {lines.map((l) => {
            const n = o.status === 'CANCELED' ? l.quantity : l.quantity - l.canceledQty;
            return <div key={l.id} className="kv"><span>{l.name} × {n}<br /><span className="n-meta">{kg(l.weightGrams * n)}{l.canceledQty > 0 && o.status !== 'CANCELED' ? ` · скасовано ${l.canceledQty}` : ''}</span></span><b>{money(l.unitPrice * n)}</b></div>;
          })}
          {o.fulfilment === 'POST' && <div className="kv"><span>Доставка<br /><span className="n-meta">{POST_NAMES[o.postService!]} · {o.city}, {o.branch} · {o.recipientName}, {o.recipientPhone && formatPhone(o.recipientPhone)}</span></span><b>{money(o.deliveryCharge)}</b></div>}
          <div className="kv kv--total"><span>Разом</span><b>{money(o.total)}</b></div>
        </div>
      </section>

      <section className="pad sec">
        <div className="card">
          <p className="n-label" style={{ margin: '0 0 6px' }}>Оплата · {METHOD_TEXT[o.paymentMethod]}</p>
          {o.payments.map((p, i) => <div key={i} className="kv"><span>{p.kind === 'COD_PREPAYMENT' ? 'Передоплата онлайн' : 'Онлайн'}<br /><span className="n-meta">{p.method === 'APPLE_PAY' ? 'Apple Pay' : p.method === 'GOOGLE_PAY' ? 'Google Pay' : 'картка'} · {dateTime(p.paidAt)}{p.kept ? ' · залишено' : ''}</span></span><b>{money(p.amount)}</b></div>)}
          {o.paymentMethod === 'CASH_ON_DELIVERY' && <div className="kv"><span>Накладений платіж на пошті</span><b>{money(o.total - o.prepayment)}</b></div>}
          {o.paymentMethod === 'CASH_ON_PICKUP' && <div className="kv"><span>Отримати готівкою</span><b>{money(cashDue)}</b></div>}
          {o.refunds.map((r, i) => <div key={i} className="kv"><span>Повернення<br /><span className="n-meta">{r.status === 'DONE' ? 'виконано' : r.status === 'FLAGGED' ? 'не вдалося' : 'в обробці'}</span></span><b>−{money(r.amount)}</b></div>)}
        </div>
      </section>

      {o.trackingNumber && (
        <section className="pad sec">
          <div className="card">
            <p className="n-label" style={{ margin: '0 0 6px' }}>Номер для відстеження</p>
            <p className="title-sm" style={{ margin: 0, fontSize: 18 }}>{o.trackingNumber}</p>
            <p className="n-meta" style={{ margin: '6px 0 0' }}>«Отримано» позначиться автоматично з відстеження</p>
          </div>
        </section>
      )}

      {o.status === 'PLACED' && (
        <section className="pad sec">
          <button className="n-btn n-btn--destructive n-btn--block" onClick={() => setCancelOpen(true)}>Скасувати й повернути кошти</button>
          <p className="n-meta center mt-2">Якщо товару насправді немає в наявності</p>
        </section>
      )}

      <section className="pad sec"><h2 className="h2" style={{ marginBottom: 12 }}>Історія змін</h2><History items={o.history} /></section>

      {(o.status === 'PLACED' || o.status === 'SENT') && (
        <div className="fixed-bottom">
          <div className="n-actionbar n-glass">
            {o.status === 'PLACED' && o.fulfilment === 'PICKUP' && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={() => post('collected', {}, 'Позначено як видано')}><Icon name="check" />Видано{cashDue ? ` · ${money(cashDue)} готівкою` : ''}</button>}
            {o.status === 'PLACED' && o.fulfilment === 'POST' && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" onClick={() => setSendOpen(true)}><Icon name="truck" />Надіслано</button>}
            {o.status === 'SENT' && <button className="n-btn n-btn--secondary n-btn--owner n-btn--block" onClick={() => setReturnedOpen(true)}>Посилка повернулась</button>}
          </div>
        </div>
      )}

      <Sheet open={sendOpen} onClose={() => setSendOpen(false)} title="Посилку надіслано" footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setSendOpen(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy || ttn.replace(/\s/g, '').length < 6} onClick={async () => { if (await post('sent', { trackingNumber: ttn }, 'Позначено як надіслано')) setSendOpen(false); }}>Зберегти</button>
      </>}>
        <Field label="Номер для відстеження (ТТН)" id="ttn" hint="Номер служба доставки надішле клієнтові сама">
          <TextInput id="ttn" value={ttn} onChange={setTtn} inputMode="numeric" placeholder="20450000123456" />
        </Field>
      </Sheet>

      <Sheet open={returnedOpen} onClose={() => setReturnedOpen(false)} title="Посилка повернулась?" footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setReturnedOpen(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy} onClick={async () => { if (await post('parcel-returned', {}, 'Посилку позначено як повернуту')) setReturnedOpen(false); }}>Посилка повернулась</button>
      </>}>
        <div className="stack">
          <div className="info"><Icon name="bag" /><span>Товари повернуться в продаж: {lines.map((l) => `${l.name} +${l.quantity - l.canceledQty}`).join(', ')}</span></div>
          {o.paymentMethod === 'CASH_ON_DELIVERY' ? <div className="note"><Icon name="card" sm /><span>Передоплату {money(o.prepayment)} за накладений платіж залишаємо.</span></div>
            : <div className="note"><Icon name="card" sm /><span>Для онлайн-оплати повертаємо вартість товарів без доставки: {money(o.itemsTotal)}.</span></div>}
        </div>
      </Sheet>

      <Sheet open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Скасувати №${o.number}`} footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setCancelOpen(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy || !reason.trim()} onClick={async () => { if (await post('cancel', { reason }, 'Скасовано · MT-05 надіслано')) setCancelOpen(false); }}>Скасувати й повернути</button>
      </>}>
        <div className="stack">
          <Field label="Причина" id="oc-r" hint="Запишеться в історію змін"><TextInput id="oc-r" value={reason} onChange={setReason} /></Field>
          <div className="note note--warn"><Icon name="info" sm /><span>Залишок скасованих товарів стане 0 — перерахуйте й виправте його в каталозі.</span></div>
          {o.paymentMethod === 'ONLINE' && <div className="note"><Icon name="card" sm /><span>Повернемо {money(o.total)} на картку клієнта</span></div>}
          {o.paymentMethod === 'CASH_ON_DELIVERY' && <div className="note"><Icon name="card" sm /><span>Повернемо передоплату {money(o.prepayment)}</span></div>}
        </div>
      </Sheet>
    </main>
  );
}
