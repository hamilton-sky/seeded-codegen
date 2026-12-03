import { and, eq, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims } from "../db/schema.ts";

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Lapses every draft whose file-by date is before today. Returns how many lapsed. */
export async function lapseExpiredDrafts(db: Db, today: string = todayIso()): Promise<number> {
  const rows = await db
    .update(claims)
    .set({ status: "lapsed" })
    .where(and(eq(claims.status, "draft"), lt(claims.fileBy, today)))
    .returning({ id: claims.id });
  return rows.length;
}

/** Runs the lapse at start-up and then hourly; each run is idempotent, so this is the nightly sweep. */
export function startNightlyLapse(db: Db): void {
  const run = (): void => {
    lapseExpiredDrafts(db)
      .then((n) => {
        if (n > 0) console.log(`[nightly] lapsed ${n} draft claim(s)`);
      })
      .catch((err: unknown) => console.error("[nightly] lapse failed", err));
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
