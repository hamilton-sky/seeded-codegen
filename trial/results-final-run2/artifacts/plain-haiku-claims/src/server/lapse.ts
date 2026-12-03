import { and, eq, isNotNull, lt } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { claims } from '../db/schema.ts';

export function isoDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Lapses every draft whose file-by date is before `today`. Safe to run any number of times. */
export async function lapseExpiredDrafts(db: Db, today: string = isoDay()): Promise<number> {
  const lapsed = await db
    .update(claims)
    .set({ status: 'lapsed' })
    .where(and(eq(claims.status, 'draft'), isNotNull(claims.fileBy), lt(claims.fileBy, today)))
    .returning({ id: claims.id });
  return lapsed.length;
}

/** Runs the lapse now and then every hour, so the nightly run is never missed. */
export function startNightlyLapse(db: Db): NodeJS.Timeout {
  const run = () => {
    lapseExpiredDrafts(db)
      .then((n) => {
        if (n > 0) console.log(`[lapse] ${n} draft claim(s) lapsed`);
      })
      .catch((err) => console.error('[lapse] failed', err));
  };
  run();
  return setInterval(run, 60 * 60 * 1000);
}
