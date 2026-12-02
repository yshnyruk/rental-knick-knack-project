import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../api/client';
import { useShop, type Costume } from '../api/hooks';
import { Icon } from '../components/Icon';
import { Calendar } from '../components/Calendar';
import { ErrorState, Loading, Photo, Sheet, TopBar } from '../components/ui';
import { ages, dayMonth, dayMonthWeekday, money } from '../lib/format';
import { addCostume, basket, setBookingDate } from '../lib/store';

/** C-03. The calendar shows only this costume's free days (FR-02); a filter date carries over. */
export function CostumePage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const shop = useShop();
  const b = basket.use();
  const [date, setDate] = useState<string>(sp.get('date') ?? b.date ?? '');
  const [calOpen, setCalOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [slide, setSlide] = useState(0);

  const c = useQuery({ queryKey: ['costume', id], queryFn: () => api.get<Costume>(`/costumes/${id}`) });
  const cal = useQuery({ queryKey: ['costume-cal', id], queryFn: () => api.get<{ from: string; to: string; taken: string[] }>(`/costumes/${id}/calendar`) });

  if (c.isLoading || shop.isLoading) return <Loading />;
  if (c.error) return <ErrorState error={c.error} retry={() => c.refetch()} />;
  const costume = c.data!;
  const s = shop.data!;
  const taken = new Set(cal.data?.taken ?? []);
  const validDate = date && date >= s.today && date <= s.maxBookingDate ? date : '';
  const free = validDate ? !taken.has(validDate) : null;
  const inBasket = b.costumeIds.includes(costume.id) && b.date === validDate;

  const add = (replace = false) => {
    if (!validDate || !free) return setCalOpen(true);
    if (b.date && b.date !== validDate && b.costumeIds.length > 0 && !replace) return setConflictOpen(true);
    if (replace) basket.set({ date: validDate, costumeIds: [] });
    setBookingDate(validDate);
    addCostume(costume.id);
    nav('/basket');
  };

  const photos = costume.photos.length ? costume.photos : [{ id: 'ph', url: '' }];

  return (
    <main className="app app--bar">
      <div style={{ height: 440, position: 'relative' }}>
        <div className="carousel" onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
          {photos.map((p, i) => (
            <Photo key={p.id} src={p.url || null} alt={`${costume.name}, фото ${i + 1}`} alt2={i % 2 === 1} />
          ))}
        </div>
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 }}>
          <TopBar back={true} title={<span className="n-wordmark" style={{ fontSize: 18 }}>НАЗВА</span>} />
        </div>
        {photos.length > 1 && (
          <>
            <span className="n-badge n-glass" style={{ right: 16, bottom: 44 }}>{slide + 1} / {photos.length}</span>
            <div style={{ position: 'absolute', zIndex: 1, left: 0, right: 0, bottom: 20, display: 'flex', justifyContent: 'center', gap: 6 }} aria-hidden="true">
              {photos.map((p, i) => (
                <i key={p.id} style={{ width: i === slide ? 18 : 6, height: 6, borderRadius: 3, background: 'var(--card)', opacity: i === slide ? 1 : 0.55 }} />
              ))}
            </div>
          </>
        )}
      </div>

      <section className="pad stack" style={{ marginTop: 20, gap: 8 }}>
        <span className="n-label">Оренда костюма</span>
        <h1 className="h1">{costume.name}</h1>
        <div className="n-row-h">
          <span className="n-pill n-pill--neutral">{ages(costume.ageMin, costume.ageMax)}</span>
          <span className="n-pill n-pill--neutral">Зріст {costume.heightMin}–{costume.heightMax} см</span>
        </div>
        {costume.description && <p className="body" style={{ marginTop: 6 }}>{costume.description}</p>}
      </section>

      {costume.pieces.length > 0 && (
        <section className="pad sec">
          <p className="n-label" style={{ margin: '0 0 10px' }}>У комплекті</p>
          <div className="n-row-h">
            {costume.pieces.map((p) => (
              <span key={p} className="n-chip n-chip--piece">{p}</span>
            ))}
          </div>
        </section>
      )}

      <section className="pad sec">
        <div className="card">
          <div className="kv"><span>Вартість оренди</span><b>{money(s.costumePrice)}</b></div>
          <div className="kv"><span>Плата за бронювання<br /><span className="n-meta">зараз, онлайн</span></span><b>{money(s.bookingFee)}</b></div>
          <div className="kv"><span>Решта при отриманні</span><b>{money(s.costumePrice - s.bookingFee)}</b></div>
          <div className="kv"><span>Застава при отриманні<br /><span className="n-meta">повертається</span></span><b>{money(s.deposit)}</b></div>
        </div>
      </section>

      <section className="pad sec stack">
        <div className="info"><Icon name="clock" /><span>Забрати після {s.pickupTime}<br />Повернути наступного дня до {s.returnTime}</span></div>
        <div className="info"><Icon name="pin" /><span>{s.pickupAddress}<br /><span className="n-meta">Примірка — під час отримання</span></span></div>
      </section>

      <section className="pad sec">
        <div className="n-field">
          <span className="n-field__label">Дата оренди</span>
          <button className="n-input" aria-haspopup="dialog" onClick={() => setCalOpen(true)} style={{ cursor: 'pointer', textAlign: 'left' }}>
            <Icon name="calendar" style={{ color: 'var(--rose)' }} />
            <span style={{ flex: 1 }}>{validDate ? dayMonthWeekday(validDate) : <span className="ph">Оберіть дату</span>}</span>
            {free === true && <span className="n-pill n-pill--success">Вільний</span>}
            {free === false && <span className="n-pill n-pill--muted">Зайнятий</span>}
            <Icon name="down" sm />
          </button>
          {free === false && <span className="n-field__hint">Цей костюм на {dayMonth(validDate)} зайнятий — оберіть інший день.</span>}
        </div>
      </section>

      <div className="fixed-bottom">
        <div className="n-actionbar n-glass">
          <div className="n-actionbar__sum">
            <span className="n-meta">{validDate ? `${dayMonth(validDate)} · зараз` : 'Плата за бронювання'}</span>
            <span className="n-price">{money(s.bookingFee)}</span>
          </div>
          {inBasket ? (
            <button className="n-btn n-btn--secondary" onClick={() => nav('/basket')}><Icon name="check" sm /> У бронюванні</button>
          ) : (
            <button className="n-btn n-btn--primary" onClick={() => add()}>{validDate && free ? 'Додати до бронювання' : 'Обрати дату'}</button>
          )}
        </div>
      </div>

      <Sheet open={calOpen} onClose={() => setCalOpen(false)} title="Вільні дні">
        <Calendar
          from={s.today}
          to={s.maxBookingDate}
          today={s.today}
          selected={validDate}
          taken={(d) => taken.has(d)}
          markFree
          onSelect={(d) => { setDate(d); setCalOpen(false); }}
          legend={<><span><i className="n-dot" /> вільний</span><span style={{ textDecoration: 'line-through' }}>12</span><span>зайнятий</span></>}
        />
      </Sheet>

      <Sheet
        open={conflictOpen}
        onClose={() => setConflictOpen(false)}
        title="Інша дата"
        footer={
          <>
            <button className="n-btn n-btn--secondary" onClick={() => setConflictOpen(false)}>Залишити</button>
            <button className="n-btn n-btn--primary" style={{ flex: 1 }} onClick={() => { setConflictOpen(false); add(true); }}>Почати нове</button>
          </>
        }
      >
        <p className="body">
          У бронюванні вже є костюми на {b.date && dayMonth(b.date)}. Усі костюми в одному бронюванні — на один день. Почати нове бронювання на {validDate && dayMonth(validDate)}?
        </p>
      </Sheet>
    </main>
  );
}
