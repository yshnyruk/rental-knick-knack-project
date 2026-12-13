import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { ApiError } from '../api/client';
import { useShop } from '../api/hooks';

/** The shop's name from settings. Nothing is drawn until it has loaded, so no other name flashes first. */
export function ShopName() {
  return <>{useShop().data?.shopName ?? '\u00a0'}</>;
}

/** The browser tab's title, for every page: pages opened directly (email links, payment, owner pages) draw no wordmark. */
export function useShopTitle() {
  const name = useShop().data?.shopName;
  useEffect(() => {
    if (name) document.title = `${name} — костюми та вироби`;
  }, [name]);
}

// ---------- photo with the design's placeholder photography ----------
export function Photo({ src, alt = '', className = '', style, alt2, children }: { src?: string | null; alt?: string; className?: string; style?: React.CSSProperties; alt2?: boolean; children?: ReactNode }) {
  if (src) {
    return (
      <div className={`photo ${className}`} style={style}>
        <img src={src} alt={alt} loading="lazy" />
        {children}
      </div>
    );
  }
  return (
    <div className={`n-photo ${alt2 ? 'n-photo--alt' : ''} ${className}`} style={style} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      {children}
    </div>
  );
}

// ---------- top bar ----------
export function TopBar({ title, back, right, wordmark }: { title?: ReactNode; back?: string | true; right?: ReactNode; wordmark?: boolean }) {
  const nav = useNavigate();
  return (
    <header className="n-topbar n-glass sticky">
      {back ? (
        <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Назад" onClick={() => (back === true ? nav(-1) : nav(back))}>
          <Icon name="back" />
        </button>
      ) : wordmark ? (
        <Link to="/" className="n-wordmark link-reset" style={{ color: 'var(--burgundy)' }}>
          <ShopName />
        </Link>
      ) : (
        <span style={{ width: 44 }} />
      )}
      {title !== undefined && <span style={{ font: '700 15px/20px var(--font-sans)' }}>{title}</span>}
      {right ?? <span style={{ width: 44 }} />}
    </header>
  );
}

// ---------- bottom sheet ----------
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="sheet-root" role="dialog" aria-modal="true">
      <div className="n-scrim" onClick={onClose} />
      <div className="n-sheet n-glass n-glass--strong">
        <div className="n-sheet__grab" />
        {title && (
          <div className="n-sheet__head">
            <h2 className="n-sheet__title">{title}</h2>
            <button className="n-btn n-btn--ghost n-btn--icon" aria-label="Закрити" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
        )}
        {children}
        {footer && <div className="n-sheet__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- toasts ----------
type Toast = { id: number; text: string; error?: boolean };
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const id = useRef(0);
  const push = useCallback((text: string, error?: boolean) => {
    const t = { id: ++id.current, text, error };
    setToasts((x) => [...x, t]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`n-toast ${t.error ? 'n-toast--error' : ''}`}>
            <span className="n-toast__ic">
              <Icon name={t.error ? 'alert' : 'check'} sm />
            </span>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Run an action, toast its error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (ok) toast(ok);
        return r;
      } catch (e) {
        toast(e instanceof ApiError ? e.message : 'Щось пішло не так', true);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { run, busy };
}

// ---------- states ----------
export function Empty({ icon = 'search', title, body, action }: { icon?: IconName; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="n-empty">
      <div className="n-empty__art">
        <Icon name={icon} />
      </div>
      <p className="n-empty__title">{title}</p>
      {body && <p className="n-empty__body">{body}</p>}
      {action}
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="pad stack mt-4" aria-busy="true" aria-label="Завантаження">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="n-skel" style={{ height: 88, borderRadius: 'var(--radius-md)' }} />
      ))}
    </div>
  );
}

export function ErrorState({ error, retry, onContact }: { error: unknown; retry?: () => void; onContact?: () => void }) {
  const offline = error instanceof ApiError && error.code === 'offline';
  const notFound = error instanceof ApiError && error.status === 404;
  return (
    <div className="pad mt-6">
      <Empty
        icon="info"
        title={offline ? 'Немає з\'єднання' : notFound ? 'Не знайдено' : 'Щось пішло не так'}
        body={error instanceof ApiError && !offline ? error.message : undefined}
        action={retry && !notFound ? <button className="n-btn n-btn--secondary n-btn--sm" onClick={retry}>Повторити</button>
          : notFound && onContact ? <button className="n-btn n-btn--secondary n-btn--sm" onClick={onContact}>Напишіть нам</button> : undefined}
      />
    </div>
  );
}

// ---------- form ----------
export function Field({
  label,
  optional,
  error,
  hint,
  children,
  id,
}: {
  label: string;
  optional?: boolean;
  error?: string | null;
  hint?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <div className="n-field">
      <label className="n-field__label" htmlFor={id}>
        {label} {optional && <i>(необов'язково)</i>}
      </label>
      {children}
      {error ? (
        <span className="n-field__error">
          <Icon name="info" sm /> {error}
        </span>
      ) : (
        hint && <span className="n-field__hint">{hint}</span>
      )}
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  error,
  icon,
  suffix,
  ...rest
}: { value: string; onChange: (v: string) => void; error?: boolean; icon?: IconName; suffix?: ReactNode } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <div className={`n-input ${error ? 'is-error' : ''}`}>
      {icon && <Icon name={icon} style={{ color: 'var(--rose)' }} />}
      <input value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {suffix}
    </div>
  );
}

export function Stepper({ value, min = 0, max = 99, onChange, label }: { value: number; min?: number; max?: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="n-step" role="group" aria-label={label}>
      <button className="n-step__btn" aria-label="Менше" disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" sm />
      </button>
      <span className="n-step__val" aria-live="polite">{value}</span>
      <button className="n-step__btn" aria-label="Більше" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" sm />
      </button>
    </div>
  );
}

export function Radio({ on, onClick, title, children, disabled }: { on: boolean; onClick: () => void; title: ReactNode; children?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" className={`radio ${on ? 'is-on' : ''} ${disabled ? 'is-off' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={on}>
      <span className="radio__dot" />
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="radio__t">{title}</span>
        {children && <span className="n-meta">{children}</span>}
      </span>
    </button>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'is-on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Check({ on }: { on: boolean }) {
  return <span className={`check ${on ? 'is-on' : ''}`}>{on && <Icon name="check" sm />}</span>;
}

/** "04:12" countdown to a timestamp. */
export function useCountdown(until: string | Date | null | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return null;
  const ms = Math.max(0, new Date(until).getTime() - now);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return { ms, text: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` };
}

export function Countdown({ until, text }: { until: string | null; text: string }) {
  const c = useCountdown(until);
  if (!c) return null;
  const warn = c.ms < 5 * 60000;
  if (c.ms === 0) {
    return (
      <div className="n-count n-count--expired" role="timer">
        <Icon name="info" />
        <span className="n-count__text">Час вийшов — бронювання скасовано</span>
      </div>
    );
  }
  return (
    <div className={`n-count n-glass ${warn ? 'n-count--warn' : ''}`} role="timer">
      <Icon name="clock" />
      <span className="n-count__text">{text}</span>
      <span className="n-count__time">{c.text}</span>
    </div>
  );
}
