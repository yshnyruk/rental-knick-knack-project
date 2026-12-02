import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { ZONE, formatDayUk, isBeforeDayStart, isBookableDay, maxBookingIso, pickupDeadline, returnDeadline } from '../src/lib/time.js';

const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });

describe('Kyiv-time rules', () => {
  it('booking window: today up to two months ahead (BR-40)', () => {
    const now = at('2026-12-02T10:00');
    expect(isBookableDay('2026-12-02', now)).toBe(true);
    expect(isBookableDay('2026-12-01', now)).toBe(false);
    expect(maxBookingIso(now)).toBe('2027-02-02');
    expect(isBookableDay('2027-02-02', now)).toBe(true);
    expect(isBookableDay('2027-02-03', now)).toBe(false);
  });

  it('fee refundable only before 00:00 of the booked day (BR-20)', () => {
    expect(isBeforeDayStart('2026-12-24', at('2026-12-23T23:59'))).toBe(true);
    expect(isBeforeDayStart('2026-12-24', at('2026-12-24T00:00'))).toBe(false);
  });

  it('uses Kyiv midnight, not UTC', () => {
    // 22:30 UTC on the 23rd is already 00:30 on the 24th in Kyiv (UTC+2 in winter)
    const utc = DateTime.fromISO('2026-12-23T22:30:00Z');
    expect(isBeforeDayStart('2026-12-24', utc.setZone(ZONE))).toBe(false);
  });

  it('pickup orders: until the end of order day + 3 (BR-24)', () => {
    const d = pickupDeadline(at('2026-12-21T18:00'));
    expect(d.toISODate()).toBe('2026-12-24');
    expect(d.hour).toBe(23);
  });

  it('returns: 14 days from receipt (BR-27)', () => {
    expect(returnDeadline(at('2026-12-04T12:00')).toISODate()).toBe('2026-12-18');
  });

  it('formats Ukrainian dates', () => {
    expect(formatDayUk('2026-12-24')).toBe('24 грудня');
  });
});
