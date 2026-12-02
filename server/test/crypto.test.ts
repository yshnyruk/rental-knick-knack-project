import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, isValidCard } from '../src/lib/crypto.js';
import { normalizePhone } from '../src/lib/phone.js';

describe('card numbers', () => {
  it('round-trips through AES-GCM and never stores plain text', () => {
    const enc = encrypt('4111111111111111');
    expect(enc).not.toContain('4111');
    expect(decrypt(enc)).toBe('4111111111111111');
  });
  it('Luhn check', () => {
    expect(isValidCard('4111 1111 1111 1111')).toBe(true);
    expect(isValidCard('4111 1111 1111 1112')).toBe(false);
  });
});

describe('phones', () => {
  it('normalizes Ukrainian formats', () => {
    expect(normalizePhone('+380 67 123 45 67')).toBe('+380671234567');
    expect(normalizePhone('067 123 45 67')).toBe('+380671234567');
    expect(() => normalizePhone('+380 67 12')).toThrow();
  });
});
