/**
 * The rules for the guest links kept on a device (decisions.md, «Every payer leaves with their link»): which stored entries are read, how many are kept,
 * and which records no longer need their link.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addLink, deviceLinks, isClosed, LINKS_KEY, MAX_DEVICE_LINKS, parseLinks, type DeviceLink } from '../src/lib/deviceLinks';

// 24 random bytes in base64url, as the server makes them
const token = (n: number) => `Tk${String(n).padStart(2, '0')}`.padEnd(32, 'q');
const link = (n: number, kind: 'b' | 'o' = 'b'): DeviceLink => ({ kind, token: token(n), savedAt: 1_700_000_000_000 + n });

describe('parseLinks', () => {
  it('reads what the app wrote, newest first', () => {
    const raw = JSON.stringify([link(1), link(2, 'o')]);
    expect(parseLinks(raw)).toEqual([link(2, 'o'), link(1)]);
  });

  it('keeps only secrets of 32 URL-safe characters', () => {
    const bad = ['', 'short', 'x'.repeat(31), 'x'.repeat(33), `${'x'.repeat(31)}/`, `${'x'.repeat(31)}.`, `../${'x'.repeat(29)}`, `${'x'.repeat(31)} `];
    const raw = JSON.stringify([...bad.map((t) => ({ kind: 'b', token: t, savedAt: 1 })), link(7)]);
    expect(parseLinks(raw)).toEqual([link(7)]);
  });

  it('refuses unknown kinds, missing times and entries that are not objects', () => {
    const raw = JSON.stringify([{ kind: 'x', token: token(1), savedAt: 1 }, { kind: 'b', token: token(2) }, { kind: 'b', token: token(3), savedAt: 'now' }, null, 5, 'b', link(4)]);
    expect(parseLinks(raw)).toEqual([link(4)]);
  });

  it('survives anything else in storage', () => {
    for (const raw of [null, '', '{', 'null', '{"kind":"b"}', '"text"', '42']) expect(parseLinks(raw), String(raw)).toEqual([]);
  });

  it('lists one entry per secret and never more than the limit', () => {
    const many = Array.from({ length: MAX_DEVICE_LINKS + 5 }, (_, i) => link(i));
    const read = parseLinks(JSON.stringify(many));
    expect(read).toHaveLength(MAX_DEVICE_LINKS);
    expect(read[0].token).toBe(token(MAX_DEVICE_LINKS + 4));
    // the same secret stored twice is listed once
    expect(parseLinks(JSON.stringify([link(1), { ...link(1), savedAt: link(1).savedAt + 5 }]))).toHaveLength(1);
  });
});

describe('addLink', () => {
  it('puts the newest first and drops the oldest past 20', () => {
    let list: DeviceLink[] = [];
    for (let i = 0; i < MAX_DEVICE_LINKS + 1; i++) list = addLink(list, link(i));
    expect(list).toHaveLength(20);
    expect(list[0].token).toBe(token(20));
    expect(list.map((l) => l.token)).not.toContain(token(0));
    expect(list.map((l) => l.token)).toContain(token(1));
  });

  it('saving a link again moves it up instead of listing it twice', () => {
    const list = addLink(addLink(addLink([], link(1)), link(2)), { ...link(1), savedAt: 2_000_000_000_000 });
    expect(list.map((l) => l.token)).toEqual([token(1), token(2)]);
  });

  it('does not save a secret of the wrong shape', () => {
    expect(addLink([], { kind: 'b', token: 'short', savedAt: 1 })).toEqual([]);
  });
});

describe('isClosed', () => {
  it('closes finished, canceled and no-show bookings only', () => {
    for (const s of ['FINISHED', 'CANCELED', 'NO_SHOW']) expect(isClosed('b', s), s).toBe(true);
    for (const s of ['AWAITING_PAYMENT', 'BOOKED', 'PICKED_UP']) expect(isClosed('b', s), s).toBe(false);
  });

  it('closes canceled, returned and fully received orders only', () => {
    for (const s of ['CANCELED', 'RETURNED', 'RECEIVED']) expect(isClosed('o', s), s).toBe(true);
    for (const s of ['AWAITING_PAYMENT', 'PLACED', 'COLLECTED', 'SENT']) expect(isClosed('o', s), s).toBe(false);
  });

  it('does not read a booking status as an order status', () => {
    expect(isClosed('o', 'FINISHED')).toBe(false);
    expect(isClosed('b', 'RECEIVED')).toBe(false);
  });
});

describe('the stored list across tabs', () => {
  // two tabs of one site share one storage: this stands in for it, and a write from "the other tab" goes straight to it
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) } });
    deviceLinks.clear();
  });
  afterEach(() => void delete (globalThis as { localStorage?: unknown }).localStorage);
  const kept = () => parseLinks(storage.get(LINKS_KEY) ?? null).map((l) => l.token);

  it('saving a link keeps one another tab saved meanwhile', () => {
    deviceLinks.remember('b', token(1));
    storage.set(LINKS_KEY, JSON.stringify([link(2), link(1)])); // the other tab paid for a second booking
    deviceLinks.remember('o', token(3));
    expect(kept().sort()).toEqual([token(1), token(2), token(3)].sort());
  });

  it('forgetting a link keeps one another tab saved meanwhile', () => {
    deviceLinks.remember('b', token(1));
    storage.set(LINKS_KEY, JSON.stringify([link(2), link(1)]));
    deviceLinks.forget(token(1));
    expect(kept()).toEqual([token(2)]);
  });

  it('does not bring back what another tab cleared', () => {
    deviceLinks.remember('b', token(1));
    storage.delete(LINKS_KEY); // the other tab signed out
    deviceLinks.remember('b', token(2));
    expect(kept()).toEqual([token(2)]);
  });
});
