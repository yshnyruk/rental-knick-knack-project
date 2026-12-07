/**
 * Pure money rules for knick-knack orders (BP-04, BP-06, BP-07; BR-23–BR-25, BR-34, BR-44, BR-46, BR-47, BR-53).
 * Amounts are in kopecks. No I/O here, so it is unit-tested directly.
 */

export type PaymentMethod = 'ONLINE' | 'CASH_ON_PICKUP' | 'CASH_ON_DELIVERY';

export interface LineQty {
  id: string;
  unitPrice: number;
  weightGrams: number;
  quantity: number;
  canceledQty: number;
}

export const activeQty = (l: LineQty) => l.quantity - l.canceledQty;

export const itemsTotal = (lines: LineQty[]) => lines.reduce((s, l) => s + l.unitPrice * activeQty(l), 0);

export const orderTotal = (o: { lines: LineQty[]; deliveryCharge: number }) => itemsTotal(o.lines) + o.deliveryCharge;

/** How much of a payment is back with the customer, for O-10 (E-09). Refunds still owed don't count. */
export function returnedState(amount: number, refunds: { amount: number; status: string }[]): 'ONLINE' | 'PERSONALLY' | 'PARTLY' | null {
  const back = refunds.filter((r) => r.status === 'DONE' || r.status === 'RETURNED_PERSONALLY');
  const sum = back.reduce((s, r) => s + r.amount, 0);
  if (sum === 0) return null;
  if (sum < amount) return 'PARTLY';
  return back.every((r) => r.status === 'RETURNED_PERSONALLY') ? 'PERSONALLY' : 'ONLINE';
}

export const totalWeight = (lines: LineQty[]) => lines.reduce((s, l) => s + l.weightGrams * activeQty(l), 0);

/**
 * Cash on delivery: online prepayment covering delivery both ways (BR-53),
 * capped at the order total (owner's decision for the TBD case "prepayment larger than the total").
 */
export const codPrepayment = (deliveryCharge: number, orderTotal: number) => Math.min(2 * deliveryCharge, orderTotal);

/** What the customer pays online when ordering. */
export function amountDueOnline(method: PaymentMethod, items: number, delivery: number): number {
  const total = items + delivery;
  if (method === 'ONLINE') return total;
  if (method === 'CASH_ON_DELIVERY') return codPrepayment(delivery, total);
  return 0;
}

export interface OrderMoneyState {
  fulfilment: 'PICKUP' | 'POST';
  paymentMethod: PaymentMethod;
  lines: LineQty[];
  deliveryCharge: number;
  /** COD prepayment currently counted toward the total. */
  prepayment: number;
}

export interface CancelOutcome {
  /** Line id → new canceledQty */
  newCanceled: Record<string, number>;
  wholeOrder: boolean;
  newDeliveryCharge: number;
  newPrepayment: number;
  /** Money returned online to the customer. */
  refund: number;
}

/**
 * Cancel some quantity of some lines (or everything) before collection/sending.
 * `rate` recalculates the delivery charge for the remaining weight (post orders only).
 *
 * - Online: canceled items are refunded in full; a whole post order also gets the delivery charge back,
 *   single items get the difference of the recalculated charge (BR-34, BR-44).
 * - Cash on delivery: whole order → prepayment refunded (BR-44). Partial → the prepayment is kept as paid,
 *   but never more than the new total; any excess is refunded (owner's decision for the BR-53 TBD).
 * - Cash on pickup: nothing was paid, nothing is refunded.
 */
export function cancelLines(
  state: OrderMoneyState,
  cancel: Record<string, number> | 'ALL',
  rate: (weightGrams: number) => number,
): CancelOutcome {
  const newCanceled: Record<string, number> = {};
  for (const l of state.lines) {
    const want = cancel === 'ALL' ? activeQty(l) : (cancel[l.id] ?? 0);
    if (want < 0 || want > activeQty(l)) throw new Error(`Invalid cancel quantity for line ${l.id}`);
    newCanceled[l.id] = l.canceledQty + want;
  }
  const after = state.lines.map((l) => ({ ...l, canceledQty: newCanceled[l.id] }));
  const remainingItems = itemsTotal(after);
  const wholeOrder = after.every((l) => activeQty(l) === 0);
  const canceledItemsValue = itemsTotal(state.lines) - remainingItems;

  const newDeliveryCharge = wholeOrder || state.fulfilment === 'PICKUP' ? 0 : rate(totalWeight(after));
  const newTotal = remainingItems + newDeliveryCharge;

  let refund = 0;
  let newPrepayment = state.prepayment;
  switch (state.paymentMethod) {
    case 'ONLINE':
      refund = canceledItemsValue + (state.deliveryCharge - newDeliveryCharge);
      break;
    case 'CASH_ON_DELIVERY':
      newPrepayment = wholeOrder ? 0 : Math.min(state.prepayment, newTotal);
      refund = state.prepayment - newPrepayment;
      break;
    case 'CASH_ON_PICKUP':
      refund = 0;
      break;
  }
  return { newCanceled, wholeOrder, newDeliveryCharge, newPrepayment, refund: Math.max(0, refund) };
}

/** Uncollected parcel came back (BR-47): online-paid items refunded without delivery; COD prepayment kept. */
export function parcelReturnedRefund(state: OrderMoneyState): number {
  return state.paymentMethod === 'ONLINE' ? itemsTotal(state.lines) : 0;
}

/** Return request (BR-46): the item price only, never the delivery charge. */
export function returnRefund(lines: { unitPrice: number; quantity: number }[]): number {
  return lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
}
