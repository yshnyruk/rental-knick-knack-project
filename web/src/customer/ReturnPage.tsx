import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import { useShop } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Check, Field, Loading, Radio, Stepper, TextInput, TopBar, useToast } from '../components/ui';
import { GuestError } from './ContactSheet';
import { POST_NAMES, dayMonth, kyivIso, money } from '../lib/format';
import type { OrderView } from './OrderPages';

interface ReturnInfo {
  eligibility: { ok: boolean; why?: string; until?: string; quantities?: Record<string, number> };
  order: OrderView;
}

const REASONS: [string, string][] = [['DID_NOT_FIT', 'Не підійшло'], ['DAMAGED', 'Пошкоджено'], ['NOT_AS_DESCRIBED', 'Не відповідає опису'], ['OTHER', 'Інше']];
const BLOCKED: Record<string, string> = {
  not_received: 'Повернення можливе після отримання замовлення.',
  expired: '14 днів з отримання минули — повернення недоступне.',
  open_request: 'Запит на повернення вже подано — дочекайтеся рішення.',
  nothing_returnable: 'У замовленні немає товарів, які можна повернути.',
};

/** C-17 return request and its statuses. */
export function ReturnPage() {
  const { token } = useParams();
  const [sp] = useSearchParams();
  const q = useQuery({ queryKey: ['return', token], queryFn: () => api.get<ReturnInfo>(`/orders/${token}/return`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <GuestError error={q.error} />;
  const { eligibility, order } = q.data!;
  const latest = order.returns[0];
  const showForm = eligibility.ok && (sp.get('new') === '1' || !latest || latest.status === 'REJECTED' && sp.get('new') === '1');
  if (showForm) return <ReturnForm info={q.data!} />;
  if (latest) return <ReturnStatus order={order} canNew={eligibility.ok} />;
  return (
    <main className="app">
      <TopBar back={`/o/${token}`} title="Повернення" />
      <section className="pad sec"><div className="note note--warn"><Icon name="lock" sm /><span>{BLOCKED[eligibility.why ?? ''] ?? 'Повернення недоступне.'}</span></div></section>
    </main>
  );
}

function ReturnStatus({ order, canNew }: { order: OrderView; canNew: boolean }) {
  const shop = useShop();
  const r = order.returns[0];
  const lineName = (id: string) => order.lines.find((l) => l.id === id)?.name ?? '';
  const items = r.lines.map((l) => (l.quantity > 1 ? `${lineName(l.orderLineId)} × ${l.quantity}` : lineName(l.orderLineId))).join(', ');
  const steps = [
    { t: 'Подано', at: r.createdAt, done: true },
    { t: 'Схвалено', at: r.decidedAt, done: ['APPROVED', 'ITEMS_RECEIVED', 'REFUNDED'].includes(r.status) },
    { t: 'Товари отримано', at: r.itemsReceivedAt, done: ['ITEMS_RECEIVED', 'REFUNDED'].includes(r.status), hint: r.status === 'APPROVED' ? 'Очікуємо на товари' : null },
    { t: 'Кошти повернено', at: r.refundedAt, done: r.status === 'REFUNDED', hint: r.status !== 'REFUNDED' ? 'Одразу після отримання' : null },
  ];
  return (
    <main className="app">
      <TopBar back={`/o/${order.token}`} title="Повернення" right={<span className={`n-pill n-pill--${r.status === 'REJECTED' ? 'danger' : r.status === 'REFUNDED' ? 'success' : 'brand'}`}>{r.status === 'REJECTED' ? 'Відхилено' : r.status === 'REFUNDED' ? 'Кошти повернено' : 'В роботі'}</span>} />
      <section className="pad" style={{ marginTop: 8 }}>
        <span className="n-label">Замовлення №{order.number}</span>
        <h1 className="h1" style={{ marginTop: 6 }}>{r.status === 'REJECTED' ? 'Запит відхилено' : r.status === 'REFUNDED' ? `Повернули ${money(r.amount)}` : r.status === 'REQUESTED' ? 'Запит подано' : 'Запит схвалено'}</h1>
        <p className="n-meta" style={{ marginTop: 4 }}>{items} · {money(r.amount)}</p>
      </section>

      {r.status === 'REJECTED' ? (
        <section className="pad sec stack">
          <div className="card"><p className="n-label" style={{ margin: '0 0 6px' }}>Причина</p><p className="body">{r.rejectionReason}</p></div>
          {canNew && <Link className="n-btn n-btn--primary n-btn--block" to={`/o/${order.token}/return?new=1`}>Надіслати новий запит</Link>}
        </section>
      ) : (
        <>
          <section className="pad sec">
            <div className="tl">
              {steps.map((s, i) => (
                <div key={s.t} className={`tl__i ${s.done ? 'is-done' : ''} ${!s.done && steps[i - 1]?.done ? 'is-now' : ''}`}>
                  <span className="tl__d">{s.done && <Icon name="check" sm />}</span>
                  <div><p className="title-sm" style={{ margin: 0 }}>{s.t}</p><span className="n-meta">{s.at ? dayMonth(kyivIso(s.at)) : s.hint ?? ''}</span></div>
                </div>
              ))}
            </div>
          </section>
          {r.status === 'APPROVED' && (
            <section className="pad sec">
              <div className="card stack">
                <p className="n-label" style={{ margin: 0 }}>Як повернути</p>
                <div className="info"><Icon name="truck" /><span>Надішліть поштою за свій рахунок<br /><span className="n-meta">Отримувач: {shop.data?.shopName}, {shop.data?.contacts.phone}</span></span></div>
                <div className="info"><Icon name="pin" /><span>Або принесіть за адресою<br /><span className="n-meta">{shop.data?.pickupAddress}</span></span></div>
              </div>
            </section>
          )}
          {r.status === 'REFUNDED' && (
            <section className="pad sec"><div className="note note--ok"><Icon name="card" sm /><span>Товари отримано {r.itemsReceivedAt && dayMonth(kyivIso(r.itemsReceivedAt))} · {order.paymentMethod === 'ONLINE' ? 'кошти на вашій картці' : 'кошти повернено особисто'}</span></div></section>
          )}
          <section className="pad sec"><p className="n-meta">Вартість доставки не повертається.</p></section>
        </>
      )}
    </main>
  );
}

function ReturnForm({ info }: { info: ReturnInfo }) {
  const { order: o, eligibility } = info;
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const shop = useShop();
  const fileRef = useRef<HTMLInputElement>(null);
  const q = eligibility.quantities ?? {};
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(q).filter(([, n]) => n > 0).map(([id, n]) => [id, n])));
  const [reason, setReason] = useState('DID_NOT_FIT');
  const [comment, setComment] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [how, setHow] = useState<'POST' | 'IN_PERSON'>('POST');
  const [service, setService] = useState<'NOVA_POST' | 'UKRPOSHTA' | 'MEEST'>('NOVA_POST');
  const [refund, setRefund] = useState<'CARD_TRANSFER' | 'CASH'>('CARD_TRANSFER');
  const [card, setCard] = useState('');
  const [ack, setAck] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const cashPaid = o.paymentMethod !== 'ONLINE';
  const amount = o.lines.reduce((s, l) => s + (qty[l.id] ?? 0) * l.unitPrice, 0);
  const effRefund = how === 'POST' ? 'CARD_TRANSFER' : refund;

  const upload = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    try {
      for (const f of Array.from(files).slice(0, 6 - photos.length)) {
        const fd = new FormData();
        fd.append('file', f);
        const r = await api.post<{ path: string }>(`/orders/${o.token}/return-photos`, fd);
        setPhotos((p) => [...p, r.path]);
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Не вдалося завантажити фото', true);
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (amount === 0) e.lines = 'Оберіть, що повертаєте';
    if (cashPaid && effRefund === 'CARD_TRANSFER' && card.replace(/\D/g, '').length < 16) e.cardNumber = 'Перевірте номер картки';
    if (!ack) e.ack = 'Підтвердіть умови повернення';
    setErrors(e);
    if (Object.keys(e).length) return toast(Object.values(e)[0], true);
    setBusy(true);
    try {
      await api.post(`/orders/${o.token}/returns`, {
        lines: Object.entries(qty).map(([orderLineId, quantity]) => ({ orderLineId, quantity })),
        reason,
        comment: comment || undefined,
        photoPaths: photos,
        returnMethod: how,
        postService: how === 'POST' ? service : null,
        cashRefundMethod: cashPaid ? effRefund : null,
        cardNumber: cashPaid && effRefund === 'CARD_TRANSFER' ? card : null,
      });
      toast('Запит надіслано');
      await qc.invalidateQueries({ queryKey: ['return', o.token] });
      await qc.invalidateQueries({ queryKey: ['order', o.token] });
      nav(`/o/${o.token}/return`, { replace: true });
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
    <main className="app" style={{ paddingBottom: 48 }}>
      <TopBar back={`/o/${o.token}`} title="Повернення" />
      <section className="pad" style={{ marginTop: 8 }}>
        <span className="n-label">Замовлення №{o.number}</span>
        <h1 className="h1" style={{ marginTop: 6 }}>Запит на повернення</h1>
        <p className="n-meta" style={{ marginTop: 4 }}>Отримано {o.receivedAt && dayMonth(kyivIso(o.receivedAt))} · повернути можна до {eligibility.until && dayMonth(eligibility.until)}</p>
      </section>

      <section className="pad sec">
        <h2 className="h2" style={{ marginBottom: 12 }}>1. Що повертаєте?</h2>
        <div className="n-list">
          {o.lines.filter((l) => l.quantity > l.canceledQty).map((l) => {
            const max = q[l.id] ?? 0;
            return (
              <div key={l.id} className="n-listrow" style={max === 0 ? { opacity: 0.55 } : undefined}>
                <div className="n-listrow__main">
                  <p className="n-listrow__title">{l.name}</p>
                  <span className="n-meta">{!l.returnable ? 'Не підлягає поверненню' : max === 0 ? 'Уже в іншому запиті' : `Отримано ${l.quantity - l.canceledQty} · ${money(l.unitPrice)}`}</span>
                </div>
                {max > 0 && <Stepper value={qty[l.id] ?? 0} max={max} onChange={(n) => setQty({ ...qty, [l.id]: n })} label={`Повернути ${l.name}`} />}
              </div>
            );
          })}
        </div>
      </section>

      <section className="pad sec stack">
        <h2 className="h2">2. Причина повернення</h2>
        <div className="n-row-h">{REASONS.map(([k, t]) => <button key={k} className={`n-chip n-glass ${reason === k ? 'n-chip--selected' : ''}`} onClick={() => setReason(k)}>{t}</button>)}</div>
        <Field label="Коментар" optional id="r-comment">
          <div className="n-input n-input--area"><textarea id="r-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value.slice(0, 1000))} placeholder="Що саме не так" /></div>
        </Field>
        <div className="n-field">
          <span className="n-field__label">Фото <i>(необов'язково, до 6)</i></span>
          <div className="n-row-h">
            {photos.map((p) => (
              <div key={p} className="photo ph-slot" style={{ width: 72 }}>
                <img src={p} alt="" />
                <button className="n-badge n-glass" style={{ right: 4, top: 4, pointerEvents: 'auto', border: 0, cursor: 'pointer', padding: '0 6px' }} aria-label="Прибрати фото" onClick={() => setPhotos(photos.filter((x) => x !== p))}><Icon name="close" sm /></button>
              </div>
            ))}
            {photos.length < 6 && (
              <button className="ph-add" style={{ width: 72, cursor: 'pointer' }} onClick={() => fileRef.current?.click()} disabled={uploading} aria-label="Додати фото">
                {uploading ? <span className="n-spinner" /> : <Icon name="camera" />}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          <span className="n-field__hint">Допоможуть швидше розглянути запит, особливо якщо товар пошкоджено</span>
        </div>
      </section>

      <section className="pad sec stack">
        <h2 className="h2">3. Як повернете товари?</h2>
        <Radio on={how === 'POST'} onClick={() => setHow('POST')} title="Надішлю поштою">За свій рахунок · номер відстеження додасте після відправлення</Radio>
        {how === 'POST' && <div className="n-row-h">{(Object.keys(POST_NAMES) as (keyof typeof POST_NAMES)[]).map((s) => <button key={s} className={`n-chip n-glass ${service === s ? 'n-chip--selected' : ''}`} onClick={() => setService(s as typeof service)}>{POST_NAMES[s]}</button>)}</div>}
        <Radio on={how === 'IN_PERSON'} onClick={() => setHow('IN_PERSON')} title="Принесу особисто">{shop.data?.pickupAddress}</Radio>
      </section>

      <section className="pad sec stack">
        <h2 className="h2">4. Як повернути кошти?</h2>
        {cashPaid ? (
          <>
            <p className="n-meta" style={{ margin: 0 }}>Замовлення оплачено {o.paymentMethod === 'CASH_ON_DELIVERY' ? 'накладеним платежем' : 'готівкою'}, тому кошти повернемо особисто.</p>
            <Radio on={effRefund === 'CARD_TRANSFER'} onClick={() => setRefund('CARD_TRANSFER')} title="Переказом на картку" />
            {effRefund === 'CARD_TRANSFER' && (
              <Field label="Номер картки" id="r-card" error={errors.cardNumber} hint="Зберігаємо зашифровано й видаляємо, щойно повернемо кошти">
                <TextInput id="r-card" icon="card" inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" value={card} error={!!errors.cardNumber} onChange={(x) => setCard(x.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 '))} />
              </Field>
            )}
            <Radio on={effRefund === 'CASH'} onClick={() => setRefund('CASH')} title="Готівкою" disabled={how === 'POST'}>Якщо принесете товари особисто</Radio>
          </>
        ) : (
          <div className="note"><Icon name="card" sm /><span>Повернемо на картку, якою ви платили, одразу після отримання товарів.</span></div>
        )}
      </section>

      <section className="pad sec">
        <div className="card">
          <div className="kv"><span>Товари</span><b>{money(amount)}</b></div>
          <div className="kv"><span>Доставка</span><span className="n-meta">не повертається</span></div>
          <div className="kv kv--total"><span>Повернемо після отримання</span><b>{money(amount)}</b></div>
        </div>
      </section>

      <section className="pad sec stack">
        <button type="button" className="row" style={{ all: 'unset', display: 'flex', gap: 12, cursor: 'pointer', alignItems: 'flex-start' }} onClick={() => setAck(!ack)} aria-pressed={ack}>
          <Check on={ack} />
          <span className="n-meta" style={errors.ack && !ack ? { color: 'var(--error)' } : undefined}>Розумію, що вартість доставки не повертається, а кошти повернуть після отримання товарів</span>
        </button>
        <button className="n-btn n-btn--primary n-btn--block" disabled={busy || amount === 0} onClick={submit}>{busy ? <span className="n-spinner" /> : 'Надіслати запит'}</button>
      </section>
    </main>
  );
}
