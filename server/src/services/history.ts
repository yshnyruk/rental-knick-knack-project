import type { Actor } from '@prisma/client';
import type { Db } from '../db.js';

/** Change history (FR-49, E-11): what, who, when and why. */
export function log(
  db: Db,
  entityType: 'BOOKING' | 'ORDER' | 'RETURN',
  entityId: string,
  action: string,
  actor: Actor,
  opts: { reason?: string | null; details?: string | null } = {},
) {
  return db.changeLog.create({
    data: { entityType, entityId, action, actor, reason: opts.reason ?? null, details: opts.details ?? null },
  });
}

export function historyOf(db: Db, entityType: string, entityId: string) {
  return db.changeLog.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'asc' } });
}
