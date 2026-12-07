import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useShop } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Countdown, ErrorState, Field, Loading, Photo, Radio, Sheet, Stepper, TextInput, TopBar, useAction, useToast } from '../components/ui';
import { POST_NAMES, dateTime, dayMonth, kg, kyivIso, money } from '../lib/format';
import { cart, contact } from '../lib/store';
import { ContactFields, useContactForm, validateContact, type Errors } from './CheckoutPage';
import { useCartItems } from './ItemsPages';
import { ContactSheet } from './ContactSheet';

type Fulfilment = 'PICKUP' | 'POST';
type Method = 'ONLINE' | 'CASH_ON_PICKUP' | 'CASH_ON_DELIVERY';
type Service = 'NOVA_POST' | 'UKRPOSHTA' | 'MEEST';

interface Quote {
  itemsTotal: number;
  weightGrams: number;
  deliveryCharge: number;
  total: number;
  codPrepayment: number;
}

/** C-14 order checkout: pickup or post (Ukraine only), online / cash on pickup / cash on delivery with prepayment. */
export function OrderCheckoutPage() {
  const nav = useNavigate();
  const toast = useToast();
  const shop = useShop();
  const { loading, lines } = useCartItems();
  const { v, setV, signedIn } = useContactForm();
  const [fulfilment, setFulfilment] = useState<Fulfilment>('PICKUP');
  const [service, setService] = useState<Service>('NOVA_POST');
  const [method, setMethod] = useState<Method>('ONLINE');
  const [city, setCity] = useState('');
  const [branch, setBranch] = useState('');
  const [otherRecipient, setOtherRecipient] = useState(false);
  const [recipient, setRecipient] = useState({ name: '', phone: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const placed = useRef(false); // see CheckoutPage: stops the empty-cart redirect once the order is placed

  const valid = lines.filter((l) => l.item && l.item.stock > 0).map((l) => ({ itemId: l.id, quantity: Math.min(l.qty, l.item!.stock) }));
  const quote = useQuery({
    queryKey: ['quote', valid, fulfilment, service],
    queryFn: () => api.post<Quote>('/orders/quote', { lines: valid, fulfilment, postService: fulfilment === 'POST' ? service : null }),
    enabled: valid.length > 0,
  });

  if (placed.current || loading || !shop.data) return <Loading />;
  if (valid.length === 0) {
    nav('/cart', { replace: true });
    return null;
  }
  const q = quote.data;
  const effMethod: Method = fulfilment === 'PICKUP' && method === 'CASH_ON_DELIVERY' ? 'CASH_ON_PICKUP' : fulfilment === 'POST' && method === 'CASH_ON_PICKUP' ? 'CASH_ON_DELIVERY' : method;
  const dueNow = !q ? 0 : effMethod === 'ONLINE' ? q.total : effMethod === 'CASH_ON_DELIVERY' ? q.codPrepayment : 0;

  const submit = async () => {
    const e = validateContact(v);
    if (fulfilment === 'POST') {
      if (!city.trim()) e.city = 'Вкажіть місто';
      if (!branch.trim()) e.branch = 'Оберіть відділення для доставки';
      if (otherRecipient) {
        if (!recipient.name.trim()) e.recipientName = 'Вкажіть отримувача';
        if (!/^(380\d{9}|0\d{9})$/.test(recipient.phone.replace(/\D/g, ''))) e.recipientPhone = 'Введіть номер у форматі +380 XX XXX XX XX';
      }
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    contact.set(v);
    try {
      const r = await api.post<{ token: string; paymentId: string | null }>('/orders', {
        lines: valid,
        fulfilment,
        postService: fulfilment === 'POST' ? service : null,
        paymentMethod: effMethod,
        city: fulfilment === 'POST' ? city : undefined,
        branch: fulfilment === 'POST' ? branch : undefined,
        recipientName: fulfilment === 'POST' ? (otherRecipient ? recipient.name : v.name) : undefined,
        recipientPhone: fulfilment === 'POST' ? (otherRecipient ? recipient.phone : v.phone) : undefined,
        customer: { name: v.name, phone: v.phone, email: v.email || null },
      });
      placed.current = true;
      cart.set({ lines: {} });
      nav(r.paymentId ? `/pay/${r.paymentId}` : `/o/${r.token}/confirmed`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) setErrors({ [err.field]: err.message });
        toast(err.message, true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app app--bar">
      <TopBar back="/cart" title="Оформлення" />
      <section className="pad" style={{ marginTop: 8 }}>
        <span className="n-label n-label--craft">Замовлення виробів</span>
        <h1 className="h2" style={{ marginTop: 6 }}>Ваші контакти</h1>
      </section>
      <section className="pad sec"><ContactFields value={v} onChange={setV} errors={errors} emailLocked={signedIn} /></section>

      <section className="pad sec stack">
        <h2 className="h2">Отримання</h2>
        <Radio on={fulfilment === 'PICKUP'} onClick={() => setFulfilment('PICKUP')} title="Самовивіз">{shop.data.pickupAddress} · забрати протягом 3 днів</Radio>
        <Radio on={fulfilment === 'POST'} onClick={() => setFulfilment('POST')} title="Доставка поштою">Лише по Україні</Radio>
      </section>

      {fulfilment === 'POST' && (
        <section className="pad sec stack">
          <div className="n-row-h" role="radiogroup" aria-label="Служба доставки">
            {(Object.keys(POST_NAMES) as Service[]).map((s) => (
              <button key={s} className={`n-chip n-glass ${service === s ? 'n-chip--selected' : ''}`} onClick={() => setService(s)} aria-pressed={service === s}>{POST_NAMES[s]}</button>
            ))}
          </div>
          <Field label="Місто" id="o-city" error={errors.city}><TextInput id="o-city" value={city} onChange={setCity} error={!!errors.city} placeholder="Наприклад, Львів" autoComplete="address-level2" /></Field>
          <Field label="Відділення або поштомат" id="o-branch" error={errors.branch}><TextInput id="o-branch" value={branch} onChange={setBranch} error={!!errors.branch} placeholder="Номер або адреса відділення" /></Field>
          <div className="row-set" style={{ paddingTop: 4 }}>
            <span>Отримувач — інша людина</span>
            <button type="button" role="switch" aria-checked={otherRecipient} className={`toggle ${otherRecipient ? 'is-on' : ''}`} onClick={() => setOtherRecipient(!otherRecipient)} />
          </div>
          {otherRecipient ? (
            <div className="grid2">
              <Field label="Ім'я отримувача" id="o-rn" error={errors.recipientName}><TextInput id="o-rn" value={recipient.name} onChange={(name) => setRecipient({ ...recipient, name })} error={!!errors.recipientName} /></Field>
              <Field label="Телефон" id="o-rp" error={errors.recipientPhone}><TextInput id="o-rp" type="tel" value={recipient.phone} onChange={(phone) => setRecipient({ ...recipient, phone })} error={!!errors.recipientPhone} /></Field>
            </div>
          ) : (
            <p className="n-meta" style={{ margin: 0 }}>Отримувач: {v.name || '—'}, {v.phone || '—'}</p>
          )}
          {q && <div className="between"><span className="body">Доставка<br /><span className="n-meta">розраховано за вагою {kg(q.weightGrams)}</span></span><b className="n-price">{money(q.deliveryCharge)}</b></div>}
        </section>
      )}

      <section className="pad sec stack">
        <h2 className="h2">Оплата</h2>
        <Radio on={effMethod === 'ONLINE'} onClick={() => setMethod('ONLINE')} title="Онлайн">Картка, Apple Pay або Google Pay</Radio>
        {fulfilment === 'PICKUP' ? (
          <Radio on={effMethod === 'CASH_ON_PICKUP'} onClick={() => setMethod('CASH_ON_PICKUP')} title="Готівкою при отриманні">Сплатите, коли заберете замовлення</Radio>
        ) : (
          <Radio on={effMethod === 'CASH_ON_DELIVERY'} onClick={() => setMethod('CASH_ON_DELIVERY')} title="Накладений платіж">
            Зараз онлайн — передоплата за доставку в обидва боки{q ? `, ${money(q.codPrepayment)}` : ''}. Вона зараховується до суми, решту сплатите готівкою на пошті.
          </Radio>
        )}
      </section>

      {q && (
        <section className="pad sec">
          <div className="card">
            <div className="kv"><span>Товари</span><b>{money(q.itemsTotal)}</b></div>
            {fulfilment === 'POST' && <div className="kv"><span>Доставка</span><b>{money(q.deliveryCharge)}</b></div>}
            <div className="kv kv--total"><span>Разом</span><b>{money(q.total)}</b></div>
            {effMethod === 'CASH_ON_DELIVERY' && (
              <>
                <div className="kv"><span>Зараз <span className="n-meta">онлайн</span></span><b>{money(q.codPrepayment)}</b></div>
                <div className="kv"><span>На пошті <span className="n-meta">готівкою</span></span><b>{money(q.total - q.codPrepayment)}</b></div>
              </>
            )}
          </div>
        </section>
      )}

      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <div className="n-actionbar__sum">
            <span className="n-meta">{effMethod === 'CASH_ON_DELIVERY' ? 'Передоплата зараз' : effMethod === 'CASH_ON_PICKUP' ? 'Готівкою при отриманні' : 'Разом'}</span>
            <span className="n-price">{q ? money(effMethod === 'CASH_ON_PICKUP' ? q.total : dueNow) : '…'}</span>
          </div>
          <button className="n-btn n-btn--primary" disabled={busy || !q} onClick={submit}>
            {busy ? <span className="n-spinner" /> : dueNow > 0 ? `Сплатити ${money(dueNow)}` : 'Оформити'}
          </button>
        </div>
      </div>
    </main>
  );
}

// ---------- order view ----------

export interface OrderView {
  token: string;
  number: number;
  status: 'AWAITING_PAYMENT' | 'PLACED' | 'COLLECTED' | 'SENT' | 'RECEIVED' | 'RETURNED' | 'CANCELED';
  fulfilment: Fulfilment;
  postService: Service | null;
  city: string | null;
  branch: string | null;
  recipientName: string | null;
  recipientPhone: string | null;
  customer: { name: string; phone: string; email: string | null };
  paymentMethod: Method;
  itemsTotal: number;
  deliveryCharge: number;
  total: number;
  prepayment: number;
  trackingNumber: string | null;
  createdAt: string;
  placedAt: string | null;
  sentAt: string | null;
  receivedAt: string | null;
  pickupDeadline: string | null;
  holdExpiresAt: string | null;
  pendingPaymentId: string | null;
  canCancel: boolean;
  returnUntil: string | null;
  canReturn: boolean;
  returnBlockedWhy: string | null;
  lines: { id: string; itemId: string; name: string; unitPrice: number; quantity: number; canceledQty: number; returnable: boolean; weightGrams: number; cover: string | null }[];
  refunds: { amount: number; status: string; reason: string; manual: boolean; createdAt: string }[];
  returns: {
    id: string;
    status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'ITEMS_RECEIVED' | 'REFUNDED';
    reason: string;
    comment: string | null;
    rejectionReason: string | null;
    returnMethod: 'POST' | 'IN_PERSON';
    cashRefundMethod: 'CARD_TRANSFER' | 'CASH' | null;
    cardLast4: string | null;
    createdAt: string;
    decidedAt: string | null;
    itemsReceivedAt: string | null;
    refundedAt: string | null;
    lines: { orderLineId: string; quantity: number }[];
    amount: number;
  }[];
}

export const ORDER_STATUS: Record<OrderView['status'], [string, string]> = {
  AWAITING_PAYMENT: ['Очікує оплати', 'warning'],
  PLACED: ['Оформлено', 'brand'],
  COLLECTED: ['Видано', 'success'],
  SENT: ['Надіслано', 'brand'],
  RECEIVED: ['Отримано', 'success'],
  RETURNED: ['Повернено (посилка не отримана)', 'muted'],
  CANCELED: ['Скасовано', 'muted'],
};
export const METHOD_TEXT: Record<Method, string> = { ONLINE: 'Оплачено онлайн', CASH_ON_PICKUP: 'Готівкою при самовивозі', CASH_ON_DELIVERY: 'Накладений платіж' };

export const useOrder = (token?: string) => useQuery({ queryKey: ['order', token], queryFn: () => api.get<OrderView>(`/orders/${token}`) });
const activeLines = (o: OrderView) => o.lines.filter((l) => l.quantity > l.canceledQty);
const qtyText = (name: string, q: number) => (q > 1 ? `${name} × ${q}` : name);

function MoneyCard({ o }: { o: OrderView }) {
  return (
    <div className="card">
      {activeLines(o).map((l) => (
        <div key={l.id} className="kv"><span>{qtyText(l.name, l.quantity - l.canceledQty)}</span><b>{money(l.unitPrice * (l.quantity - l.canceledQty))}</b></div>
      ))}
      {o.fulfilment === 'POST' && <div className="kv"><span>Доставка · {POST_NAMES[o.postService!]}</span><b>{money(o.deliveryCharge)}</b></div>}
      <div className="kv kv--total"><span>Разом</span><b>{money(o.total)}</b></div>
      {o.paymentMethod === 'CASH_ON_DELIVERY' ? (
        <>
          <div className="kv"><span>{o.status === 'AWAITING_PAYMENT' ? 'До сплати онлайн' : 'Сплачено онлайн'}</span><b>{money(o.prepayment)}</b></div>
          <div className="kv"><span>{o.status === 'RECEIVED' ? 'Сплачено на пошті' : 'На пошті готівкою'}</span><b>{money(o.total - o.prepayment)}</b></div>
        </>
      ) : (
        <div className="kv"><span>Оплата</span><span className="n-meta">{o.status === 'AWAITING_PAYMENT' ? 'Очікує оплати' : METHOD_TEXT[o.paymentMethod]}</span></div>
      )}
    </div>
  );
}

/** C-15 */
export function OrderConfirmedPage() {
  const { token } = useParams();
  const q = useOrder(token);
  const [contactOpen, setContactOpen] = useState(false);
  const shop = useShop();
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const o = q.data!;
  return (
    <main className="app">
      <section className="pad center stack" style={{ marginTop: 48, alignItems: 'center' }}>
        <span style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--green-tint)', color: 'var(--green)', display: 'grid', placeItems: 'center' }}><Icon name="check" /></span>
        <span className="n-label">Замовлення №{o.number}</span>
        <h1 className="h1">Замовлення прийнято</h1>
      </section>
      <section className="pad sec"><MoneyCard o={o} /></section>
      <section className="pad sec stack">
        {o.fulfilment === 'POST' ? (
          <div className="info"><Icon name="truck" /><span>{POST_NAMES[o.postService!]}, {o.city}, {o.branch}<br /><span className="n-meta">Номер для відстеження надішле служба доставки</span></span></div>
        ) : (
          <div className="info"><Icon name="pin" /><span>{shop.data?.pickupAddress}<br /><span className="n-meta">Забрати до {o.pickupDeadline ? dayMonth(kyivIso(o.pickupDeadline)) : '—'} включно</span></span></div>
        )}
        {o.customer.email && <div className="info"><Icon name="chat" /><span>Підтвердження надіслано на {o.customer.email}</span></div>}
      </section>
      <section className="pad sec stack">
        <Link className="n-btn n-btn--primary n-btn--block" to={`/o/${token}`}>Переглянути замовлення</Link>
        <Link className="n-btn n-btn--secondary n-btn--block" to="/items">До виробів</Link>
        <button className="n-btn n-btn--ghost" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
      </section>
      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
    </main>
  );
}

/** C-16 order details, with cancel (whole or single items) and the return entry point. */
export function OrderPage() {
  const { token } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useOrder(token);
  const shop = useShop();
  const { run, busy } = useAction();
  const [cancelSel, setCancelSel] = useState<Record<string, number> | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const o = q.data!;
  const [statusText, tone] = ORDER_STATUS[o.status];
  const lines = o.status === 'CANCELED' ? o.lines : activeLines(o);
  const openReturn = o.returns.find((r) => ['REQUESTED', 'APPROVED', 'ITEMS_RECEIVED'].includes(r.status));

  const steps =
    o.fulfilment === 'POST'
      ? [
          { t: 'Оформлено', at: o.placedAt ?? o.createdAt, done: true },
          { t: 'Надіслано', at: o.sentAt, done: !!o.sentAt, extra: o.trackingNumber ? `ТТН ${o.trackingNumber}` : null },
          { t: 'Отримано', at: o.receivedAt, done: !!o.receivedAt },
        ]
      : [
          { t: 'Оформлено', at: o.placedAt ?? o.createdAt, done: true },
          { t: 'Видано', at: o.receivedAt, done: !!o.receivedAt },
        ];

  const doCancel = async () => {
    const all = Object.entries(cancelSel ?? {}).every(([id, n]) => n === (o.lines.find((l) => l.id === id)!.quantity - o.lines.find((l) => l.id === id)!.canceledQty)) && Object.keys(cancelSel ?? {}).length === activeLines(o).length;
    const body = all ? { lines: 'ALL' } : { lines: Object.fromEntries(Object.entries(cancelSel ?? {}).filter(([, n]) => n > 0)) };
    const r = await run(() => api.post(`/orders/${token}/cancel`, body), 'Скасування підтверджено');
    setCancelSel(null);
    if (r) qc.invalidateQueries({ queryKey: ['order', token] });
  };
  const cancelCount = Object.values(cancelSel ?? {}).reduce((s, n) => s + n, 0);

  return (
    <main className="app">
      <TopBar back={true} title="Замовлення" right={<span className={`n-pill n-pill--${tone}`} style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{statusText}</span>} />
      <section className="pad" style={{ marginTop: 8 }}>
        <h1 className="h1">Замовлення №{o.number}</h1>
        <p className="n-meta" style={{ marginTop: 4 }}>{o.fulfilment === 'POST' ? `Доставка поштою · ${POST_NAMES[o.postService!]}, ${o.city}, ${o.branch}` : `Самовивіз · ${shop.data?.pickupAddress ?? ''}`}</p>
      </section>

      {o.status === 'AWAITING_PAYMENT' && o.pendingPaymentId && (
        <section className="pad sec stack">
          <Countdown until={o.holdExpiresAt} text="Товари відкладено для вас ще" />
          <button className="n-btn n-btn--primary n-btn--block" onClick={() => nav(`/pay/${o.pendingPaymentId}`)}>Сплатити</button>
        </section>
      )}

      {o.status !== 'CANCELED' && o.status !== 'AWAITING_PAYMENT' && (
        <section className="pad sec">
          <div className="tl">
            {steps.map((s, i) => {
              const now = !s.done && steps[i - 1]?.done;
              return (
                <div key={s.t} className={`tl__i ${s.done ? 'is-done' : ''} ${now ? 'is-now' : ''}`}>
                  <span className="tl__d">{s.done && <Icon name="check" sm />}</span>
                  <div><p className="title-sm" style={{ margin: 0 }}>{s.t}</p><span className="n-meta">{s.at ? dateTime(s.at) : ''}{s.extra ? ` · ${s.extra}` : ''}</span></div>
                </div>
              );
            })}
          </div>
          {o.fulfilment === 'PICKUP' && o.status === 'PLACED' && o.pickupDeadline && (
            <div className="note note--warn"><Icon name="clock" sm /><span>Заберіть до {dayMonth(kyivIso(o.pickupDeadline))} включно — інакше замовлення скасується.</span></div>
          )}
        </section>
      )}

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>Товари</h2>
        <div className="n-list">
          {lines.map((l) => (
            <div key={l.id} className="n-listrow">
              <Photo src={l.cover} className="n-listrow__thumb" />
              <div className="n-listrow__main">
                <p className="n-listrow__title">{qtyText(l.name, o.status === 'CANCELED' ? l.quantity : l.quantity - l.canceledQty)}</p>
                <span className="n-meta">{l.returnable ? 'Можна повернути' : 'Не підлягає поверненню'}</span>
              </div>
              <span className="n-price" style={{ fontSize: 17 }}>{money(l.unitPrice * (o.status === 'CANCELED' ? l.quantity : l.quantity - l.canceledQty))}</span>
            </div>
          ))}
        </div>
        {o.status === 'SENT' && <p className="n-meta mt-3">Замовлення вже надіслано, тому скасувати його не можна.</p>}
      </section>

      <section className="pad sec"><MoneyCard o={o} /></section>

      {o.refunds.length > 0 && (
        <section className="pad sec stack" style={{ gap: 8 }}>
          {o.refunds.map((r, i) => (
            <div key={i} className={`note ${r.status === 'DONE' || r.status === 'RETURNED_PERSONALLY' ? 'note--ok' : ''}`}><Icon name="card" sm /><span>{r.status === 'DONE' ? `Повернули ${money(r.amount)} на картку` : r.status === 'RETURNED_PERSONALLY' ? `Повернули ${money(r.amount)} особисто` : r.manual || r.status === 'FLAGGED' ? `${money(r.amount)} повернемо особисто` : `Повертаємо ${money(r.amount)} — кошти надійдуть на картку протягом кількох днів`}</span></div>
          ))}
        </section>
      )}

      {o.returns.length > 0 && (
        <section className="pad sec">
          <Link to={`/o/${token}/return`} className="n-listrow">
            <span className="n-call" style={{ background: 'var(--burgundy-tint)', color: 'var(--burgundy)' }}><Icon name="undo" /></span>
            <div className="n-listrow__main"><p className="n-listrow__title">Запит на повернення</p><span className="n-meta">{RETURN_STATUS[o.returns[0].status]}</span></div>
            <Icon name="next" sm />
          </Link>
        </section>
      )}

      <section className="pad sec stack">
        {o.canCancel && (
          <button className="n-btn n-btn--destructive n-btn--block" onClick={() => setCancelSel(Object.fromEntries(activeLines(o).map((l) => [l.id, 0])))}>Скасувати замовлення або товари</button>
        )}
        {o.canReturn && !openReturn && (
          <>
            <Link className="n-btn n-btn--secondary n-btn--block" to={`/o/${token}/return?new=1`}>Повернути товари</Link>
            <p className="n-meta center" style={{ margin: 0 }}>Повернення можливе до {o.returnUntil && dayMonth(o.returnUntil)}</p>
          </>
        )}
        <button className="n-btn n-btn--ghost n-btn--block" onClick={() => setContactOpen(true)}><Icon name="chat" sm /> Зв'язатися з нами</button>
      </section>

      <Sheet
        open={cancelSel !== null}
        onClose={() => setCancelSel(null)}
        title="Що скасувати?"
        footer={<>
          <button className="n-btn n-btn--secondary" onClick={() => setCancelSel(null)}>Залишити</button>
          <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy || cancelCount === 0} onClick={doCancel}>Скасувати</button>
        </>}
      >
        <div className="stack">
          {activeLines(o).map((l) => (
            <div key={l.id} className="between">
              <span className="title-sm">{l.name}<br /><span className="n-meta">{money(l.unitPrice)} · у замовленні {l.quantity - l.canceledQty}</span></span>
              <Stepper value={cancelSel?.[l.id] ?? 0} max={l.quantity - l.canceledQty} onChange={(n) => setCancelSel({ ...cancelSel, [l.id]: n })} label={`Скасувати ${l.name}`} />
            </div>
          ))}
          <button className="n-btn n-btn--ghost n-btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => setCancelSel(Object.fromEntries(activeLines(o).map((l) => [l.id, l.quantity - l.canceledQty])))}>Обрати все</button>
          <div className="note"><Icon name="info" sm /><span>
            {o.paymentMethod === 'ONLINE' ? 'Вартість скасованих товарів повернемо на картку. Якщо скасуєте все — повернемо й доставку; для частини доставку перерахуємо.' :
              o.paymentMethod === 'CASH_ON_DELIVERY' ? 'Якщо скасуєте все — повернемо передоплату. Для частини передоплата зараховується до нової суми.' :
                'Замовлення ще не оплачене — нічого не списано.'}
          </span></div>
        </div>
      </Sheet>
      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} />
    </main>
  );
}

export const RETURN_STATUS: Record<OrderView['returns'][number]['status'], string> = {
  REQUESTED: 'Подано — чекає рішення',
  APPROVED: 'Схвалено — очікуємо на товари',
  REJECTED: 'Відхилено',
  ITEMS_RECEIVED: 'Товари отримано — повертаємо кошти',
  REFUNDED: 'Кошти повернено',
};

export { TextInput };
