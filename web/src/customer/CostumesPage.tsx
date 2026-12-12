import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { useShop, type Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Calendar } from '../components/Calendar';
import { Empty, ErrorState, Loading, Photo, Sheet, ShopName } from '../components/ui';
import { ages, dayMonth, heights } from '../lib/format';
import { basket, setBookingDate } from '../lib/store';
import { tileSize } from './tiles';

/** C-01 costume list, C-02 filters & sort. The date lives in the URL and in the basket (it carries over to costume pages). */
export function CostumesPage() {
  const [sp, setSp] = useSearchParams();
  const b = basket.use();
  const shop = useShop();
  const date = sp.get('date') ?? b.date ?? '';
  const category = sp.get('category') ?? '';
  const age = sp.get('age') ?? '';
  const height = sp.get('height') ?? '';
  const sort = sp.get('sort') ?? '';
  const [dateOpen, setDateOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // a stale date (in the past) is dropped
  const validDate = date && shop.data && date >= shop.data.today && date <= shop.data.maxBookingDate ? date : '';

  const q = useQuery({
    queryKey: ['costumes', validDate, category, age, height, sort],
    queryFn: () => api.get<{ costumes: Costume[]; total: number; freeTotal: number | null }>(`/costumes${qs({ date: validDate, category, age, height, sort })}`),
  });

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setSp(next, { replace: true });
  };
  const pickDate = (d: string) => {
    setBookingDate(d);
    update({ date: d });
    setDateOpen(false);
  };
  const cats = shop.data?.categories.filter((c) => c.set === 'COSTUME') ?? [];
  const activeFilters = [age, height, sort].filter(Boolean).length;

  return (
    <main className="app app--wide" style={{ position: 'relative' }}>
      <div className="fx" aria-hidden="true" />
      <TopBarWithBasket />
      <section className="pad" style={{ position: 'relative', marginTop: 28 }}>
        <span className="n-label">Оренда костюма</span>
        <h1 className="h-hero" style={{ marginTop: 8 }}>Костюми для свят</h1>
        <p className="h-hero-i">на один чарівний день</p>
      </section>

      <div className="pad row" style={{ position: 'relative', marginTop: 20 }}>
        <Link to="/search" className="n-input n-search n-glass" style={{ textDecoration: 'none', flex: 1, minWidth: 0 }}>
          <Icon name="search" style={{ color: 'var(--rose)' }} />
          <span className="ph">Костюм або виріб</span>
        </Link>
        <button className="n-chip n-glass" aria-label="Фільтри і сортування" onClick={() => setFiltersOpen(true)} style={{ width: 48, height: 48, padding: 0, justifyContent: 'center', position: 'relative', flex: 'none' }}>
          <Icon name="filter" />
          {activeFilters > 0 && <span style={{ position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4, background: 'var(--burgundy)' }} />}
        </button>
      </div>

      <div className="hscroll" style={{ marginTop: 14 }} role="tablist" aria-label="Категорії">
        <button className={`n-chip n-glass ${!category ? 'n-chip--selected' : ''}`} onClick={() => update({ category: '' })}>Усі</button>
        {cats.map((c) => (
          <button key={c.id} className={`n-chip n-glass ${category === c.id ? 'n-chip--selected' : ''}`} onClick={() => update({ category: c.id })}>
            {c.name}
          </button>
        ))}
      </div>

      <div className="pad between date-row" style={{ marginTop: 14 }}>
        <button className={`n-chip n-chip--date n-glass ${validDate ? 'is-set' : ''}`} onClick={() => setDateOpen(true)} aria-label={validDate ? `Дата оренди: ${dayMonth(validDate)}, змінити` : 'Оберіть дату'}>
          <Icon name="calendar" sm />
          {validDate ? dayMonth(validDate) : 'Оберіть дату'}
          {validDate && (
            <span
              role="button"
              aria-label="Скинути дату"
              className="n-x"
              onClick={(e) => {
                e.stopPropagation();
                setBookingDate(null);
                update({ date: '' });
              }}
            >
              <Icon name="close" sm />
            </span>
          )}
        </button>
        <span className="n-meta">
          {validDate && q.data?.freeTotal != null ? `вільні ${q.data.freeTotal} з ${q.data.total} костюмів` : !validDate ? 'щоб побачити вільні костюми' : ''}
        </span>
      </div>

      <div style={{ marginTop: 16 }}>
        {q.isLoading ? (
          <Loading />
        ) : q.error ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : q.data!.costumes.length === 0 ? (
          <div className="pad">
            <Empty title="Нічого не знайшли" body="Жоден костюм не підходить під фільтри." action={<button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setSp(validDate ? { date: validDate } : {})}>Скинути фільтри</button>} />
          </div>
        ) : validDate && q.data!.freeTotal === 0 ? (
          <div className="pad">
            <Empty icon="calendar" title={`На ${dayMonth(validDate)} все зайнято`} body="Усі костюми на цей день уже заброньовані. Спробуйте іншу дату." action={<button className="n-btn n-btn--secondary n-btn--sm" onClick={() => setDateOpen(true)}>Обрати іншу дату</button>} />
          </div>
        ) : (
          <div className="n-bento pad">
            {q.data!.costumes.map((c, i) => (
              <CostumeTile key={c.id} c={c} i={i} date={validDate} />
            ))}
          </div>
        )}
      </div>

      {shop.data && (
        <Sheet open={dateOpen} onClose={() => setDateOpen(false)} title="Дата оренди">
          <Calendar from={shop.data.today} to={shop.data.maxBookingDate} today={shop.data.today} selected={validDate} onSelect={pickDate} />
          <p className="n-meta mt-3">Бронювати можна від сьогодні до двох місяців наперед.</p>
        </Sheet>
      )}
      <FiltersSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} values={{ category, age, height, sort }} cats={cats} onApply={(v) => { update(v); setFiltersOpen(false); }} />
    </main>
  );
}

export function TopBarWithBasket() {
  const b = basket.use();
  const nav = useNavigate();
  return (
    <header className="n-topbar n-glass" style={{ position: 'relative' }}>
      <span className="n-wordmark"><ShopName /></span>
      <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Бронювання: ${b.costumeIds.length}`} style={{ position: 'relative' }} onClick={() => nav('/basket')}>
        <Icon name="hanger" />
        {b.costumeIds.length > 0 && (
          <span style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--burgundy)', color: 'var(--on-burgundy)', font: '700 11px/18px var(--font-sans)', textAlign: 'center' }}>
            {b.costumeIds.length}
          </span>
        )}
      </button>
    </header>
  );
}

export function CostumeTile({ c, i, date }: { c: Costume; i: number; date?: string }) {
  const size = tileSize(i);
  const busy = date && c.free === false;
  const status = date ? (
    c.free ? <span className="n-pill n-pill--success">Вільний {dayMonth(date)}</span> : <span className="n-pill n-pill--muted">Зайнятий</span>
  ) : null;
  return (
    <Link to={`/costumes/${c.id}${date ? `?date=${date}` : ''}`} className={`n-tile ${size} ${busy ? 'is-busy' : ''}`}>
      <Photo src={c.photos[0]?.url} className="n-tile__photo" alt2={i % 2 === 1}>
        <span className="n-badge n-badge--age n-glass">{ages(c.ageMin, c.ageMax)}</span>
      </Photo>
      <div className="n-tile__body">
        <h2 className="n-tile__name">{c.name}</h2>
        <p className="n-tile__line">{c.pieces.join(', ')}</p>
        {size ? (
          <div className="n-tile__foot">
            <span className="n-meta">{heights(c.heightMin, c.heightMax)}</span>
            {status}
          </div>
        ) : (
          status && <span style={{ alignSelf: 'flex-start' }}>{status}</span>
        )}
      </div>
    </Link>
  );
}

function FiltersSheet({
  open,
  onClose,
  values,
  cats,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  values: { category: string; age: string; height: string; sort: string };
  cats: { id: string; name: string }[];
  onApply: (v: Record<string, string>) => void;
}) {
  const [v, setV] = useState(values);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setV(values);
  }
  const sorts: [string, string][] = [['', 'За замовчуванням'], ['age_asc', 'Вік: від молодших'], ['age_desc', 'Вік: від старших'], ['height_asc', 'Зріст: від нижчих'], ['height_desc', 'Зріст: від вищих']];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Фільтри і сортування"
      footer={
        <>
          <button className="n-btn n-btn--secondary" onClick={() => onApply({ category: '', age: '', height: '', sort: '' })}>Скинути</button>
          <button className="n-btn n-btn--primary" style={{ flex: 1 }} onClick={() => onApply(v)}>Показати</button>
        </>
      }
    >
      <p className="n-label" style={{ margin: '0 0 10px' }}>Категорії</p>
      <div className="n-row-h">
        {cats.map((c) => (
          <button key={c.id} className={`n-chip n-glass ${v.category === c.id ? 'n-chip--selected' : ''}`} onClick={() => setV({ ...v, category: v.category === c.id ? '' : c.id })}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="grid2 mt-6">
        <div className="n-field">
          <label className="n-field__label" htmlFor="f-age">Вік дитини</label>
          <div className="n-input">
            <input id="f-age" inputMode="numeric" value={v.age} onChange={(e) => setV({ ...v, age: e.target.value.replace(/\D/g, '').slice(0, 2) })} placeholder="—" />
            <span className="n-meta">років</span>
          </div>
        </div>
        <div className="n-field">
          <label className="n-field__label" htmlFor="f-h">Зріст дитини</label>
          <div className="n-input">
            <input id="f-h" inputMode="numeric" value={v.height} onChange={(e) => setV({ ...v, height: e.target.value.replace(/\D/g, '').slice(0, 3) })} placeholder="—" />
            <span className="n-meta">см</span>
          </div>
        </div>
      </div>
      <p className="n-label" style={{ margin: '24px 0 10px' }}>Сортування</p>
      <div className="stack" style={{ gap: 8 }}>
        {sorts.map(([k, label]) => (
          <button key={k} type="button" className={`radio ${v.sort === k ? 'is-on' : ''}`} onClick={() => setV({ ...v, sort: k })} style={{ padding: 12 }}>
            <span className="radio__dot" />
            <span className="radio__t">{label}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
