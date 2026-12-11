import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Shop } from '../api/hooks';
import { Icon, type IconName } from '../components/Icon';
import { Field, Loading, Sheet, TextInput, TopBar, useAction } from '../components/ui';

interface Cat { id: string; name: string; set: 'COSTUME' | 'ITEM'; count: number }

/** O-15 categories: separate sets for costumes and knick-knacks (BR-09). */
export function CategoriesPage() {
  const qc = useQueryClient();
  const { run, busy } = useAction();
  const [set, setSet] = useState<'COSTUME' | 'ITEM'>('COSTUME');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Cat | null>(null);
  const [rename, setRename] = useState('');
  const [deleting, setDeleting] = useState<Cat | null>(null);
  const q = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => api.get<Cat[]>('/admin/categories') });
  const list = q.data?.filter((c) => c.set === set) ?? [];
  const refresh = () => { qc.invalidateQueries({ queryKey: ['admin'] }); qc.invalidateQueries({ queryKey: ['shop'] }); };
  return (
    <main className="app">
      <TopBar back={true} title="Категорії" />
      <section className="pad" style={{ marginTop: 4 }}>
        <div className="seg" role="tablist">
          <button className={set === 'COSTUME' ? 'is-on' : ''} onClick={() => setSet('COSTUME')}>Костюми</button>
          <button className={set === 'ITEM' ? 'is-on' : ''} onClick={() => setSet('ITEM')}>Вироби</button>
        </div>
      </section>
      <section className="pad sec">
        {q.isLoading ? <Loading /> : (
          <div className="n-list">
            {list.map((c) => (
              <div key={c.id} className="n-listrow">
                <div className="n-listrow__main"><p className="n-listrow__title">{c.name} <span className="n-meta">· {c.count}</span></p></div>
                <button className="n-btn n-btn--ghost n-btn--sm" onClick={() => { setEditing(c); setRename(c.name); }}>Перейменувати</button>
                <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Видалити ${c.name}`} onClick={() => setDeleting(c)}><Icon name="close" sm /></button>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="pad sec stack">
        <Field label="Нова категорія" id="cat-new">
          <TextInput id="cat-new" value={name} onChange={setName} placeholder="Назва категорії" />
        </Field>
        <button className="n-btn n-btn--primary n-btn--block" disabled={busy || !name.trim()} onClick={async () => { if (await run(() => api.post('/admin/categories', { name, set }), 'Категорію додано')) { setName(''); refresh(); } }}>Додати</button>
        <p className="n-meta center">Категорії костюмів і виробів — окремі набори. Одна річ може бути в кількох категоріях.</p>
      </section>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Перейменувати" footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setEditing(null)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1 }} disabled={busy || !rename.trim()} onClick={async () => { if (await run(() => api.put(`/admin/categories/${editing!.id}`, { name: rename }), 'Збережено')) { setEditing(null); refresh(); } }}>Зберегти</button>
      </>}>
        <TextInput value={rename} onChange={setRename} aria-label="Назва категорії" />
      </Sheet>
      <Sheet open={!!deleting} onClose={() => setDeleting(null)} title={`Видалити «${deleting?.name}»?`} footer={<>
        <button className="n-btn n-btn--secondary" onClick={() => setDeleting(null)}>Назад</button>
        <button className="n-btn n-btn--primary" style={{ flex: 1, background: 'var(--error)' }} disabled={busy} onClick={async () => { if (await run(() => api.del(`/admin/categories/${deleting!.id}`), 'Видалено')) { setDeleting(null); refresh(); } }}>Видалити</button>
      </>}>
        <p className="body">{deleting?.count ? `${deleting.count} ${deleting.set === 'COSTUME' ? 'костюмів' : 'виробів'} залишаться без цієї категорії.` : 'У категорії нічого немає.'}</p>
      </Sheet>
    </main>
  );
}

/** O-16 "Ще": links to payments, returns, categories + shop settings (amounts, times, address, contacts). */
export function MorePage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const s = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.get<Omit<Shop, 'today' | 'maxBookingDate' | 'categories'>>('/admin/settings') });
  const today = useQuery({ queryKey: ['admin', 'today'], queryFn: () => api.get<{ alerts: { flaggedRefunds: number; manualRefunds: number }; returnRequests: number }>('/admin/today') });
  const [f, setF] = useState({ costumePrice: '', bookingFee: '', deposit: '', pickupTime: '', returnTime: '', pickupAddress: '', phone: '', viber: '', telegram: '', whatsapp: '', email: '' });
  // delivery charge bands as typed: kilograms and hryvnias
  const [rates, setRates] = useState<{ kg: string; price: string }[]>([]);
  useEffect(() => {
    const d = s.data;
    if (d) setRates(d.deliveryRates.map((r) => ({ kg: String(r.upToGrams / 1000), price: String(r.price / 100) })));
    if (d) setF({ costumePrice: String(d.costumePrice / 100), bookingFee: String(d.bookingFee / 100), deposit: String(d.deposit / 100), pickupTime: d.pickupTime, returnTime: d.returnTime, pickupAddress: d.pickupAddress, ...d.contacts });
  }, [s.data]);
  if (s.isLoading) return <Loading />;
  const n = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  const links: [string, IconName, string, number][] = [
    ['/admin/payments', 'card', 'Оплати і повернення коштів', (today.data?.alerts.flaggedRefunds ?? 0) + (today.data?.alerts.manualRefunds ?? 0)],
    ['/admin/returns', 'undo', 'Запити на повернення', today.data?.returnRequests ?? 0],
    ['/admin/occupancy', 'calendar', 'Зайнятість костюмів', 0],
    ['/admin/categories', 'grid', 'Категорії', 0],
  ];
  const save = async () => {
    const r = await run(() => api.put('/admin/settings', {
      costumePrice: Number(f.costumePrice), bookingFee: Number(f.bookingFee), deposit: Number(f.deposit),
      pickupTime: f.pickupTime, returnTime: f.returnTime, pickupAddress: f.pickupAddress,
      deliveryRates: rates.map((r) => ({ upToGrams: Math.round(Number(r.kg.replace(',', '.')) * 1000), price: Math.round(Number(r.price) * 100) })),
      contacts: { phone: f.phone, viber: f.viber, telegram: f.telegram, whatsapp: f.whatsapp, email: f.email },
    }), 'Збережено');
    if (r) { qc.invalidateQueries({ queryKey: ['admin'] }); qc.invalidateQueries({ queryKey: ['shop'] }); }
  };
  return (
    <main className="app">
      <TopBar title="Ще" />
      <section className="pad sec n-list">
        {links.map(([to, icon, t, badge]) => (
          <Link key={to} to={to} className="n-listrow">
            <span className="n-call" style={{ background: 'var(--burgundy-tint)', color: 'var(--burgundy)' }}><Icon name={icon} /></span>
            <div className="n-listrow__main"><p className="n-listrow__title">{t}</p></div>
            {badge > 0 && <span className="n-pill n-pill--danger">{badge}</span>}
            <Icon name="next" sm />
          </Link>
        ))}
      </section>

      <section className="pad sec">
        <div className="card stack">
          <div><h2 className="h2">Ціни оренди</h2><p className="n-meta" style={{ margin: '4px 0 0' }}>Однакові для всіх костюмів</p></div>
          <Field label="Повна вартість оренди" id="s-p"><TextInput id="s-p" inputMode="numeric" value={f.costumePrice} onChange={(v) => setF({ ...f, costumePrice: n(v) })} suffix={<span className="n-meta">₴</span>} /></Field>
          <Field label="Плата за бронювання" id="s-f"><TextInput id="s-f" inputMode="numeric" value={f.bookingFee} onChange={(v) => setF({ ...f, bookingFee: n(v) })} suffix={<span className="n-meta">₴</span>} /></Field>
          <Field label="Застава" id="s-d"><TextInput id="s-d" inputMode="numeric" value={f.deposit} onChange={(v) => setF({ ...f, deposit: n(v) })} suffix={<span className="n-meta">₴</span>} /></Field>
          <div className="note"><Icon name="info" sm /><span>Застосовується лише до нових бронювань</span></div>
        </div>
      </section>

      <section className="pad sec">
        <div className="card stack">
          <h2 className="h2">Видача і повернення</h2>
          <div className="grid2">
            <Field label="Забрати після" id="s-pt"><TextInput id="s-pt" type="time" value={f.pickupTime} onChange={(pickupTime) => setF({ ...f, pickupTime })} /></Field>
            <Field label="Повернути до" id="s-rt" hint="наступного дня"><TextInput id="s-rt" type="time" value={f.returnTime} onChange={(returnTime) => setF({ ...f, returnTime })} /></Field>
          </div>
          <Field label="Адреса видачі" id="s-a"><TextInput id="s-a" value={f.pickupAddress} onChange={(pickupAddress) => setF({ ...f, pickupAddress })} /></Field>
          <div className="note"><Icon name="info" sm /><span>Клієнтам із наявними бронюваннями повідомлення не надсилається</span></div>
        </div>
      </section>

      <section className="pad sec">
        <div className="card stack">
          <div><h2 className="h2">Доставка Новою поштою</h2><p className="n-meta" style={{ margin: '4px 0 0' }}>Скільки клієнт платить за посилку залежно від ваги. Ви відправляєте самі</p></div>
          {rates.map((r, i) => (
            <div key={i} className="stack" style={{ gap: 4 }}>
            <div className="grid2" style={{ alignItems: 'end' }}>
              <Field label={i === 0 ? 'Вага до' : ''} id={`r-kg-${i}`}><TextInput id={`r-kg-${i}`} inputMode="decimal" value={r.kg} onChange={(kg) => setRates(rates.map((x, j) => (j === i ? { ...x, kg: kg.replace(/[^\d.,]/g, '').slice(0, 5) } : x)))} suffix={<span className="n-meta">кг</span>} /></Field>
              <Field label={i === 0 ? 'Вартість' : ''} id={`r-p-${i}`}><TextInput id={`r-p-${i}`} inputMode="numeric" value={r.price} onChange={(price) => setRates(rates.map((x, j) => (j === i ? { ...x, price: n(price) } : x)))} suffix={<span className="n-meta">₴</span>} /></Field>
            </div>
            {i < rates.length - 1 && <button type="button" className="n-btn n-btn--ghost n-btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => setRates(rates.filter((_, j) => j !== i))}>Прибрати цей тариф</button>}
            </div>
          ))}
          <div className="row">
            <button type="button" className="n-btn n-btn--secondary n-btn--sm" onClick={() => setRates([...rates.slice(0, -1), { kg: '', price: '' }, ...rates.slice(-1)])}>Додати тариф</button>
          </div>
          <div className="note"><Icon name="info" sm /><span>Останній тариф — до 30 кг, важчі посилки не приймаються. Застосовується до нових замовлень</span></div>
        </div>
      </section>

      <section className="pad sec">
        <div className="card stack">
          <div><h2 className="h2">Контакти для клієнтів</h2><p className="n-meta" style={{ margin: '4px 0 0' }}>У вікні «Зв'язатися з нами»</p></div>
          <Field label="Телефон" id="s-ph"><TextInput id="s-ph" type="tel" value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Field>
          <Field label="Viber" id="s-vb"><TextInput id="s-vb" type="tel" value={f.viber} onChange={(viber) => setF({ ...f, viber })} /></Field>
          <Field label="Telegram" id="s-tg"><TextInput id="s-tg" value={f.telegram} onChange={(telegram) => setF({ ...f, telegram })} placeholder="нікнейм" /></Field>
          <Field label="WhatsApp" id="s-wa"><TextInput id="s-wa" type="tel" value={f.whatsapp} onChange={(whatsapp) => setF({ ...f, whatsapp })} /></Field>
          <Field label="Email" id="s-em"><TextInput id="s-em" type="email" value={f.email} onChange={(email) => setF({ ...f, email })} /></Field>
        </div>
      </section>

      <section className="pad sec stack">
        <button className="n-btn n-btn--primary n-btn--owner n-btn--block" disabled={busy} onClick={save}>Зберегти</button>
        <button className="n-btn n-btn--ghost" onClick={async () => { await api.post('/auth/logout'); qc.clear(); nav('/', { replace: true }); }}>Вийти</button>
        <button className="n-btn n-btn--ghost" onClick={async () => { if (await run(() => api.post('/admin/sign-out-everywhere'), 'Ви вийшли на всіх пристроях')) { qc.clear(); nav('/', { replace: true }); } }}>Вийти на всіх пристроях</button>
      </section>
    </main>
  );
}
