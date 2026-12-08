import { describe, expect, it } from 'vitest';
import { maskEmail, redactUrl } from '../src/lib/privacy.js';
import { newPaymentId, randomToken } from '../src/lib/crypto.js';

describe('redactUrl', () => {
  it('hides link tokens, payment IDs and photo names', () => {
    const t = randomToken();
    expect(redactUrl(`/api/bookings/${t}/cancel`)).toBe('/api/bookings/…/cancel');
    expect(redactUrl(`/api/payments/${newPaymentId()}?sync=1`)).toBe('/api/payments/…?sync=1');
    expect(redactUrl('/uploads/returns/123e4567-e89b-12d3-a456-426614174000.jpg')).toBe('/uploads/returns/….jpg');
    expect(redactUrl(`/profile?next=%2Fo%2F${t}`)).not.toContain(t);
  });

  it('leaves ordinary addresses alone', () => {
    for (const url of ['/api/orders/quote', '/api/admin/bookings/cmf1a2b3c0000abcd1234efgh', '/api/costumes?date=2026-12-20', '/assets/AccountPages-Bx81kQ2a.js']) {
      expect(redactUrl(url)).toBe(url);
    }
  });
});

describe('maskEmail', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskEmail('olena@example.com')).toBe('o•••@example.com');
    expect(maskEmail('o@example.com')).toBe('o•••@example.com');
  });
});
