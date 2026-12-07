import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Field, Loading, Radio, Sheet, TopBar, useAction, useToast } from '../components/ui';
import { POST_NAMES, dateTime, dayMonth, formatPhone, kyivIso, money } from '../lib/format';
import { History } from './BookingsPages';

const REASON: Record<string, string> = { DID_NOT_FIT: 'Не підійшло', DAMAGED: 'Пошкоджено', NOT_AS_DESCRIBED: 'Не відповідає опису', OTHER: 'Інше' };
const STATUS: Record<string, [string, string]> = {
  REQUESTED: ['Подано', 'warning'],
  APPROVED: ['Схвалено', 'brand'],
  ITEMS_RECEIVED: ['Товари отримано', 'brand'],
  REFUNDED: ['Кошти повернено', 'success'],
  REJECTED: ['Відхилено', 'muted'],
};

interface ReturnRow { id: string; status: string; orderNumber: number; name: string; items: string[]; amount: number; createdAt: string }

/** O-09 return requests. */
export function ReturnsPage() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'new';
  const q = useQuery({ queryKey: ['admin', 'returns', tab], queryFn: () => api.get<{ counts: Record<string, number>; returns: ReturnRow[] }>(`/admin/returns${qs({ status: tab })}`) });
  const c = q.data?.counts ?? {};
  const tabs: [string, string, number][] = [['new', 'Нові', c.REQUESTED ?? 0], ['approved', 'Схвалені', (c.APPROVED ?? 0) + (c.ITEMS_RECEIVED ?? 0)], ['done', 'Завершені', (c.REFUNDED ?? 0) + (c.REJECTED ?? 0)]];
  return (
    <main className="app">
      <TopBar back="/admin/more" title="Повернення" />
      <section className="pad" style={{ marginTop: 4 }}>
        <div className="seg" role="tablist">
          {tabs.map(([k, t, n]) => <button key={k} className={tab === k ? 'is-on' : ''} onClick={() => setSp({ tab: k }, { replace: true })}>{t}{n && k !== 'done' ? ` · ${n}` : ''}</button>)}
        </div>
      </section>
      <section className="pad sec">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : q.data!.returns.length === 0 ? <Empty icon="undo" title="Запитів немає" /> : (
          <div className="n-list">
            {q.data!.returns.map((r) => {
              const [t, tone] = STATUS[r.status];
              return (
                <Link key={r.id} to={`/admin/returns/${r.id}`} className="n-listrow">
                  <div className="n-listrow__main"><p className="n-listrow__title">№{r.orderNumber} · {r.name}</p><span className="n-meta">{r.items.join(', ')} · {money(r.amount)}</span></div>
                  <div className="n-listrow__end"><span className={`n-pill n-pill--${tone}`}>{t}</span><span className="n-meta">{dayMonth(kyivIso(r.createdAt))}</span></div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

interface ReturnDetail {
  id: string;
  returnUntil: string | null;
  status: string;
  reason: string;
  comment: string | null;
  photos: string[];
  returnMethod: 'POST' | 'IN_PERSON';
  postService: string | null;
  cashRefundMethod: 'CARD_TRANSFER' | 'CASH' | null;
  cardNumber: string | null;
  cardLast4: string | null;
  rejectionReason: string | null;
  returnedHow: string | null;
  createdAt: string;
  order: { id: string; number: number; paymentMethod: string; receivedAt: string | null; customer: { name: string; phone: string } };
  lines: { name: string; quantity: number; ordered: number; unitPrice: number }[];
  amount: number;
  refunds: { id: string; status: string; amount: number }[];
  history: { id: string; action: string; actor: 'CUSTOMER' | 'OWNER' | 'SYSTEM'; reason: string | null; details: string | null; createdAt: string }[];
}

export function ReturnDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { run, busy } = useAction();
  const q = useQuery({ queryKey: ['admin', 'return', id], queryFn: () => api.get<ReturnDetail>(`/admin/returns/${id}`) });
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [cashOpen, setCashOpen] = useState(false);
  const [how, setHow] = useState<'CASH' | 'CARD_TRANSFER'>('CARD_TRANSFER');
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const r = q.data!;
  const [t, tone] = STATUS[r.status];
  const online = r.order.paymentMethod === 'ONLINE';
  const act = async (path: string, body: unknown, ok: string) => {
    const res = await run(() => api.post(`/admin/returns/${id}/${path}`, body), ok);
    if (res) qc.invalidateQueries({ queryKey: ['admin'] });
    return !!res;
  };
  return (
    <main className="app app--bar">
      <TopBar back="/admin/returns" title={`Запит №${r.order.number}`} right={<span className={`n-pill n-pill--${tone}`}>{t}</span>} />
      <section className="pad sec">
        <div className="card">
          <div className="kv"><span>Клієнт</span><span className="title-sm">{r.order.customer.name}, {formatPhone(r.order.customer.phone)}</span></div>
          {r.lines.map((l) => <div key={l.name} className="kv"><span>{l.name}</span><span className="n-meta">{l.quantity} з {l.ordered}</span></div>)}
          <div className="kv"><span>Причина</span><span className="title-sm">{REASON[r.reason]}</span></div>
          {r.comment && <div className="kv" style={{ display: 'block' }}><span className="n-meta">Коментар</span><p className="body" style={{ margin: '4px 0 0' }}>«{r.comment}»</p></div>}
          <div className="kv"><span>Як поверне</span><span className="title-sm">{r.returnMethod === 'POST' ? `Поштою · ${POST_NAMES[r.postService ?? ''] ?? ''}` : 'Принесе особисто'}</span></div>
          <div className="kv"><span>Оплата</span><span className="title-sm">{online ? 'Онлайн' : r.order.paymentMethod === 'CASH_ON_DELIVERY' ? 'Накладений платіж' : 'Готівкою'}</span></div>
          <div className="kv"><span>Кошти повернути</span><span className="title-sm">{online ? 'На картку автоматично' : r.cashRefundMethod === 'CASH' ? 'Готівкою' : `На картку ${r.cardNumber ? '•••• ' + r.cardLast4 : ''}`}</span></div>
          <div className="kv kv--total"><span>До повернення</span><b>{money(r.amount)}</b></div>
        </div>
        <p className="n-meta mt-2">Доставку не повертаємо.{r.order.receivedAt && r.returnUntil ? ` Отримано ${dayMonth(kyivIso(r.order.receivedAt))} — 14 днів до ${dayMonth(r.returnUntil)}.` : ''}</p>
      </section>

      {r.photos.length > 0 && (
        <section className="pad sec">
          <p className="n-label" style={{ margin: '0 0 10px' }}>Фото від клієнта · {r.photos.length}</p>
          <div className="n-row-h">{r.photos.map((p) => <a key={p} href={p} target="_blank" rel="noreferrer" className="photo ph-slot" style={{ width: 96 }}><img src={p} alt="Фото від клієнта" /></a>)}</div>
        </section>
      )}

      {r.status === 'REJECTED' && <section className="pad sec"><div className="note"><Icon name="info" sm /><span>Відхилено: {r.rejectionReason}</span></div></section>}

      {r.status === 'ITEMS_RECEIVED' && !online && (
        <section className="pad sec">
          <div className="card stack">
            <p className="n-label" style={{ margin: 0 }}>Поверніть {money(r.amount)} особисто</p>
            {r.cardNumber && (
              <div className="between">
                <span><span className="n-meta">Картка клієнта · обрав сам</span><br /><b style={{ font: '700 17px/22px var(--font-sans)', letterSpacing: '.04em' }}>{r.cardNumber}</b></span>
                <button className="n-btn n-btn--secondary n-btn--sm" onClick={() => navigator.clipboard.writeText(r.cardNumber!.replace(/\s/g, '')).then(() => toast('Скопійовано'))}>Копіювати</button>
              </div>
            )}
            <p className="n-meta" style={{ margin: 0 }}>Номер картки видалимо, щойно ви позначите повернення.</p>
          </div>
        </section>
      )}

      <section className="pad sec"><h2 className="h2" style={{ marginBottom: 12 }}>Історія</h2><History items={r.history} /></section>

      {['REQUESTED', 'APPROVED', 'ITEMS_RECEIVED'].includes(r.status) && !(r.status === 'ITEMS_RECEIVED' && online) && (
        <div className="fixed-bottom">
          <div className="n-actionbar n-glass">
            {r.status === 'REQUESTED' && <>
              <button className="n-btn n-btn--destructive n-btn--owner" onClick={() => setRejectOpen(true)}>Відхилити</button>
              <button className="n-btn n-btn--primary n-btn--owner" style={{ flex: 1 }} disabled={busy} onClick={() => act('approve', {}, 'Схвалено · MT-06 надіслано')}>Схвалити</button>
            </>}
            {r.status === 'APPROVED' && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={() => act('received', {}, online ? 'Кошти повертаються на картку' : 'Товари отримано')}><Icon name="check" />Товари отримано</button>}
            {r.status === 'ITEMS_RECEIVED' && <button className="n-btn n-btn--primary n-btn--owner n-btn--block" onClick={() => { setHow(r.cashRefundMethod ?? 'CARD_TRANSFER'); setCashOpen(true); }}>Кошти повернено особисто</button>}
          </div>
        </div>
      )}

      <Sheet open={rejectOpen} onClose={() => setRejectOpen(false)} title={`Відхилити запит №${r.order.number}`} footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setRejectOpen(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy || !rejectReason.trim()} onClick={async () => { if (await act('reject', { reason: rejectReason }, 'Відхилено · MT-06 надіслано')) setRejectOpen(false); }}>Відхилити</button>
      </>}>
        <Field label="Причина для клієнта" id="rj" hint="Причину отримає клієнт у повідомленні MT-06." error={!rejectReason.trim() ? null : null}>
          <div className="n-input n-input--area"><textarea id="rj" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Наприклад: товар уже використовували" /></div>
        </Field>
      </Sheet>

      <Sheet open={cashOpen} onClose={() => setCashOpen(false)} title={`Як повернули ${money(r.amount)}?`} footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setCashOpen(false)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy} onClick={async () => { if (await act('cash-returned', { how }, 'Позначено як повернено')) setCashOpen(false); }}>Підтвердити</button>
      </>}>
        <div className="stack">
          <Radio on={how === 'CASH'} onClick={() => setHow('CASH')} title="Готівкою" />
          <Radio on={how === 'CARD_TRANSFER'} onClick={() => setHow('CARD_TRANSFER')} title="Переказом на картку" />
        </div>
      </Sheet>
    </main>
  );
}

interface Payments {
  attention: { id: string; amount: number; status: string; manual: boolean; attempts: number; description: string; customer: { name: string; phone: string } | null; createdAt: string }[];
  autoRefunded: { id: string; amount: number; status: string; description: string; customer: { name: string; phone: string } | null; createdAt: string }[];
  payments: { id: string; kind: string; amount: number; status: string; method: string | null; kept: boolean; returned: 'ONLINE' | 'PERSONALLY' | 'PARTLY' | null; bookingId: string | null; bookingDate: string | null; orderId: string | null; orderNumber: number | null; customer: string; createdAt: string }[];
}

/** O-10 payments and refunds: flagged refunds first. */
export function PaymentsPage() {
  const qc = useQueryClient();
  const { run } = useAction();
  const q = useQuery({ queryKey: ['admin', 'payments'], queryFn: () => api.get<Payments>('/admin/payments') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const p = q.data!;
  const label = (x: Payments['payments'][number]) => {
    if (x.kind === 'CASH') return ['Готівкою при самовивозі', x.status === 'PAID' ? 'success' : 'neutral'];
    if (x.status === 'PENDING') return ['Очікує оплати', 'warning'];
    if (x.returned === 'ONLINE') return ['Повернено', 'neutral'];
    if (x.returned === 'PERSONALLY') return ['Повернено особисто', 'neutral'];
    if (x.returned === 'PARTLY') return ['Повернено частково', 'neutral'];
    if (x.method === 'OWNER_MARKED') return ['Позначено як оплачене', 'neutral'];
    if (x.kept) return ['Передоплату залишено', 'neutral'];
    return ['Оплачено онлайн', 'success'];
  };
  return (
    <main className="app">
      <TopBar back="/admin/more" title="Оплати" />
      {p.attention.length > 0 && (
        <section className="pad sec">
          <p className="n-label" style={{ margin: '0 0 10px', color: 'var(--error)' }}>Потребує уваги · {p.attention.length}</p>
          <div className="stack">
            {p.attention.map((r) => (
              <div key={r.id} className="task task--alert" style={{ minHeight: 0 }}>
                <p className="task__t">{r.status === 'FLAGGED' ? `Не вдалося повернути ${money(r.amount)}` : `Поверніть ${money(r.amount)} особисто`}</p>
                <span className="n-meta">{r.customer ? `${r.customer.name}, ${formatPhone(r.customer.phone)}` : ''}</span>
                <span className="n-meta">{r.description}{r.status === 'FLAGGED' ? ` · ${r.attempts} спроби` : ' · плату отримано напряму'}</span>
                <div className="task__foot">
                  {r.customer && <a className="n-btn n-btn--secondary n-btn--sm" href={`tel:${r.customer.phone}`}><Icon name="phone" sm />Подзвонити</a>}
                  <button className="n-btn n-btn--primary n-btn--sm" onClick={async () => { if (await run(() => api.post(`/admin/refunds/${r.id}/returned-personally`), 'Позначено')) qc.invalidateQueries({ queryKey: ['admin'] }); }}>Повернено особисто</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {p.autoRefunded.length > 0 && (
        <section className="pad sec">
          <p className="n-label" style={{ margin: '0 0 10px' }}>Повернуто автоматично</p>
          <div className="n-list">
            {p.autoRefunded.map((r) => (
              <div key={r.id} className="n-listrow"><div className="n-listrow__main"><p className="n-listrow__title">{money(r.amount)} · {r.customer?.name}</p><span className="n-meta">{r.description} · {dateTime(r.createdAt)}</span></div><span className={`n-pill n-pill--${r.status === 'DONE' ? 'success' : 'warning'}`}>{r.status === 'DONE' ? 'Повернуто' : 'В обробці'}</span></div>
            ))}
          </div>
        </section>
      )}
      <section className="pad sec">
        <p className="n-label" style={{ margin: '0 0 10px' }}>Статус оплат</p>
        {p.payments.length === 0 ? <Empty icon="card" title="Оплат ще немає" /> : (
          <div className="n-list">
            {p.payments.map((x) => {
              const [t, tone] = label(x);
              return (
                <Link key={x.id} to={x.bookingId ? `/admin/bookings/${x.bookingId}` : `/admin/orders/${x.orderId}`} className="n-listrow">
                  <div className="n-listrow__main">
                    <p className="n-listrow__title">{x.bookingDate ? `Бронювання ${dayMonth(x.bookingDate)}` : `Замовлення №${x.orderNumber}`} · {x.customer}</p>
                    <span className="n-meta">{money(x.amount)}{x.kind === 'COD_PREPAYMENT' ? ' передоплата' : ''}</span>
                  </div>
                  <span className={`n-pill n-pill--${tone}`}>{t}</span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
