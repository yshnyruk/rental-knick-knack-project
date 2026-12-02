import { useSyncExternalStore } from 'react';

/** Tiny persisted store (localStorage) for the booking basket and the knick-knack cart. */
function persisted<T>(key: string, initial: T) {
  let value: T = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = { ...initial, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  const subs = new Set<() => void>();
  const set = (next: T | ((v: T) => T)) => {
    value = typeof next === 'function' ? (next as (v: T) => T)(value) : next;
    localStorage.setItem(key, JSON.stringify(value));
    subs.forEach((s) => s());
  };
  const subscribe = (cb: () => void) => {
    subs.add(cb);
    return () => subs.delete(cb);
  };
  const use = () => useSyncExternalStore(subscribe, () => value);
  return { get: () => value, set, use };
}

/** Costume booking basket: one day, several costumes (BR-05). */
export const basket = persisted<{ date: string | null; costumeIds: string[] }>('nazva.basket', { date: null, costumeIds: [] });

export function setBookingDate(date: string | null) {
  basket.set((b) => ({ ...b, date }));
}
export function addCostume(id: string) {
  basket.set((b) => (b.costumeIds.includes(id) ? b : { ...b, costumeIds: [...b.costumeIds, id] }));
}
export function removeCostume(id: string) {
  basket.set((b) => ({ ...b, costumeIds: b.costumeIds.filter((x) => x !== id) }));
}

/** Knick-knack cart: itemId → quantity. */
export const cart = persisted<{ lines: Record<string, number> }>('nazva.cart', { lines: {} });
export function setQty(itemId: string, qty: number) {
  cart.set((c) => {
    const lines = { ...c.lines };
    if (qty <= 0) delete lines[itemId];
    else lines[itemId] = qty;
    return { lines };
  });
}

/** Contact details typed once, reused in both checkouts. */
export const contact = persisted<{ name: string; phone: string; email: string }>('nazva.contact', { name: '', phone: '', email: '' });
