import { DateTime } from 'luxon';

/** All dates and cut-offs are in Kyiv time (NFR-09). */
export const ZONE = 'Europe/Kyiv';

export const now = () => DateTime.now().setZone(ZONE);
export const kyiv = (d: Date) => DateTime.fromJSDate(d).setZone(ZONE);
export const day = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).startOf('day');
export const todayIso = (at = now()) => at.toISODate()!;

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && day(s).isValid;
}

/** Last bookable day: two months ahead (BR-40). */
export const maxBookingIso = (at = now()) => at.plus({ months: 2 }).toISODate()!;

export function isBookableDay(iso: string, at = now()): boolean {
  return isIsoDate(iso) && iso >= todayIso(at) && iso <= maxBookingIso(at);
}

/** Before the booked day starts (00:00 Kyiv) — booking fee refundable (BR-20). */
export const isBeforeDayStart = (iso: string, at = now()) => at < day(iso);

/** End of the booked day: no-show after this (BR-17). */
export const endOfDay = (iso: string) => day(iso).endOf('day');

/** Pickup orders: collect within 3 days of ordering (BR-24) — until the end of the third day after the order day. */
export const pickupDeadline = (orderedAt: DateTime) => orderedAt.setZone(ZONE).plus({ days: 3 }).endOf('day');

/** Returns: within 14 days of receipt (BR-27). */
export const returnDeadline = (receivedAt: DateTime) => receivedAt.setZone(ZONE).plus({ days: 14 }).endOf('day');

const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

/** "24 грудня" */
export function formatDayUk(iso: string): string {
  const d = day(iso);
  return `${d.day} ${MONTHS_GEN[d.month - 1]}`;
}
