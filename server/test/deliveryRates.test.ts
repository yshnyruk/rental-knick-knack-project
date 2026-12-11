import { describe, expect, it } from 'vitest';
import { DEFAULT_DELIVERY_RATES, deliveryCharge, MAX_PARCEL_GRAMS, parseRates, ratesProblem } from '../src/domain/deliveryRates.js';

describe('delivery rates set by the owner', () => {
  const rates = [{ upToGrams: 1000, price: 7000 }, { upToGrams: MAX_PARCEL_GRAMS, price: 15000 }];
  it('charges the first band that covers the weight, edges included', () => {
    expect(deliveryCharge(rates, 1)).toBe(7000);
    expect(deliveryCharge(rates, 1000)).toBe(7000);
    expect(deliveryCharge(rates, 1001)).toBe(15000);
    expect(deliveryCharge(rates, MAX_PARCEL_GRAMS)).toBe(15000);
  });
  it('accepts the defaults and says what is wrong with a bad table', () => {
    expect(ratesProblem(DEFAULT_DELIVERY_RATES)).toBeNull();
    expect(ratesProblem([])).toMatch(/тариф/);
    expect(ratesProblem([{ upToGrams: 1000, price: 1 }])).toMatch(/30 кг/);
    expect(ratesProblem([{ upToGrams: 5000, price: 1 }, { upToGrams: 5000, price: 2 }, { upToGrams: MAX_PARCEL_GRAMS, price: 3 }])).toMatch(/зростати/);
    expect(ratesProblem([{ upToGrams: MAX_PARCEL_GRAMS, price: -1 }])).toMatch(/від’ємною/);
  });
  it('falls back to the defaults when the stored table is unusable', () => {
    expect(parseRates(null)).toEqual(DEFAULT_DELIVERY_RATES);
    expect(parseRates([{ upToGrams: 1, price: 1 }])).toEqual(DEFAULT_DELIVERY_RATES);
    expect(parseRates(rates)).toEqual(rates);
  });
});
