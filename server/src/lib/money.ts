/** Money is kept in kopecks. */
export const uah = (hryvnias: number) => Math.round(hryvnias * 100);

/** "1 200 ₴" / "95,50 ₴" — for message texts. */
export function formatUah(kopecks: number): string {
  const whole = Math.trunc(kopecks / 100);
  const frac = Math.abs(kopecks % 100);
  const w = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const sign = kopecks < 0 ? '−' : '';
  return frac ? `${sign}${w},${String(frac).padStart(2, '0')}` : `${sign}${w}`;
}
