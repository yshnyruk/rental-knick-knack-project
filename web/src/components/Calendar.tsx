import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { MONTHS_NOM, WD_SHORT, isoOf, parseDay } from '../lib/format';

/**
 * Month calendar (design: .n-cal). Days outside [from, to] are disabled; `taken` days are crossed out;
 * free days get a green dot when `markFree` is set. Monday first.
 */
export function Calendar({
  from,
  to,
  today,
  selected,
  onSelect,
  taken,
  markFree,
  legend,
  renderExtra,
  onMonthChange,
}: {
  from: string;
  to: string;
  today: string;
  selected?: string | null;
  onSelect: (iso: string) => void;
  taken?: (iso: string) => boolean;
  markFree?: boolean;
  legend?: React.ReactNode;
  renderExtra?: (iso: string) => React.ReactNode;
  onMonthChange?: (month: string) => void;
}) {
  const initial = (selected && selected >= from && selected <= to ? selected : from).slice(0, 7);
  const [month, setMonth] = useState(initial);
  const first = parseDay(`${month}-01`);
  const cells = useMemo(() => {
    const lead = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const out: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= days; d++) out.push(isoOf(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), d))));
    return out;
  }, [month]);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1));
    setMonth(isoOf(d).slice(0, 7));
    onMonthChange?.(isoOf(d).slice(0, 7));
  };
  const canPrev = `${month}-01` > from;
  const canNext = isoOf(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1))) <= to;

  return (
    <div className="n-cal">
      <div className="n-cal__head">
        <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Попередній місяць" disabled={!canPrev} onClick={() => shift(-1)} style={!canPrev ? { opacity: 0.3, background: 'none' } : undefined}>
          <Icon name="back" />
        </button>
        <span className="n-cal__month">
          {MONTHS_NOM[first.getUTCMonth()]} {first.getUTCFullYear()}
        </span>
        <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Наступний місяць" disabled={!canNext} onClick={() => shift(1)} style={!canNext ? { opacity: 0.3, background: 'none' } : undefined}>
          <Icon name="next" />
        </button>
      </div>
      <div className="n-cal__grid" role="grid">
        {WD_SHORT.map((w) => (
          <span key={w} className="n-cal__wd">{w}</span>
        ))}
        {cells.map((iso, i) => {
          if (!iso) return <span key={i} />;
          const out = iso < from || iso > to;
          const off = !out && taken?.(iso);
          const cls = ['n-day', out && 'is-out', off && 'is-off', !out && !off && markFree && 'is-free', iso === today && 'is-today', iso === selected && 'is-selected'].filter(Boolean).join(' ');
          return (
            <button key={iso} className={cls} disabled={out || !!off} aria-pressed={iso === selected} aria-label={iso} onClick={() => onSelect(iso)}>
              {Number(iso.slice(8))}
              {renderExtra?.(iso)}
            </button>
          );
        })}
      </div>
      {legend && <div className="n-cal__legend">{legend}</div>}
    </div>
  );
}
