import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { useShop, type Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Empty, Loading, Photo, TopBar } from '../components/ui';
import { ages, dayMonth, heights, money } from '../lib/format';
import { basket, removeCostume } from '../lib/store';

export function useBasketCostumes() {
  const b = basket.use();
  const qs_ = useQueries({
    queries: b.costumeIds.map((id) => ({
      queryKey: ['costume', id, b.date],
      queryFn: () => api.get<Costume>(`/costumes/${id}${qs({ date: b.date })}`),
      retry: false,
    })),
  });
  const loading = qs_.some((q) => q.isLoading);
  const costumes = qs_.map((q, i) => ({ id: b.costumeIds[i], data: q.data, gone: !!q.error }));
  return { b, costumes, loading };
}

/** C-04 booking basket: one day, several costumes. */
export function BasketPage() {
  const nav = useNavigate();
  const shop = useShop();
  const { b, costumes, loading } = useBasketCostumes();
  if (loading || !shop.data) return <Loading />;
  const s = shop.data;
  const date = b.date && b.date >= s.today ? b.date : null;
  const ok = costumes.filter((c) => c.data && c.data.free !== false);
  const n = ok.length;

  if (!date || b.costumeIds.length === 0) {
    return (
      <main className="app">
        <TopBar back="/" title="Бронювання" />
        <div className="pad mt-6">
          <Empty icon="hanger" title="Бронювання порожнє" body="Оберіть дату і додайте костюми." action={<button className="n-btn n-btn--primary n-btn--sm" onClick={() => nav('/')}>До костюмів</button>} />
        </div>
      </main>
    );
  }

  return (
    <main className="app app--bar">
      <TopBar back="/" title="Бронювання" />
      <section className="pad" style={{ marginTop: 8 }}>
        <span className="n-label">Оренда костюмів</span>
        <h1 className="h2" style={{ marginTop: 6 }}>Бронювання на {dayMonth(date)}</h1>
        <p className="n-meta" style={{ marginTop: 6 }}>Усі костюми в одному бронюванні — на один день. Для іншої дати оформіть окреме бронювання.</p>
      </section>

      <section className="pad sec n-list">
        {costumes.map((c) =>
          c.data ? (
            <div key={c.id} className="n-listrow" style={c.data.free === false ? { opacity: 0.6 } : undefined}>
              <Photo src={c.data.photos[0]?.url} className="n-listrow__thumb" />
              <div className="n-listrow__main">
                <p className="n-listrow__title">{c.data.name}</p>
                <span className="n-meta">{ages(c.data.ageMin, c.data.ageMax)} · {heights(c.data.heightMin, c.data.heightMax)}</span>
                {c.data.free === false ? <span className="n-pill n-pill--danger" style={{ alignSelf: 'flex-start' }}>Уже зайнятий на цей день</span> : <span className="n-meta">Бронювання {money(s.bookingFee)}</span>}
              </div>
              <button className="n-btn n-btn--ghost n-btn--icon" aria-label={`Прибрати ${c.data.name}`} onClick={() => removeCostume(c.id)}>
                <Icon name="close" />
              </button>
            </div>
          ) : (
            <div key={c.id} className="n-listrow">
              <div className="n-listrow__main"><p className="n-listrow__title">Костюм більше недоступний</p></div>
              <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Прибрати" onClick={() => removeCostume(c.id)}><Icon name="close" /></button>
            </div>
          ),
        )}
        <button className="n-btn n-btn--ghost" style={{ alignSelf: 'flex-start' }} onClick={() => nav(`/?date=${date}`)}>
          <Icon name="plus" sm /> Додати ще костюм на {dayMonth(date)}
        </button>
      </section>

      <section className="pad sec">
        <div className="card">
          <div className="kv"><span>Плата за бронювання<br /><span className="n-meta">{n} × {money(s.bookingFee)}</span></span><b>{money(n * s.bookingFee)}</b></div>
          <div className="kv"><span>При отриманні: решта + застава<br /><span className="n-meta">решта {money(n * (s.costumePrice - s.bookingFee))} · застава {money(n * s.deposit)}</span></span><b>{money(n * (s.costumePrice - s.bookingFee + s.deposit))}</b></div>
        </div>
      </section>

      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <div className="n-actionbar__sum"><span className="n-meta">Зараз, онлайн</span><span className="n-price">{money(n * s.bookingFee)}</span></div>
          <button className="n-btn n-btn--primary" disabled={n === 0} onClick={() => nav('/checkout')}>Перейти до оформлення</button>
        </div>
      </div>
    </main>
  );
}
