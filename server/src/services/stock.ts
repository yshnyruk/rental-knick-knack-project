import type { Tx } from '../db.js';
import { badRequest, conflict } from '../lib/errors.js';

/**
 * A knick-knack's count. Every change goes through here, because they mean different things:
 * orders move it by a quantity (BR-10), the owner's edit replaces it.
 */

/** An order takes items; the conditional update makes overselling impossible. */
export async function reserve(tx: Tx, item: { id: string; name: string }, quantity: number) {
  const r = await tx.item.updateMany({ where: { id: item.id, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
  if (r.count === 0) throw conflict('sold_out', `«${item.name}» — залишилось менше, ніж ви обрали`, { itemId: item.id });
}

/** Canceled or returned items go back on sale. */
export async function restock(tx: Tx, itemId: string, quantity: number) {
  await tx.item.update({ where: { id: itemId }, data: { stock: { increment: quantity } } });
}

/** The count turned out to be wrong: nothing is left to sell (FR-50). */
export async function writeOff(tx: Tx, itemId: string) {
  await tx.item.update({ where: { id: itemId }, data: { stock: 0 } });
}

/**
 * The owner's edit: `seen` is the count the form was opened with, `count` what it holds on save.
 * An untouched count is left alone. A changed one applies only if the stock hasn't moved since,
 * because only the owner knows whether they meant "add" or "there are this many".
 */
export async function recount(tx: Tx, itemId: string, seen: number | undefined, count: number) {
  if (seen === undefined) throw badRequest('Оновіть сторінку і збережіть ще раз');
  if (count === seen) return;
  const r = await tx.item.updateMany({ where: { id: itemId, stock: seen }, data: { stock: count } });
  if (r.count > 0) return;
  const { stock } = await tx.item.findUniqueOrThrow({ where: { id: itemId }, select: { stock: true } });
  throw conflict('stock_changed', `Поки ви редагували, залишок змінився: зараз ${stock} шт. Перевірте кількість і збережіть ще раз.`, { stock });
}
