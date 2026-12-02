import type { PostServiceId } from './types.js';

/**
 * Mock tariff tables (branch → branch, within Ukraine), in hryvnias, by weight up to N kg.
 * Modeled on the public tariff structure of each service; numbers are examples, not live prices.
 */
const TABLES: Record<PostServiceId, [maxKg: number, uah: number][]> = {
  NOVA_POST: [[0.5, 60], [1, 70], [2, 95], [5, 115], [10, 145], [20, 185], [30, 230]],
  UKRPOSHTA: [[0.5, 45], [1, 50], [2, 65], [5, 85], [10, 110], [20, 150], [30, 190]],
  MEEST: [[0.5, 50], [1, 60], [2, 80], [5, 100], [10, 130], [20, 170], [30, 210]],
};

export const MAX_PARCEL_GRAMS = 30_000;

export function tableRate(service: PostServiceId, weightGrams: number): number {
  const kg = Math.max(weightGrams, 1) / 1000;
  const row = TABLES[service].find(([max]) => kg <= max) ?? TABLES[service][TABLES[service].length - 1];
  return row[1] * 100;
}
