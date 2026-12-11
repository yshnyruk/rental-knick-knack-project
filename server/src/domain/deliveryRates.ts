/**
 * The delivery charge of a post order (BR-?? / glossary "Delivery charge"): the owner sets a price per weight band
 * in O-16, because she pays Nova Post herself. Pure, no I/O. Prices are kopecks, weights grams.
 */
export interface DeliveryRate {
  /** The band covers parcels up to and including this weight. */
  upToGrams: number;
  price: number;
}

/** The heaviest parcel the shop sends; the last band must reach it. */
export const MAX_PARCEL_GRAMS = 30_000;

export const POST_SERVICE_NAMES = { NOVA_POST: 'Нова пошта', UKRPOSHTA: 'Укрпошта', MEEST: 'Meest' } as const;

/** Where the owner starts: Nova Post's branch-to-branch tariff as it was when the shop was built; she edits it in O-16. */
export const DEFAULT_DELIVERY_RATES: DeliveryRate[] = [
  { upToGrams: 500, price: 6000 },
  { upToGrams: 1000, price: 7000 },
  { upToGrams: 2000, price: 9500 },
  { upToGrams: 5000, price: 11500 },
  { upToGrams: 10000, price: 14500 },
  { upToGrams: 20000, price: 18500 },
  { upToGrams: MAX_PARCEL_GRAMS, price: 23000 },
];

/** What is wrong with a table of bands, or null if it is usable. */
export function ratesProblem(rates: DeliveryRate[]): string | null {
  if (rates.length === 0) return 'Додайте хоча б один тариф';
  for (const [i, r] of rates.entries()) {
    if (!Number.isInteger(r.upToGrams) || r.upToGrams <= 0) return 'Вага має бути додатною';
    if (!Number.isInteger(r.price) || r.price < 0) return 'Вартість не може бути від’ємною';
    if (i > 0 && r.upToGrams <= rates[i - 1].upToGrams) return 'Ваги тарифів мають зростати';
  }
  if (rates[rates.length - 1].upToGrams !== MAX_PARCEL_GRAMS) return 'Останній тариф — до 30 кг';
  return null;
}

/** Reads the stored bands; anything unusable falls back to the defaults rather than stopping checkout. */
export function parseRates(stored: unknown): DeliveryRate[] {
  const rates = Array.isArray(stored) ? (stored as DeliveryRate[]) : [];
  return ratesProblem(rates) ? DEFAULT_DELIVERY_RATES : rates;
}

export function deliveryCharge(rates: DeliveryRate[], weightGrams: number): number {
  return (rates.find((r) => Math.max(weightGrams, 1) <= r.upToGrams) ?? rates[rates.length - 1]).price;
}
