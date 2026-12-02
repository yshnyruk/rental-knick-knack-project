import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { useShop, type Item } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Loading, Photo, Sheet, Stepper, TopBar, useToast } from '../components/ui';
import { money } from '../lib/format';
import { cart, setQty } from '../lib/store';
import { tileSize } from './tiles';

function CartButton() {
  const c = cart.use();
  const nav = useNavigate();
  const n = Object.values(c.lines).reduce((s, q) => s + q, 0);
  return (
    <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Кошик: ${n}`} style={{ position: 'relative' }} onClick={() => nav('/cart')}>
      <Icon name="bag" />
      {n > 0 && <span style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--burgundy)', color: 'var(--on-burgundy)', font: '700 11px/18px var(--font-sans)', textAlign: 'center' }}>{n}</span>}
    </button>
  );
}

/** C-11 knick-knack list + filters & sort sheet. */
export function ItemsPage() {
  const [sp, setSp] = useSearchParams();
  const shop = useShop();
  const toast = useToast();
  const c = cart.use();
  const [open, setOpen] = useState(false);
  const f = {
    category: sp.get('category') ?? '',
    minPrice: sp.get('minPrice') ?? '',
    maxPrice: sp.get('maxPrice') ?? '',
    inStock: sp.get('inStock') ?? '',
    returnable: sp.get('returnable') ?? '',
    sort: sp.get('sort') ?? '',
  };
  const q = useQuery({
    queryKey: ['items', f],
    queryFn: () =>
      api.get<{ items: Item[] }>(
        `/items${qs({ ...f, minPrice: f.minPrice ? Number(f.minPrice) * 100 : '', maxPrice: f.maxPrice ? Number(f.maxPrice) * 100 : '' })}`,
      ),
  });
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setSp(next, { replace: true });
  };
  const cats = shop.data?.categories.filter((x) => x.set === 'ITEM') ?? [];
  const active = [f.minPrice, f.maxPrice, f.inStock, f.returnable, f.sort].filter(Boolean).length;

  const add = (i: Item) => {
    const cur = c.lines[i.id] ?? 0;
    if (cur >= i.stock) return toast(`Більше «${i.name}» немає в наявності`, true);
    setQty(i.id, cur + 1);
    toast(`«${i.name}» у кошику`);
  };

  return (
    <main className="app app--wide" style={{ position: 'relative' }}>
      <div className="fx" aria-hidden="true" />
      <header className="n-topbar n-glass" style={{ position: 'relative' }}>
        <span className="n-wordmark">НАЗВА</span>
        <CartButton />
      </header>
      <section className="pad" style={{ position: 'relative', marginTop: 28 }}>
        <span className="n-label n-label--craft">Ручна робота</span>
        <h1 className="h-hero" style={{ marginTop: 8 }}>Вироби з теплом</h1>
        <p className="h-hero-i">свічки, кераміка, декор</p>
      </section>
      <div className="pad row" style={{ position: 'relative', marginTop: 20 }}>
        <Link to="/search" className="n-input n-search n-glass" style={{ textDecoration: 'none', flex: 1, minWidth: 0 }}>
          <Icon name="search" style={{ color: 'var(--rose)' }} />
          <span className="ph">Костюм або виріб</span>
        </Link>
        <button className="n-chip n-glass" aria-label="Фільтри і сортування" onClick={() => setOpen(true)} style={{ width: 48, height: 48, padding: 0, justifyContent: 'center', position: 'relative', flex: 'none' }}>
          <Icon name="filter" />
          {active > 0 && <span style={{ position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4, background: 'var(--burgundy)' }} />}
        </button>
      </div>
      <div className="hscroll" style={{ marginTop: 14 }}>
        <button className={`n-chip n-glass ${!f.category ? 'n-chip--selected' : ''}`} onClick={() => update({ category: '' })}>Усі</button>
        {cats.map((x) => (
          <button key={x.id} className={`n-chip n-glass ${f.category === x.id ? 'n-chip--selected' : ''}`} onClick={() => update({ category: x.id })}>{x.name}</button>
        ))}
      </div>
      <div style={{ marginTop: 16 }}>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data!.items.length === 0 ? (
          <div className="pad"><Empty title="Нічого не знайшли" body="Жоден виріб не підходить під фільтри." action={<button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setSp({})}>Скинути фільтри</button>} /></div>
        ) : (
          <div className="n-bento pad">
            {q.data!.items.map((i, idx) => <ItemTile key={i.id} item={i} i={idx} onAdd={() => add(i)} />)}
          </div>
        )}
      </div>
      <ItemFilters open={open} onClose={() => setOpen(false)} values={f} cats={cats} onApply={(v) => { update(v); setOpen(false); }} />
    </main>
  );
}

function ItemTile({ item, i, onAdd }: { item: Item; i: number; onAdd: () => void }) {
  const size = tileSize(i);
  const sold = item.stock <= 0;
  return (
    <article className={`n-tile ${size} ${sold ? 'is-soldout' : ''}`} style={{ position: 'relative' }}>
      <Link to={`/items/${item.id}`} className="link-reset" style={{ display: 'contents' }}>
        <Photo src={item.photos[0]?.url} className="n-tile__photo" alt2={i % 2 === 0}>
          {sold && <span className="n-badge n-glass" style={{ left: 10, top: 10 }}>Розпродано</span>}
        </Photo>
      </Link>
      <div className="n-tile__body">
        <Link to={`/items/${item.id}`} className="link-reset"><h2 className="n-tile__name">{item.name}</h2></Link>
        {size && <p className="n-tile__line">{item.description}</p>}
        <div className="n-tile__foot">
          <span className="n-price">{money(item.price)}{item.unit && <small>/ {item.unit}</small>}</span>
          <button className="n-add" aria-label={`Додати ${item.name} у кошик`} disabled={sold} onClick={onAdd}><Icon name="plus" sm /></button>
        </div>
      </div>
    </article>
  );
}

function ItemFilters({ open, onClose, values, cats, onApply }: { open: boolean; onClose: () => void; values: Record<string, string>; cats: { id: string; name: string }[]; onApply: (v: Record<string, string>) => void }) {
  const [v, setV] = useState(values);
  const [prev, setPrev] = useState(open);
  if (open !== prev) { setPrev(open); if (open) setV(values); }
  const sorts: [string, string][] = [['', 'За замовчуванням'], ['price_asc', 'Ціна: від дешевших'], ['price_desc', 'Ціна: від дорожчих']];
  const num = (s: string) => s.replace(/\D/g, '').slice(0, 6);
  return (
    <Sheet open={open} onClose={onClose} title="Фільтри і сортування" footer={<>
      <button className="n-btn n-btn--secondary" onClick={() => onApply({ category: '', minPrice: '', maxPrice: '', inStock: '', returnable: '', sort: '' })}>Скинути</button>
      <button className="n-btn n-btn--primary" style={{ flex: 1 }} onClick={() => onApply(v)}>Показати</button>
    </>}>
      <p className="n-label" style={{ margin: '0 0 10px' }}>Категорії</p>
      <div className="n-row-h">
        {cats.map((c) => <button key={c.id} className={`n-chip n-glass ${v.category === c.id ? 'n-chip--selected' : ''}`} onClick={() => setV({ ...v, category: v.category === c.id ? '' : c.id })}>{c.name}</button>)}
      </div>
      <p className="n-label" style={{ margin: '24px 0 10px' }}>Ціна</p>
      <div className="grid2">
        <div className="n-input"><span className="n-meta">від</span><input inputMode="numeric" aria-label="Ціна від" value={v.minPrice} onChange={(e) => setV({ ...v, minPrice: num(e.target.value) })} /><span className="n-meta">₴</span></div>
        <div className="n-input"><span className="n-meta">до</span><input inputMode="numeric" aria-label="Ціна до" value={v.maxPrice} onChange={(e) => setV({ ...v, maxPrice: num(e.target.value) })} /><span className="n-meta">₴</span></div>
      </div>
      <div className="mt-4">
        <div className="row-set"><span>Лише в наявності</span><button type="button" role="switch" aria-checked={!!v.inStock} className={`toggle ${v.inStock ? 'is-on' : ''}`} onClick={() => setV({ ...v, inStock: v.inStock ? '' : '1' })} /></div>
        <div className="row-set"><span>Можна повернути</span><button type="button" role="switch" aria-checked={!!v.returnable} className={`toggle ${v.returnable ? 'is-on' : ''}`} onClick={() => setV({ ...v, returnable: v.returnable ? '' : '1' })} /></div>
      </div>
      <p className="n-label" style={{ margin: '20px 0 10px' }}>Сортування</p>
      <div className="stack" style={{ gap: 8 }}>
        {sorts.map(([k, label]) => <button key={k} type="button" className={`radio ${v.sort === k ? 'is-on' : ''}`} onClick={() => setV({ ...v, sort: k })} style={{ padding: 12 }}><span className="radio__dot" /><span className="radio__t">{label}</span></button>)}
      </div>
      <p className="n-meta mt-3">Товари в наявності завжди показуємо першими.</p>
    </Sheet>
  );
}

/** C-12 item page. */
export function ItemPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const c = cart.use();
  const toast = useToast();
  const [slide, setSlide] = useState(0);
  const q = useQuery({ queryKey: ['item', id], queryFn: () => api.get<Item>(`/items/${id}`) });
  const [qty, setQ] = useState(1);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const i = q.data!;
  const inCart = c.lines[i.id] ?? 0;
  const left = i.stock - inCart;
  const photos = i.photos.length ? i.photos : [{ id: 'ph', url: '' }];
  return (
    <main className="app app--bar">
      <div style={{ height: 400, position: 'relative' }}>
        <div className="carousel" onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
          {photos.map((p, k) => <Photo key={p.id} src={p.url || null} alt={`${i.name}, фото ${k + 1}`} alt2={k % 2 === 0} />)}
        </div>
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 }}>
          <TopBar back={true} title={<span className="n-wordmark" style={{ fontSize: 18 }}>НАЗВА</span>} right={<CartButton />} />
        </div>
        {photos.length > 1 && <span className="n-badge n-glass" style={{ right: 16, bottom: 20 }}>{slide + 1} / {photos.length}</span>}
      </div>
      <section className="pad stack" style={{ marginTop: 20, gap: 8 }}>
        <span className="n-label n-label--craft">Ручна робота</span>
        <h1 className="h1">{i.name}</h1>
        <p className="n-price" style={{ fontSize: 32, lineHeight: '36px' }}>{money(i.price)}{i.unit && <small>/ {i.unit}</small>}</p>
        <div className="n-row-h">
          {i.stock > 0 ? <span className="n-pill n-pill--success">В наявності · {i.stock} шт</span> : <span className="n-pill n-pill--muted">Розпродано</span>}
          <span className={`n-pill ${i.returnable ? 'n-pill--neutral' : 'n-pill--muted'}`}>{i.returnable ? 'Можна повернути за 14 днів' : 'Не підлягає поверненню'}</span>
        </div>
        {i.description && <p className="body" style={{ marginTop: 6 }}>{i.description}</p>}
      </section>
      <section className="pad sec stack">
        <div className="info"><Icon name="pin" /><span>Самовивіз протягом 3 днів або доставка поштою по Україні</span></div>
        <div className="info"><Icon name="card" /><span>Онлайн, готівкою при самовивозі або накладеним платежем</span></div>
      </section>
      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          {left > 0 ? (
            <>
              <Stepper value={Math.min(qty, left)} min={1} max={left} onChange={setQ} label="Кількість" />
              <button className="n-btn n-btn--primary" style={{ flex: 1 }} onClick={() => { setQty(i.id, inCart + Math.min(qty, left)); toast('Додано в кошик'); setQ(1); }}>
                Додати · {money(i.price * Math.min(qty, left))}
              </button>
            </>
          ) : inCart > 0 ? (
            <button className="n-btn n-btn--secondary n-btn--block" onClick={() => nav('/cart')}><Icon name="check" sm /> У кошику · {inCart} шт</button>
          ) : (
            <button className="n-btn n-btn--primary n-btn--block" disabled>Розпродано</button>
          )}
        </div>
      </div>
    </main>
  );
}

export function useCartItems() {
  const c = cart.use();
  const ids = Object.keys(c.lines);
  const qs_ = useQueries({ queries: ids.map((id) => ({ queryKey: ['item', id], queryFn: () => api.get<Item>(`/items/${id}`), retry: false })) });
  return {
    loading: qs_.some((q) => q.isLoading),
    lines: ids.map((id, k) => ({ id, qty: c.lines[id], item: qs_[k].data, gone: !!qs_[k].error })),
  };
}

/** C-13 cart. */
export function CartPage() {
  const nav = useNavigate();
  const { loading, lines } = useCartItems();
  if (loading) return <Loading />;
  const valid = lines.filter((l) => l.item && l.item.stock > 0);
  const total = valid.reduce((s, l) => s + l.item!.price * Math.min(l.qty, l.item!.stock), 0);
  if (lines.length === 0) {
    return (
      <main className="app">
        <TopBar back="/items" title="Кошик" />
        <div className="pad mt-6"><Empty icon="bag" title="Кошик порожній" body="Додайте свічки, кераміку чи в'язаний декор." action={<button className="n-btn n-btn--primary n-btn--sm" onClick={() => nav('/items')}>До виробів</button>} /></div>
      </main>
    );
  }
  return (
    <main className="app app--bar">
      <TopBar back="/items" title="Кошик" />
      <section className="pad sec n-list" style={{ marginTop: 8 }}>
        {lines.map((l) => {
          if (!l.item) return (
            <div key={l.id} className="n-listrow"><div className="n-listrow__main"><p className="n-listrow__title">Виріб більше недоступний</p></div><button className="n-btn n-btn--ghost n-btn--icon" aria-label="Прибрати" onClick={() => setQty(l.id, 0)}><Icon name="close" /></button></div>
          );
          const i = l.item;
          const short = l.qty > i.stock;
          return (
            <div key={l.id} className="n-listrow" style={{ flexWrap: 'wrap' }}>
              <Photo src={i.photos[0]?.url} className="n-listrow__thumb" />
              <div className="n-listrow__main">
                <p className="n-listrow__title">{i.name}</p>
                <span className="n-meta">{money(i.price)}{i.unit && ` / ${i.unit}`}</span>
                {i.stock === 0 ? <span className="n-pill n-pill--muted" style={{ alignSelf: 'flex-start' }}>Розпродано</span> : short && <span className="n-pill n-pill--warning" style={{ alignSelf: 'flex-start' }}>Залишилось {i.stock} шт</span>}
              </div>
              <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Прибрати ${i.name}`} onClick={() => setQty(i.id, 0)}><Icon name="close" /></button>
              {i.stock > 0 && (
                <div className="between" style={{ width: '100%' }}>
                  <Stepper value={Math.min(l.qty, i.stock)} min={1} max={i.stock} onChange={(n) => setQty(i.id, n)} label={`Кількість ${i.name}`} />
                  <span className="n-price">{money(i.price * Math.min(l.qty, i.stock))}</span>
                </div>
              )}
            </div>
          );
        })}
      </section>
      <section className="pad sec"><div className="card"><div className="kv kv--total"><span>Товари</span><b>{money(total)}</b></div><p className="n-meta" style={{ margin: '4px 0 0' }}>Доставку розрахуємо на наступному кроці</p></div></section>
      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <div className="n-actionbar__sum"><span className="n-meta">Разом</span><span className="n-price">{money(total)}</span></div>
          <button className="n-btn n-btn--primary" disabled={valid.length === 0} onClick={() => nav('/order')}>Оформити</button>
        </div>
      </div>
    </main>
  );
}
