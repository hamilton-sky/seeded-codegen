import { and, eq, isNotNull, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { claims } from "../db/schema.ts";

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Lapses every draft whose file-by date is before `today`. Returns how many lapsed. */
export async function lapseOverdueDrafts(db: Db, today: string = localDate(new Date())): Promise<number> {
  const rows = await db
    .update(claims)
    .set({ status: "lapsed" })
    .where(and(eq(claims.status, "draft"), isNotNull(claims.fileBy), lt(claims.fileBy, today)))
    .returning({ id: claims.id });
  return rows.length;
}

/** Runs the lapse once now, then every night just after midnight. Returns a stop function. */
export function scheduleNightlyLapse(db: Db): () => void {
  let timer: NodeJS.Timeout | undefined;
  const run = async () => {
    try {
      const n = await lapseOverdueDrafts(db);
      if (n > 0) console.log(`[lapse] ${n} overdue draft(s) lapsed`);
    } catch (err) {
      console.error("[lapse] failed:", err);
    }
  };
  const scheduleNext = () => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 1, 0);
    timer = setTimeout(async () => {
      await run();
      scheduleNext();
    }, next.getTime() - now.getTime());
    timer.unref();
  };
  void run();
  scheduleNext();
  return () => clearTimeout(timer);
}
