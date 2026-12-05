import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers } from "../db/schema.ts";
import type { Shift, ShiftStatus } from "../shared/shift.ts";
import type { Signup, SignupStatus } from "../shared/signup.ts";
import type { ShiftRef, Volunteer } from "../shared/volunteer.ts";

export type ShiftRow = typeof shifts.$inferSelect;
export type SignupRow = typeof signups.$inferSelect;
export type VolunteerRow = typeof volunteers.$inferSelect;

/** How many confirmed sign-ups each shift has, keyed by shift id. */
export async function filledCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ shiftId: signups.shiftId, n: sql<number>`count(*)::int` })
    .from(signups)
    .where(eq(signups.status, "confirmed"))
    .groupBy(signups.shiftId);
  return new Map<string, number>(rows.map((r) => [r.shiftId, r.n]));
}

export async function confirmedCount(db: Db, shiftId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return row?.n ?? 0;
}

export function shiftView(row: ShiftRow, filled: number): Shift {
  const status = row.status as ShiftStatus;
  // A cancelled shift takes nobody, so it has no spots to offer.
  const spotsLeft = status === "cancelled" ? 0 : Math.max(0, row.cap - filled);
  return {
    id: row.id,
    title: row.title,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    cap: row.cap,
    filled,
    spotsLeft,
    status,
  };
}

export function signupView(row: SignupRow): Signup {
  return {
    id: row.id,
    shiftId: row.shiftId,
    volunteerId: row.volunteerId,
    status: row.status as SignupStatus,
    signedUpBy: row.signedUpBy,
  };
}

/** Volunteer views with their confirmed shifts, loaded in one query for all of them. */
export async function volunteerViews(db: Db, rows: VolunteerRow[]): Promise<Volunteer[]> {
  if (rows.length === 0) return [];
  const links = await db
    .select({ volunteerId: signups.volunteerId, shift: shifts })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.status, "confirmed"), inArray(signups.volunteerId, rows.map((r) => r.id))));

  const byVolunteer = new Map<string, ShiftRef[]>();
  for (const link of links) {
    const refs = byVolunteer.get(link.volunteerId) ?? [];
    refs.push({
      id: link.shift.id,
      title: link.shift.title,
      startsAt: link.shift.startsAt.toISOString(),
      endsAt: link.shift.endsAt.toISOString(),
      status: link.shift.status as ShiftRef["status"],
    });
    byVolunteer.set(link.volunteerId, refs);
  }

  return rows.map((row) => {
    const refs = (byVolunteer.get(row.id) ?? []).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return {
      id: row.id,
      fullName: row.fullName,
      phone: row.phone,
      email: row.email ?? null,
      userName: row.userName,
      shiftCount: refs.length,
      shifts: refs,
    };
  });
}

export async function volunteerView(db: Db, row: VolunteerRow): Promise<Volunteer> {
  const [view] = await volunteerViews(db, [row]);
  if (!view) throw new Error("volunteer view missing");
  return view;
}
