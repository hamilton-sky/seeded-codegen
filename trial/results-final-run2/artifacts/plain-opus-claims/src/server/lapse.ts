import { and, eq, isNotNull, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims } from "../db/schema.ts";

/** Today's date as YYYY-MM-DD in local time. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Lapses every draft whose file-by date has passed. Returns how many lapsed. */
export async function lapseOverdueDrafts(db: Db, today: string = localToday()): Promise<number> {
  const rows = await db
    .update(claims)
    .set({ status: "lapsed" })
    .where(and(eq(claims.status, "draft"), isNotNull(claims.fileBy), lt(claims.fileBy, today)))
    .returning({ id: claims.id });
  return rows.length;
}

/** Runs the sweep just after every local midnight. Returns a function that stops it. */
export function scheduleNightlyLapse(db: Db): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    timer = setTimeout(() => {
      lapseOverdueDrafts(db)
        .then((n) => {
          if (n) console.log(`Nightly sweep: ${n} draft claim(s) lapsed`);
        })
        .catch((err: unknown) => console.error("Nightly sweep failed:", err))
        .finally(plan);
    }, next.getTime() - now.getTime());
    timer.unref();
  };
  plan();
  return () => clearTimeout(timer);
}
