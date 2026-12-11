/**
 * Return photos and how long they are kept.
 * Through the HTTP API against the nazva_test database (npm run test:int -w server; Postgres from docker compose must be up).
 */
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { deletePhoto, listReturnPhotos, savePhoto } from '../src/integrations/storage/local.js';
import { purgeReturnPhotos } from '../src/services/returns.js';
import { setupFlows, call } from './harness.js';

setupFlows();

describe('return photos are not kept for good (BR-57)', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const onDisk = async () => (await listReturnPhotos()).map((f) => f.path).sort();
  const upload = async (ageDays: number) => {
    const path = await savePhoto(jpeg, 'returns');
    await utimes(join(config.uploadsDir, path.slice('/uploads/'.length)), daysAgo(ageDays), daysAgo(ageDays));
    return path;
  };

  it('drops unsent photos after a day, and a finished request keeps its own for 30 days', async () => {
    for (const p of await onDisk()) await deletePhoto(p);
    const [a, b] = [await upload(40), await upload(40)];
    const [fresh, forgotten] = [await upload(0), await upload(2)];
    const item = (await prisma.item.findFirstOrThrow({ where: { name: 'Свічки «Хвоя»' } })).id;
    const o = await call('POST', '/orders', { lines: [{ itemId: item, quantity: 2 }], fulfilment: 'PICKUP', paymentMethod: 'CASH_ON_PICKUP', customer: { name: 'Олена', phone: '0671234567', email: 'o@example.com' } });
    await prisma.order.update({ where: { accessToken: o.body.token }, data: { status: 'COLLECTED', receivedAt: new Date() } });
    const line = (await prisma.orderLine.findFirstOrThrow()).id;
    const send = async (photo: string) => (await call('POST', `/orders/${o.body.token}/returns`, { lines: [{ orderLineId: line, quantity: 1 }], reason: 'OTHER', returnMethod: 'IN_PERSON', cashRefundMethod: 'CASH', photoPaths: [photo] })).body.id as string;
    const rejected = await send(a);
    await prisma.returnRequest.update({ where: { id: rejected }, data: { status: 'REJECTED', decidedAt: daysAgo(29) } });
    const open = await send(b);

    await purgeReturnPhotos();
    expect(await onDisk()).toEqual([a, b, fresh].sort());
    expect(await onDisk()).not.toContain(forgotten);

    await prisma.returnRequest.update({ where: { id: rejected }, data: { decidedAt: daysAgo(31) } });
    await purgeReturnPhotos();
    expect(await onDisk()).toEqual([b, fresh].sort()); // the open request keeps its photo however old
    expect((await prisma.returnRequest.findUniqueOrThrow({ where: { id: rejected } })).photoPaths).toEqual([]);
    expect((await prisma.returnRequest.findUniqueOrThrow({ where: { id: open } })).photoPaths).toEqual([b]);
    expect(await prisma.changeLog.count({ where: { action: 'Фото видалено' } })).toBe(1);
  });
});
