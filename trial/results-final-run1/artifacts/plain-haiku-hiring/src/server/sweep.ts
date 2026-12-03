import { and, inArray, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { openings } from "../db/schema.ts";

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// Closes open and on-hold roles whose closing date is before today. Returns how many closed.
export async function closeExpiredOpenings(db: Db, today: string = todayIso()): Promise<number> {
  const closed = await db
    .update(openings)
    .set({ status: "closed" })
    .where(and(lt(openings.closesOn, today), inArray(openings.status, ["open", "on-hold"])))
    .returning({ id: openings.id });
  return closed.length;
}
