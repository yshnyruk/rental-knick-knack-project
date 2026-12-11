import { describe, expect, it } from 'vitest';
import { amountDueOnline, cancelLines, codPrepayment, parcelReturnedRefund, returnRefund, type OrderMoneyState } from '../src/domain/orderMoney.js';
import { DEFAULT_DELIVERY_RATES, deliveryCharge } from '../src/domain/deliveryRates.js';

const rate = (w: number) => deliveryCharge(DEFAULT_DELIVERY_RATES, w);
const candles = { id: 'a', unitPrice: 42000, weightGrams: 300, quantity: 2, canceledQty: 0 }; // 0.6 kg
const cups = { id: 'b', unitPrice: 35000, weightGrams: 400, quantity: 2, canceledQty: 0 }; // 0.8 kg

const postOrder = (paymentMethod: OrderMoneyState['paymentMethod'], prepayment = 0): OrderMoneyState => ({
  fulfilment: 'POST',
  paymentMethod,
  lines: [candles, cups],
  deliveryCharge: rate(1400), // 1.4 kg → 95 ₴
  prepayment,
});

describe('delivery & prepayment', () => {
  it('rates by weight tier', () => {
    expect(rate(1400)).toBe(9500);
    expect(rate(600)).toBe(7000);
    expect(rate(1)).toBe(6000);
  });
  it('COD prepayment covers delivery both ways', () => {
    expect(codPrepayment(9500, 163500)).toBe(19000);
  });
  it('COD prepayment is capped at the order total', () => {
    expect(codPrepayment(9500, 15000)).toBe(15000);
  });
  it('amount due online per method', () => {
    expect(amountDueOnline('ONLINE', 154000, 9500)).toBe(163500);
    expect(amountDueOnline('CASH_ON_DELIVERY', 154000, 9500)).toBe(19000);
    expect(amountDueOnline('CASH_ON_PICKUP', 154000, 0)).toBe(0);
  });
});

describe('cancelLines', () => {
  it('online, whole post order: items and delivery refunded', () => {
    const r = cancelLines(postOrder('ONLINE'), 'ALL', rate);
    expect(r.wholeOrder).toBe(true);
    expect(r.refund).toBe(154000 + 9500);
    expect(r.newDeliveryCharge).toBe(0);
  });

  it('online, single items: item price plus delivery difference', () => {
    const r = cancelLines(postOrder('ONLINE'), { b: 2 }, rate); // 0.6 kg left → 70 ₴
    expect(r.wholeOrder).toBe(false);
    expect(r.newDeliveryCharge).toBe(7000);
    expect(r.refund).toBe(70000 + (9500 - 7000));
  });

  it('COD, whole order: prepayment refunded', () => {
    const r = cancelLines(postOrder('CASH_ON_DELIVERY', 19000), 'ALL', rate);
    expect(r.refund).toBe(19000);
    expect(r.newPrepayment).toBe(0);
  });

  it('COD, partial: prepayment kept while it fits the new total', () => {
    const r = cancelLines(postOrder('CASH_ON_DELIVERY', 19000), { b: 2 }, rate);
    expect(r.newPrepayment).toBe(19000);
    expect(r.refund).toBe(0);
  });

  it('COD, partial: prepayment capped at the new total, excess refunded', () => {
    const cheap = { id: 'c', unitPrice: 5000, weightGrams: 100, quantity: 1, canceledQty: 0 };
    const heavy = { id: 'd', unitPrice: 50000, weightGrams: 4000, quantity: 1, canceledQty: 0 };
    const state: OrderMoneyState = { fulfilment: 'POST', paymentMethod: 'CASH_ON_DELIVERY', lines: [cheap, heavy], deliveryCharge: rate(4100), prepayment: 2 * rate(4100) };
    const r = cancelLines(state, { d: 1 }, rate); // left: 50 ₴ item + 60 ₴ delivery = 110 ₴
    expect(r.newDeliveryCharge).toBe(6000);
    expect(r.newPrepayment).toBe(11000);
    expect(r.refund).toBe(23000 - 11000);
  });

  it('cash on pickup: nothing to refund', () => {
    const r = cancelLines({ fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', lines: [candles], deliveryCharge: 0, prepayment: 0 }, { a: 1 }, rate);
    expect(r.refund).toBe(0);
    expect(r.newCanceled.a).toBe(1);
  });

  it('rejects cancelling more than is left', () => {
    expect(() => cancelLines(postOrder('ONLINE'), { a: 3 }, rate)).toThrow();
  });

  it('respects earlier partial cancellations', () => {
    const s = postOrder('ONLINE');
    s.lines = [{ ...candles, canceledQty: 1 }, cups];
    const r = cancelLines(s, 'ALL', rate);
    expect(r.refund).toBe(42000 + 70000 + s.deliveryCharge);
  });
});

describe('parcel returned & returns', () => {
  it('uncollected online parcel: items refunded, delivery kept', () => {
    expect(parcelReturnedRefund(postOrder('ONLINE'))).toBe(154000);
  });
  it('uncollected COD parcel: prepayment kept, nothing refunded', () => {
    expect(parcelReturnedRefund(postOrder('CASH_ON_DELIVERY', 19000))).toBe(0);
  });
  it('return refund is the item price only', () => {
    expect(returnRefund([{ unitPrice: 42000, quantity: 2 }])).toBe(84000);
  });
});
