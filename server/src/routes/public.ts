import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { isIsoDate, maxBookingIso, todayIso } from '../lib/time.js';
import { getSettings } from '../services/settings.js';
import { takenDays, takenOn } from '../services/bookings.js';
import { costumeOut, itemOut, shopOut } from './serialize.js';
import type { Shop } from '../../../shared/wire.js';

const costumeInclude = { photos: true, pieces: true, categories: { include: { category: true } } } as const;
const itemInclude = { photos: true, categories: { include: { category: true } } } as const;

const intOpt = z.coerce.number().int().optional();

export async function costumeList(q: { date?: string; category?: string; age?: number; height?: number; q?: string; sort?: string }) {
  const where: Prisma.CostumeWhereInput = { status: 'SHOWN' };
  if (q.category) where.categories = { some: { categoryId: q.category } };
  // Ranges include both ends (BR-48)
  if (q.age !== undefined) Object.assign(where, { ageMin: { lte: q.age }, ageMax: { gte: q.age } });
  if (q.height !== undefined) Object.assign(where, { heightMin: { lte: q.height }, heightMax: { gte: q.height } });
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }, { pieces: { some: { name: { contains: q.q, mode: 'insensitive' } } } }];
  const orderBy: Prisma.CostumeOrderByWithRelationInput[] =
    q.sort === 'age_asc' ? [{ ageMin: 'asc' }] : q.sort === 'age_desc' ? [{ ageMax: 'desc' }] : q.sort === 'height_asc' ? [{ heightMin: 'asc' }] : q.sort === 'height_desc' ? [{ heightMax: 'desc' }] : [{ createdAt: 'asc' }];
  const rows = await prisma.costume.findMany({ where, include: costumeInclude, orderBy });
  const taken = q.date ? await takenOn(q.date) : null;
  const list = rows.map((c) => costumeOut(c, { free: taken ? !taken.has(c.id) : null }));
  // With a date, free costumes come first (C-01)
  if (taken && !q.sort) list.sort((a, b) => Number(b.free) - Number(a.free));
  return list;
}

export async function itemList(q: { category?: string; q?: string; minPrice?: number; maxPrice?: number; inStock?: boolean; returnable?: boolean; sort?: string }) {
  const where: Prisma.ItemWhereInput = { status: 'SHOWN' };
  if (q.category) where.categories = { some: { categoryId: q.category } };
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }];
  if (q.minPrice !== undefined || q.maxPrice !== undefined) where.price = { gte: q.minPrice, lte: q.maxPrice };
  if (q.inStock) where.stock = { gt: 0 };
  if (q.returnable) where.returnable = true;
  const orderBy: Prisma.ItemOrderByWithRelationInput[] = q.sort === 'price_asc' ? [{ price: 'asc' }] : q.sort === 'price_desc' ? [{ price: 'desc' }] : [{ createdAt: 'asc' }];
  const rows = await prisma.item.findMany({ where, include: itemInclude, orderBy });
  // In-stock items always first (C-11)
  return rows.map(itemOut).sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
}

export async function publicRoutes(app: FastifyInstance) {
  app.get('/shop', async (): Promise<Shop> => {
    const [s, cats] = await Promise.all([getSettings(prisma), prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] })]);
    return {
      ...shopOut(s),
      today: todayIso(),
      maxBookingDate: maxBookingIso(),
      categories: cats.map((c) => ({ id: c.id, name: c.name, set: c.set })),
    };
  });

  app.get('/costumes', async (req) => {
    const q = z
      .object({ date: z.string().optional(), category: z.string().optional(), age: intOpt, height: intOpt, q: z.string().optional(), sort: z.string().optional() })
      .parse(req.query);
    if (q.date && !isIsoDate(q.date)) throw badRequest('Невірна дата');
    const list = await costumeList(q);
    const total = await prisma.costume.count({ where: { status: 'SHOWN' } });
    const taken = q.date ? await takenOn(q.date) : null;
    const freeTotal = taken ? (await prisma.costume.findMany({ where: { status: 'SHOWN' }, select: { id: true } })).filter((c) => !taken.has(c.id)).length : null;
    return { costumes: list, total, freeTotal };
  });

  app.get('/costumes/:id', async (req) => {
    const { id } = req.params as { id: string };
    const { date } = z.object({ date: z.string().optional() }).parse(req.query);
    const c = await prisma.costume.findUnique({ where: { id }, include: costumeInclude });
    if (!c || c.status !== 'SHOWN') throw notFound('Костюм не знайдено');
    const free = date && isIsoDate(date) ? !(await takenOn(date)).has(c.id) : null;
    return costumeOut(c, { free });
  });

  /** The costume-page calendar shows only that costume's free days (FR-02). */
  app.get('/costumes/:id/calendar', async (req) => {
    const { id } = req.params as { id: string };
    const from = todayIso();
    const to = maxBookingIso();
    return { from, to, taken: await takenDays(id, from, to) };
  });

  app.get('/items', async (req) => {
    const q = z
      .object({
        category: z.string().optional(),
        q: z.string().optional(),
        minPrice: intOpt,
        maxPrice: intOpt,
        inStock: z.coerce.boolean().optional(),
        returnable: z.coerce.boolean().optional(),
        sort: z.string().optional(),
      })
      .parse(req.query);
    return { items: await itemList(q) };
  });

  app.get('/items/:id', async (req) => {
    const { id } = req.params as { id: string };
    const i = await prisma.item.findUnique({ where: { id }, include: itemInclude });
    if (!i || i.status !== 'SHOWN') throw notFound('Виріб не знайдено');
    return itemOut(i);
  });

  /** FR-04: one search over costumes and knick-knacks (C-18). */
  app.get('/search', async (req) => {
    const { q, date } = z.object({ q: z.string().trim().min(1), date: z.string().optional() }).parse(req.query);
    const [costumes, items] = await Promise.all([costumeList({ q, date: date && isIsoDate(date) ? date : undefined }), itemList({ q })]);
    return { costumes, items };
  });
}
