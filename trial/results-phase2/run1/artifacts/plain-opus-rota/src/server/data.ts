import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { shifts, signups, volunteers, type ShiftRow, type SignupRow, type VolunteerRow } from "../db/schema.ts";
import type { Shift, ShiftStatus } from "../shared/shifts.ts";
import type { Signup, SignupStatus } from "../shared/signups.ts";
import { toUtc } from "../shared/time.ts";
import type { Volunteer } from "../shared/volunteers.ts";

export function shiftOut(row: ShiftRow, filled: number): Shift {
  return {
    id: row.id,
    title: row.title,
    startsAt: toUtc(row.startsAt),
    endsAt: toUtc(row.endsAt),
    cap: row.cap,
    filled,
    spotsLeft: row.status === "open" ? Math.max(0, row.cap - filled) : 0,
    status: row.status as ShiftStatus,
  };
}

export function signupOut(row: SignupRow): Signup {
  return {
    id: row.id,
    shiftId: row.shiftId,
    volunteerId: row.volunteerId,
    status: row.status as SignupStatus,
    signedUpBy: row.signedUpBy,
    createdAt: toUtc(row.createdAt),
  };
}

/** Confirmed sign-ups, optionally for some shifts or volunteers. */
async function confirmed(db: Db, where?: { shiftIds?: string[]; volunteerIds?: string[] }) {
  const conds = [eq(signups.status, "confirmed")];
  if (where?.shiftIds) conds.push(inArray(signups.shiftId, where.shiftIds));
  if (where?.volunteerIds) conds.push(inArray(signups.volunteerId, where.volunteerIds));
  return db.select().from(signups).where(and(...conds));
}

export async function shiftsOut(db: Db, rows: ShiftRow[]): Promise<Shift[]> {
  if (rows.length === 0) return [];
  const live = await confirmed(db, { shiftIds: rows.map((r) => r.id) });
  const counts = new Map<string, number>();
  for (const s of live) counts.set(s.shiftId, (counts.get(s.shiftId) ?? 0) + 1);
  return rows.map((r) => shiftOut(r, counts.get(r.id) ?? 0));
}

export async function volunteersOut(db: Db, rows: VolunteerRow[]): Promise<Volunteer[]> {
  if (rows.length === 0) return [];
  const live = await confirmed(db, { volunteerIds: rows.map((r) => r.id) });
  const shiftRows = live.length
    ? await db.select().from(shifts).where(inArray(shifts.id, [...new Set(live.map((s) => s.shiftId))]))
    : [];
  const startOf = new Map(shiftRows.map((s) => [s.id, s.startsAt.getTime()]));
  return rows.map((r) => {
    const mine = live
      .filter((s) => s.volunteerId === r.id)
      .map((s) => s.shiftId)
      .sort((a, b) => (startOf.get(a) ?? 0) - (startOf.get(b) ?? 0));
    return {
      id: r.id,
      fullName: r.fullName,
      phone: r.phone,
      email: r.email ?? null,
      userName: r.userName,
      shiftCount: mine.length,
      shiftIds: mine,
    };
  });
}

export async function findShift(db: Db, id: string) {
  const [row] = await db.select().from(shifts).where(eq(shifts.id, id));
  return row;
}

export async function findVolunteer(db: Db, id: string) {
  const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
  return row;
}

export async function findSignup(db: Db, id: string) {
  const [row] = await db.select().from(signups).where(eq(signups.id, id));
  return row;
}

export async function filledOf(db: Db, shiftId: string): Promise<number> {
  return (await confirmed(db, { shiftIds: [shiftId] })).length;
}
