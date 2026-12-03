import { expireBookingHolds, markNoShows } from '../services/bookings.js';
import { cancelUncollectedPickups, expireOrderHolds, pollTracking } from '../services/orders.js';
import { processDueRefunds } from '../services/refunds.js';
import { prisma } from '../db.js';
import { deleteOrphanPhotos } from '../integrations/storage/local.js';

/** Every photo path a record points to; throws (and the cleanup skips) if the DB can't be read. */
export async function referencedPhotoPaths(): Promise<Set<string>> {
  const [photos, returns] = await Promise.all([
    prisma.photo.findMany({ select: { path: true } }),
    prisma.returnRequest.findMany({ select: { photoPaths: true } }),
  ]);
  return new Set([...photos.map((p) => p.path), ...returns.flatMap((r) => r.photoPaths)]);
}

/**
 * In-process scheduler. Every job is idempotent, so running it often (or twice) is safe.
 * For several API instances, move these to a single worker or use a Postgres advisory lock.
 */
const JOBS: [name: string, everyMs: number, fn: () => Promise<unknown>][] = [
  ['expire holds', 15_000, async () => { await expireBookingHolds(); await expireOrderHolds(); }],
  ['refunds', 15_000, processDueRefunds],
  ['no-shows', 60_000, markNoShows],
  ['uncollected pickups', 60_000, cancelUncollectedPickups],
  ['tracking', 60_000, pollTracking],
];

export async function runAllJobs() {
  for (const [name, , fn] of JOBS) {
    try {
      await fn();
    } catch (e) {
      console.error(`job "${name}" failed`, e);
    }
  }
}

/**
 * Live-scheduler-only jobs, not in runAllJobs(): integration tests call runAllJobs() against the
 * test database while sharing the dev uploads folder, where a cleanup would delete dev photos.
 */
const SCHEDULED_ONLY: typeof JOBS = [
  ['orphan photos', 6 * 3600_000, async () => {
    const n = await deleteOrphanPhotos(await referencedPhotoPaths());
    if (n) console.log(`deleted ${n} orphan photo(s)`);
  }],
];

export function startJobs() {
  for (const [name, every, fn] of [...JOBS, ...SCHEDULED_ONLY]) {
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await fn();
      } catch (e) {
        console.error(`job "${name}" failed`, e);
      } finally {
        running = false;
      }
    };
    void tick();
    setInterval(tick, every).unref();
  }
}
