import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers, type ShiftRow, type SignupRow, type VolunteerRow } from "../db/schema.ts";
import type { Shift, ShiftStatus } from "../shared/shifts.ts";
import type { Signup, SignupStatus } from "../shared/signups.ts";
import type { Volunteer } from "../shared/volunteers.ts";
import { iso } from "./http.ts";

export async function shiftViews(db: Db, rows: ShiftRow[]): Promise<Shift[]> {
  if (rows.length === 0) return [];
  const confirmed = await db
    .select({ shiftId: signups.shiftId })
    .from(signups)
    .where(and(eq(signups.status, "confirmed"), inArray(signups.shiftId, rows.map((r) => r.id))));
  const counts = new Map<string, number>();
  for (const c of confirmed) counts.set(c.shiftId, (counts.get(c.shiftId) ?? 0) + 1);
  return rows.map((r) => {
    const filled = counts.get(r.id) ?? 0;
    return {
      id: r.id,
      title: r.title,
      startsAt: iso(r.startsAt),
      endsAt: iso(r.endsAt),
      cap: r.cap,
      filled,
      // A cancelled shift takes nobody, so it has no spots left.
      spotsLeft: r.status === "cancelled" ? 0 : Math.max(0, r.cap - filled),
      status: r.status as ShiftStatus,
    };
  });
}

export async function shiftView(db: Db, row: ShiftRow): Promise<Shift> {
  return (await shiftViews(db, [row]))[0]!;
}

export async function volunteerViews(db: Db, rows: VolunteerRow[]): Promise<Volunteer[]> {
  if (rows.length === 0) return [];
  const confirmed = await db
    .select({ volunteerId: signups.volunteerId, shiftId: signups.shiftId, startsAt: shifts.startsAt })
    .from(signups)
    .innerJoin(shifts, eq(shifts.id, signups.shiftId))
    .where(and(eq(signups.status, "confirmed"), inArray(signups.volunteerId, rows.map((r) => r.id))));
  confirmed.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const byVolunteer = new Map<string, string[]>();
  for (const c of confirmed) {
    const list = byVolunteer.get(c.volunteerId) ?? [];
    list.push(c.shiftId);
    byVolunteer.set(c.volunteerId, list);
  }
  return rows.map((r) => {
    const shiftIds = byVolunteer.get(r.id) ?? [];
    return {
      id: r.id,
      fullName: r.fullName,
      phone: r.phone,
      email: r.email,
      userName: r.userName,
      shiftCount: shiftIds.length,
      shiftIds,
    };
  });
}

export async function volunteerView(db: Db, row: VolunteerRow): Promise<Volunteer> {
  return (await volunteerViews(db, [row]))[0]!;
}

export function signupView(r: SignupRow): Signup {
  return {
    id: r.id,
    shiftId: r.shiftId,
    volunteerId: r.volunteerId,
    status: r.status as SignupStatus,
    signedUpBy: r.signedUpBy,
    createdAt: iso(r.createdAt),
  };
}

export async function findVolunteer(db: Db, id: string) {
  const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
  return row;
}

export async function findShift(db: Db, id: string) {
  const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
  return row;
}

export async function findSignup(db: Db, id: string) {
  const [row] = await db.select().from(signups).where(eq(signups.id, id));
  return row;
}
