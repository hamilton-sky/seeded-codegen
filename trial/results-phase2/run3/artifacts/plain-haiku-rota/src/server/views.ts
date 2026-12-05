import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers } from "../db/schema.ts";

export type ShiftRow = typeof shifts.$inferSelect;
export type VolunteerRow = typeof volunteers.$inferSelect;
export type SignupRow = typeof signups.$inferSelect;

/** UTC, ending in Z, without milliseconds. */
export function instant(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function shiftJson(row: ShiftRow, filled: number) {
  return {
    id: row.id,
    title: row.title,
    startsAt: instant(row.startsAt),
    endsAt: instant(row.endsAt),
    cap: row.cap,
    filled,
    spotsLeft: row.cap - filled,
    status: row.status,
  };
}

export function signupJson(row: SignupRow) {
  return {
    id: row.id,
    shiftId: row.shiftId,
    volunteerId: row.volunteerId,
    status: row.status,
    signedUpBy: row.signedUpBy,
  };
}

export function volunteerJson(row: VolunteerRow, confirmedShifts: ShiftRow[]) {
  return {
    id: row.id,
    fullName: row.fullName,
    phone: row.phone,
    email: row.email ?? null,
    userName: row.userName,
    shiftCount: confirmedShifts.length,
    shifts: confirmedShifts.map((s) => ({
      id: s.id,
      title: s.title,
      startsAt: instant(s.startsAt),
      endsAt: instant(s.endsAt),
      status: s.status,
    })),
  };
}

/** Number of confirmed sign-ups per shift id. */
export async function filledCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ shiftId: signups.shiftId })
    .from(signups)
    .where(eq(signups.status, "confirmed"));
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.shiftId, (counts.get(r.shiftId) ?? 0) + 1);
  return counts;
}

export async function volunteerViews(db: Db, rows: VolunteerRow[]) {
  const links = await db
    .select({ volunteerId: signups.volunteerId, shift: shifts })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(eq(signups.status, "confirmed"))
    .orderBy(asc(shifts.startsAt));
  const byVolunteer = new Map<string, ShiftRow[]>();
  for (const l of links) {
    const list = byVolunteer.get(l.volunteerId) ?? [];
    list.push(l.shift);
    byVolunteer.set(l.volunteerId, list);
  }
  return rows.map((r) => volunteerJson(r, byVolunteer.get(r.id) ?? []));
}
