import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers, type ShiftRow, type SignupRow, type VolunteerRow } from "../db/schema.ts";
import type { Shift, ShiftStatus } from "../shared/shifts.ts";
import type { Signup, SignupStatus } from "../shared/signups.ts";
import { toUtc } from "../shared/time.ts";
import type { Volunteer } from "../shared/volunteers.ts";

/** A drizzle handle, or a transaction on one. */
export type Tx = Pick<Db, "select" | "insert" | "update" | "delete">;

export async function confirmedCounts(db: Tx, shiftIds?: string[]): Promise<Map<string, number>> {
  const where = shiftIds
    ? and(eq(signups.status, "confirmed"), inArray(signups.shiftId, shiftIds.length ? shiftIds : ["-"]))
    : eq(signups.status, "confirmed");
  const rows = await db.select({ shiftId: signups.shiftId }).from(signups).where(where);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.shiftId, (counts.get(r.shiftId) ?? 0) + 1);
  return counts;
}

export function shiftView(row: ShiftRow, filled: number): Shift {
  return {
    id: row.id,
    title: row.title,
    startsAt: toUtc(row.startsAt),
    endsAt: toUtc(row.endsAt),
    cap: row.cap,
    filled,
    spotsLeft: Math.max(row.cap - filled, 0),
    status: row.status as ShiftStatus,
  };
}

export async function findShift(db: Tx, id: string): Promise<ShiftRow | undefined> {
  const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
  return row;
}

export async function loadShift(db: Tx, row: ShiftRow): Promise<Shift> {
  const counts = await confirmedCounts(db, [row.id]);
  return shiftView(row, counts.get(row.id) ?? 0);
}

export async function listShifts(db: Tx): Promise<Shift[]> {
  const rows = await db.select().from(shifts).orderBy(asc(shifts.startsAt), asc(shifts.createdAt));
  const counts = await confirmedCounts(db);
  return rows.map((r) => shiftView(r, counts.get(r.id) ?? 0));
}

export async function findVolunteer(db: Tx, id: string): Promise<VolunteerRow | undefined> {
  const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
  return row;
}

export async function volunteerViews(db: Tx, rows: VolunteerRow[]): Promise<Volunteer[]> {
  const ids = rows.map((r) => r.id);
  const confirmed = ids.length
    ? await db
        .select({
          volunteerId: signups.volunteerId,
          id: shifts.id,
          title: shifts.title,
          startsAt: shifts.startsAt,
          endsAt: shifts.endsAt,
        })
        .from(signups)
        .innerJoin(shifts, eq(signups.shiftId, shifts.id))
        .where(and(eq(signups.status, "confirmed"), inArray(signups.volunteerId, ids)))
        .orderBy(asc(shifts.startsAt))
    : [];
  return rows.map((r) => {
    const mine = confirmed
      .filter((c) => c.volunteerId === r.id)
      .map((c) => ({ id: c.id, title: c.title, startsAt: toUtc(c.startsAt), endsAt: toUtc(c.endsAt) }));
    return {
      id: r.id,
      fullName: r.fullName,
      phone: r.phone,
      email: r.email,
      userName: r.userName,
      shiftCount: mine.length,
      shiftIds: mine.map((m) => m.id),
      shifts: mine,
    };
  });
}

export function signupView(row: SignupRow): Signup {
  return {
    id: row.id,
    shiftId: row.shiftId,
    volunteerId: row.volunteerId,
    status: row.status as SignupStatus,
    signedUpBy: row.signedUpBy,
    createdAt: toUtc(row.createdAt),
  };
}
