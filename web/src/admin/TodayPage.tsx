import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { Empty, ErrorState, Loading, ShopName } from '../components/ui';
import { POST_NAMES, dayMonth, kyivIso, plural, shortName, weekdayDayMonth } from '../lib/format';

interface Today {
  today: string;
  pickupTime: string;
  returnTime: string;
  alerts: { flaggedRefunds: number; manualRefunds: number };
  pickups: { id: string; name: string; costumes: string[] }[];
  returnsDue: { id: string; name: string; date: string }[];
  pickupOrders: { id: string; number: number; deadline: string | null }[];
  postToSend: { service: string; count: number }[];
  returnRequests: number;
  newSinceLastVisit: { bookings: number; orders: number };
}

/** O-02 Today: the owner's to-do list. */
export function TodayPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'today'], queryFn: () => api.get<Today>('/admin/today'), refetchInterval: 60_000 });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const t = q.data!;
  const toSend = t.postToSend.reduce((s, x) => s + x.count, 0);
  const alerts = t.alerts.flaggedRefunds + t.alerts.manualRefunds;
  const todo = t.pickups.length + t.returnsDue.length + t.pickupOrders.length + toSend + t.returnRequests + alerts;
  const lastDay = t.pickupOrders.filter((o) => o.deadline && kyivIso(o.deadline) === t.today).length;
  const fresh = t.newSinceLastVisit.bookings + t.newSinceLastVisit.orders;

  return (
    <main className="app">
      <header className="n-topbar n-glass">
        <span className="n-wordmark"><ShopName /></span>
        <Link className="n-btn n-btn--primary n-btn--sm" to="/admin/bookings/new"><Icon name="plus" sm />Бронювання</Link>
      </header>
      <section className="pad" style={{ marginTop: 20 }}>
        <span className="n-label">{weekdayDayMonth(t.today)}</span>
        <h1 className="h-hero" style={{ marginTop: 8 }}>Сьогодні</h1>
        <p className="h-hero-i" style={{ fontSize: 22, lineHeight: '28px' }}>{todo ? `${todo} ${plural(todo, 'справа', 'справи', 'справ')} на день` : 'На сьогодні все'}</p>
      </section>

      {todo === 0 && fresh === 0 ? (
        <div className="pad sec"><Empty icon="sun" title="Нічого на сьогодні" body="Немає видач, повернень, посилок чи запитів. Нові бронювання з'являться тут." /></div>
      ) : (
        <div className="pad task-grid" style={{ marginTop: 20 }}>
          {alerts > 0 && (
            <Link className="task task--wide task--alert" to="/admin/payments">
              <div className="row" style={{ gap: 12 }}>
                <p className="task__n">{alerts}</p>
                <div>
                  <p className="task__t">{t.alerts.flaggedRefunds ? 'Повернення коштів не вдалося' : 'Повернути кошти особисто'}</p>
                  <span className="n-meta" style={{ color: 'var(--error)' }}>{t.alerts.flaggedRefunds ? 'Після 4 спроб · поверніть вручну' : 'Плату отримано напряму, не онлайн'}</span>
                </div>
              </div>
            </Link>
          )}
          <Link className="task task--wide" to={`/admin/bookings?date=${t.today}`} style={{ minHeight: 150 }}>
            <span className="n-label">Видачі сьогодні · після {t.pickupTime}</span>
            <p className="task__n">{t.pickups.length}</p>
            <span className="n-meta">
              {t.pickups.length ? `${shortName(t.pickups[0].name)} — ${t.pickups[0].costumes.join(', ')}${t.pickups.length > 1 ? ` · ще ${t.pickups.length - 1} ${plural(t.pickups.length - 1, 'клієнт', 'клієнти', 'клієнтів')}` : ''}` : 'Немає видач'}
            </span>
            {t.pickups.length > 0 && <div className="task__foot"><span className="n-pill n-pill--brand">Заброньовано</span><span className="n-btn n-btn--secondary n-btn--sm">Відкрити</span></div>}
          </Link>
          <Link className="task" to="/admin/bookings?status=PICKED_UP">
            <span className="n-label">Повернення</span>
            <p className="task__n">{t.returnsDue.length}</p>
            <p className="task__t">до {t.returnTime}</p>
            <div className="task__foot"><span className="n-meta">{t.returnsDue.length ? `з ${dayMonth(t.returnsDue[t.returnsDue.length - 1].date)}` : 'немає'}</span></div>
          </Link>
          <Link className="task" to="/admin/orders?f=PICKUP">
            <span className="n-label">Самовивіз чекає</span>
            <p className="task__n">{t.pickupOrders.length}</p>
            <p className="task__t">{plural(t.pickupOrders.length, 'замовлення', 'замовлення', 'замовлень')}</p>
            <div className="task__foot">{lastDay > 0 ? <span className="n-pill n-pill--warning">{lastDay} — останній день</span> : <span className="n-meta">до 3 днів</span>}</div>
          </Link>
          <Link className="task" to="/admin/orders?f=POST">
            <span className="n-label">Відправити</span>
            <p className="task__n">{toSend}</p>
            <p className="task__t">поштою</p>
            <div className="task__foot"><span className="n-meta">{t.postToSend.map((x) => `${POST_NAMES[x.service]} ${x.count}`).join(' · ') || 'немає'}</span></div>
          </Link>
          <Link className="task" to="/admin/returns">
            <span className="n-label">Запити</span>
            <p className="task__n">{t.returnRequests}</p>
            <p className="task__t">на повернення</p>
            <div className="task__foot"><span className="n-meta">{t.returnRequests ? 'Вирішити' : 'немає'}</span></div>
          </Link>
          {fresh > 0 && (
            <div className="task task--wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 0 }}>
              <span style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--burgundy-tint)', color: 'var(--burgundy)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="list" /></span>
              <div style={{ flex: 1 }}>
                <p className="task__t">Нове з минулого візиту</p>
                <span className="n-meta">{t.newSinceLastVisit.bookings} {plural(t.newSinceLastVisit.bookings, 'бронювання', 'бронювання', 'бронювань')} · {t.newSinceLastVisit.orders} {plural(t.newSinceLastVisit.orders, 'замовлення', 'замовлення', 'замовлень')}</span>
              </div>
              <button className="n-btn n-btn--ghost n-btn--sm" onClick={async () => { await api.post('/admin/today/seen'); qc.invalidateQueries({ queryKey: ['admin', 'today'] }); nav(t.newSinceLastVisit.bookings ? '/admin/bookings' : '/admin/orders'); }}>Переглянути</button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
