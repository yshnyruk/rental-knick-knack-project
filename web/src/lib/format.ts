/** Money arrives in kopecks. "1 200 ₴" */
export function money(kopecks: number): string {
  const neg = kopecks < 0;
  const abs = Math.abs(kopecks);
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  const w = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '−' : ''}${w}${frac ? ',' + String(frac).padStart(2, '0') : ''} ₴`;
}

const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTHS_SHORT = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.'];
export const MONTHS_NOM = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'];
export const WD_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

/** Booking days are "YYYY-MM-DD" strings in Kyiv time; parse as a plain calendar date. */
export function parseDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function isoOf(d: Date) {
  return d.toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number) {
  const d = parseDay(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoOf(d);
}

/** "24 грудня" */
export const dayMonth = (iso: string) => {
  const d = parseDay(iso);
  return `${d.getUTCDate()} ${MONTHS_GEN[d.getUTCMonth()]}`;
};
/** "24 грудня, четвер" */
export const dayMonthWeekday = (iso: string) => `${dayMonth(iso)}, ${WEEKDAYS[parseDay(iso).getUTCDay()]}`;
/** "Четвер, 24 грудня" */
export const weekdayDayMonth = (iso: string) => {
  const w = WEEKDAYS[parseDay(iso).getUTCDay()];
  return `${w[0].toUpperCase()}${w.slice(1)}, ${dayMonth(iso)}`;
};
export const shortDay = (iso: string) => {
  const d = parseDay(iso);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
};
export const weekdayShort = (iso: string) => WD_SHORT[(parseDay(iso).getUTCDay() + 6) % 7];

const kyivFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const kyivDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Timestamp → "1 грудня о 14:02" */
export const dateTime = (ts: string | Date) => kyivFmt.format(new Date(ts)).replace(' о ', ', ');
/** Timestamp → Kyiv "YYYY-MM-DD" */
export const kyivIso = (ts: string | Date) => kyivDate.format(new Date(ts));

export function ages(min: number, max: number) {
  const word = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'рік' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'роки' : 'років');
  return `${min}–${max} ${word(max)}`;
}
export const heights = (min: number, max: number) => `${min}–${max} см`;

export function formatPhone(p: string) {
  const m = /^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+380 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}
export const shortName = (name: string) => {
  const [first, last] = name.split(' ');
  return last ? `${first} ${last[0]}.` : first;
};

export const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many;

export const POST_NAMES: Record<string, string> = { NOVA_POST: 'Нова пошта', UKRPOSHTA: 'Укрпошта', MEEST: 'Meest' };
export const kg = (grams: number) => `${(grams / 1000).toLocaleString('uk-UA', { maximumFractionDigits: 2 })} кг`;

/** How the owner reads a refund's state (O-05, O-08). */
export function ownerRefundStatus(r: { status: string; manual?: boolean }): string {
  if (r.status === 'DONE') return 'виконано';
  if (r.status === 'FLAGGED') return 'не вдалося, поверніть вручну';
  if (r.status === 'RETURNED_PERSONALLY') return 'повернено особисто';
  return r.manual ? 'поверніть особисто' : 'в обробці';
}
