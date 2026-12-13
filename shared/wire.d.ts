/**
 * What the API sends and the web app reads, declared once. Types only: import with `import type`.
 * Dates travel as ISO strings; the server types its answers with D = Date, before serialization.
 * Booking days ("YYYY-MM-DD", Kyiv) are strings on both sides.
 */

export type Actor = 'CUSTOMER' | 'OWNER' | 'SYSTEM';
export type BookingStatus = 'AWAITING_PAYMENT' | 'BOOKED' | 'PICKED_UP' | 'FINISHED' | 'CANCELED' | 'NO_SHOW';
export type OrderStatus = 'AWAITING_PAYMENT' | 'PLACED' | 'COLLECTED' | 'SENT' | 'RECEIVED' | 'RETURNED' | 'CANCELED';
export type ReturnStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'ITEMS_RECEIVED' | 'REFUNDED';
export type ReturnReason = 'DID_NOT_FIT' | 'DAMAGED' | 'NOT_AS_DESCRIBED' | 'OTHER';
export type RefundStatus = 'PENDING' | 'DONE' | 'FLAGGED' | 'RETURNED_PERSONALLY';
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
export type PaymentKind = 'BOOKING_FEE' | 'ORDER' | 'COD_PREPAYMENT';
export type PaidWith = 'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY' | 'OWNER_MARKED';
export type FeePaidBy = 'ONLINE' | 'OWNER_MARKED';
export type Fulfilment = 'PICKUP' | 'POST';
export type PostService = 'NOVA_POST' | 'UKRPOSHTA' | 'MEEST';
export type OrderPaymentMethod = 'ONLINE' | 'CASH_ON_PICKUP' | 'CASH_ON_DELIVERY';
export type CashRefundMethod = 'CARD_TRANSFER' | 'CASH';
export type ReturnMethod = 'POST' | 'IN_PERSON';

export interface Contact {
  name: string;
  phone: string;
  email: string | null;
}

export interface HistoryEntry<D = string> {
  id: string;
  action: string;
  actor: Actor;
  reason: string | null;
  details: string | null;
  createdAt: D;
}

export interface Shop {
  shopName: string;
  costumePrice: number;
  bookingFee: number;
  deposit: number;
  pickupTime: string;
  returnTime: string;
  pickupAddress: string;
  /** delivery charge by weight, set by the owner (kopecks) */
  deliveryRates: { upToGrams: number; price: number }[];
  contacts: { phone: string; viber: string; telegram: string; whatsapp: string; email: string };
  today: string;
  maxBookingDate: string;
  categories: { id: string; name: string; set: 'COSTUME' | 'ITEM' }[];
}

// ---------- payment (C-06) ----------

/** How the browser gets to the provider's page; mock = no provider, development only. */
export type Checkout = { mode: 'redirect'; url: string };

export interface PaymentInfo<D = string> {
  id: string;
  kind: PaymentKind;
  amount: number;
  status: PaymentStatus;
  late: boolean;
  lastAttempt: 'failure' | null;
  holdExpiresAt: D | null;
  bookingToken: string | null;
  bookingDate: string | null;
  orderToken: string | null;
  orderNumber: number | null;
}

// ---------- bookings ----------

/** C-08 */
export interface BookingView<D = string> {
  token: string;
  number: number;
  date: string;
  status: BookingStatus;
  source: 'WEBSITE' | 'OWNER';
  /** the contact email, masked */
  sentTo: string | null;
  price: number;
  bookingFee: number;
  deposit: number;
  pickupTime: string;
  returnTime: string;
  pickupAddress: string;
  plannedPickupSlot: string | null;
  plannedReturnSlot: string | null;
  feePaidBy: FeePaidBy | null;
  holdExpiresAt: D | null;
  pendingPaymentId: string | null;
  canChange: boolean;
  feeRefundable: boolean;
  activeCount: number;
  lines: {
    id: string;
    status: 'BOOKED' | 'CANCELED';
    costume: { id: string; name: string; ageMin: number; ageMax: number; heightMin: number; heightMax: number; status: 'SHOWN' | 'HIDDEN' | 'TAKEN_OUT'; cover: string | null };
  }[];
}

/** O-05 */
export interface OwnerBooking<D = string> extends BookingView<D> {
  id: string;
  /** The guest link to send to the client (full address from PUBLIC_URL). */
  link: string;
  customer: Contact;
  history: HistoryEntry<D>[];
  refunds: { id: string; amount: number; status: RefundStatus; manual: boolean }[];
}

export interface OwnerBookingRow {
  id: string;
  date: string;
  status: BookingStatus;
  feePaidBy: FeePaidBy | null;
  name: string;
  phone: string;
  costumes: string[];
  plannedPickupSlot: string | null;
}

// ---------- orders & returns ----------

/** C-16 */
export interface OrderView<D = string> {
  token: string;
  number: number;
  status: OrderStatus;
  fulfilment: Fulfilment;
  postService: PostService | null;
  city: string | null;
  branch: string | null;
  /** the contact email, masked */
  sentTo: string | null;
  paymentMethod: OrderPaymentMethod;
  itemsTotal: number;
  deliveryCharge: number;
  total: number;
  prepayment: number;
  trackingNumber: string | null;
  createdAt: D;
  placedAt: D | null;
  sentAt: D | null;
  receivedAt: D | null;
  pickupDeadline: D | null;
  holdExpiresAt: D | null;
  pendingPaymentId: string | null;
  canCancel: boolean;
  returnUntil: string | null;
  canReturn: boolean;
  returnBlockedWhy: string | null;
  lines: { id: string; itemId: string; name: string; unitPrice: number; quantity: number; canceledQty: number; returnable: boolean; weightGrams: number; cover: string | null }[];
  refunds: { amount: number; status: RefundStatus; reason: string; manual: boolean; createdAt: D }[];
  returns: {
    id: string;
    status: ReturnStatus;
    reason: ReturnReason;
    comment: string | null;
    rejectionReason: string | null;
    returnMethod: ReturnMethod;
    cashRefundMethod: CashRefundMethod | null;
    cardLast4: string | null;
    createdAt: D;
    decidedAt: D | null;
    itemsReceivedAt: D | null;
    refundedAt: D | null;
    lines: { orderLineId: string; quantity: number }[];
    amount: number;
  }[];
}

/** O-08 */
export interface OwnerOrder<D = string> extends OrderView<D> {
  id: string;
  /** The guest link to send to the client (full address from PUBLIC_URL). */
  link: string;
  customer: Contact;
  recipientName: string | null;
  recipientPhone: string | null;
  history: HistoryEntry<D>[];
  payments: { kind: PaymentKind; amount: number; method: PaidWith | null; kept: boolean; paidAt: D | null }[];
}

export interface OwnerOrderRow<D = string> {
  id: string;
  number: number;
  status: OrderStatus;
  fulfilment: Fulfilment;
  postService: PostService | null;
  paymentMethod: OrderPaymentMethod;
  name: string;
  phone: string;
  items: string[];
  total: number;
  createdAt: D;
  pickupDeadline: D | null;
  trackingNumber: string | null;
}

/** O-09 list */
export interface ReturnRow<D = string> {
  id: string;
  status: ReturnStatus;
  orderNumber: number;
  name: string;
  items: string[];
  amount: number;
  createdAt: D;
}

/** O-09 request */
export interface ReturnDetail<D = string> {
  id: string;
  status: ReturnStatus;
  reason: ReturnReason;
  comment: string | null;
  photos: string[];
  returnMethod: ReturnMethod;
  postService: PostService | null;
  cashRefundMethod: CashRefundMethod | null;
  cardNumber: string | null;
  cardLast4: string | null;
  rejectionReason: string | null;
  returnedHow: CashRefundMethod | null;
  returnUntil: string | null;
  createdAt: D;
  decidedAt: D | null;
  itemsReceivedAt: D | null;
  refundedAt: D | null;
  order: { id: string; number: number; paymentMethod: OrderPaymentMethod; receivedAt: D | null; customer: { name: string; phone: string } };
  lines: { name: string; quantity: number; ordered: number; unitPrice: number }[];
  amount: number;
  refunds: { id: string; status: RefundStatus; amount: number }[];
  history: HistoryEntry<D>[];
}

// ---------- owner payments (O-10) ----------

interface OwedRefund<D> {
  id: string;
  amount: number;
  status: RefundStatus;
  description: string;
  customer: { name: string; phone: string } | null;
  createdAt: D;
}

export interface Payments<D = string> {
  attention: (OwedRefund<D> & { manual: boolean; attempts: number })[];
  autoRefunded: OwedRefund<D>[];
  payments: {
    id: string;
    kind: PaymentKind | 'CASH';
    amount: number;
    status: PaymentStatus;
    method: PaidWith | null;
    kept: boolean;
    returned: 'ONLINE' | 'PERSONALLY' | 'PARTLY' | null;
    bookingId: string | null;
    bookingDate: string | null;
    orderId: string | null;
    orderNumber: number | null;
    customer: string;
    createdAt: D;
  }[];
}

// ---------- customer account (C-19) ----------

export interface Activity<D = string> {
  bookings: { token: string; date: string; status: BookingStatus; costumes: string[] }[];
  orders: { token: string; number: number; status: OrderStatus; fulfilment: Fulfilment; createdAt: D; items: string[]; total: number }[];
}
