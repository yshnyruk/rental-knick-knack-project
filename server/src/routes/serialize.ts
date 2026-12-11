import { parseRates } from '../domain/deliveryRates.js';
import type { Category, Costume, CostumePiece, Item, Photo, Settings } from '@prisma/client';

export const photoUrls = (photos: Photo[] = []) => [...photos].sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ id: p.id, url: p.path }));

type CostumeRow = Costume & { photos?: Photo[]; pieces?: CostumePiece[]; categories?: { category: Category }[] };
export function costumeOut<E extends Record<string, unknown> = {}>(c: CostumeRow, extra: E = {} as E) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    ageMin: c.ageMin,
    ageMax: c.ageMax,
    heightMin: c.heightMin,
    heightMax: c.heightMax,
    status: c.status,
    photos: photoUrls(c.photos),
    pieces: (c.pieces ?? []).sort((a, b) => a.sortOrder - b.sortOrder).map((p) => p.name),
    categoryIds: (c.categories ?? []).map((x) => x.category.id),
    ...extra,
  };
}

type ItemRow = Item & { photos?: Photo[]; categories?: { category: Category }[] };
export function itemOut(i: ItemRow) {
  return {
    id: i.id,
    name: i.name,
    description: i.description,
    price: i.price,
    unit: i.unit,
    weightGrams: i.weightGrams,
    returnable: i.returnable,
    stock: i.stock,
    status: i.status,
    photos: photoUrls(i.photos),
    categoryIds: (i.categories ?? []).map((x) => x.category.id),
  };
}

export function shopOut(s: Settings) {
  return {
    shopName: s.shopName,
    costumePrice: s.costumePrice,
    bookingFee: s.bookingFee,
    deposit: s.deposit,
    pickupTime: s.pickupTime,
    returnTime: s.returnTime,
    pickupAddress: s.pickupAddress,
    deliveryRates: parseRates(s.deliveryRates),
    contacts: { phone: s.contactPhone, viber: s.contactViber, telegram: s.contactTelegram, whatsapp: s.contactWhatsapp, email: s.contactEmail },
  };
}
