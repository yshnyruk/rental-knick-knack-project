import { markNoShows } from '../services/bookings.js';
import { cancelUncollectedPickups, pollTracking } from '../services/orders.js';
import { expireHolds, withdrawDeadInvoices } from '../services/payments.js';
import { purgeReturnPhotos } from '../services/returns.js';
import { purgeSignIns } from '../services/sessions.js';
import { processDueRefunds } from '../services/refunds.js';

/**
 * In-process scheduler. Every job is idempotent, so running it often (or twice) is safe.
 * For several API instances, move these to a single worker or use a Postgres advisory lock.
 */
const JOBS: [name: string, everyMs: number, fn: () => Promise<unknown>][] = [
  ['expire holds', 15_000, async () => { await expireHolds(); await withdrawDeadInvoices(); }],
  ['refunds', 15_000, processDueRefunds],
  ['no-shows', 60_000, markNoShows],
  ['uncollected pickups', 60_000, cancelUncollectedPickups],
  ['tracking', 60_000, pollTracking],
  ['old sign-ins', 3600_000, purgeSignIns],
  ['return photos', 3600_000, purgeReturnPhotos],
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

export function startJobs() {
  for (const [name, every, fn] of JOBS) {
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
