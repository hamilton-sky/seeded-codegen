import { asc } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers } from "../db/schema.ts";

export type VolunteerRow = typeof volunteers.$inferSelect;
export type ShiftRow = typeof shifts.$inferSelect;
export type SignupRow = typeof signups.$inferSelect;

// All rows, in the order they were made. Small enough (a food bank's rota) to load per request.
export async function loadAll(db: Db): Promise<{ vols: VolunteerRow[]; shs: ShiftRow[]; sgs: SignupRow[] }> {
  const [vols, shs, sgs] = await Promise.all([
    db.select().from(volunteers),
    db.select().from(shifts),
    db.select().from(signups).orderBy(asc(signups.createdAt)),
  ]);
  return { vols, shs, sgs };
}

// Shift and sign-up writes are checked then applied; run them one at a time.
let chain: Promise<unknown> = Promise.resolve();
export function serialized<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work, work);
  chain = run.catch(() => undefined);
  return run;
}

export function confirmedFor(sgs: SignupRow[], shiftId: string): SignupRow[] {
  return sgs.filter((g) => g.shiftId === shiftId && g.status === "confirmed");
}
